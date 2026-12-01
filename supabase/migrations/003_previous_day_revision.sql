-- 003: "Revise the previous day once". record_practice gets p_schedule_next: when false (a completed revision in
-- previous-day mode) the pending revision is completed and no new one is scheduled. Run after 002. Safe to re-run.

drop function if exists public.record_practice(text,int,int,text,text,date,jsonb,uuid,uuid);
create or replace function public.record_practice(
  p_question_id text, p_confidence int, p_duration int, p_type text, p_status text, p_today date, p_intervals jsonb,
  p_history_id uuid default null, p_revision_id uuid default null, p_schedule_next boolean default true
) returns void language plpgsql security invoker set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_attempt int;
  v_next date;
  v_hid uuid := coalesce(p_history_id, gen_random_uuid());
  v_pending date;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if p_confidence not between 1 and 5 then raise exception 'Confidence must be 1-5'; end if;
  if p_type not in ('new','revision','challenge') then raise exception 'Invalid practice type'; end if;
  if p_status not in ('PRACTISED','CONFIDENT') then raise exception 'Invalid status'; end if;

  insert into question_progress(user_id, question_id) values (v_uid, p_question_id)
  on conflict (user_id, question_id) do nothing;
  select attempt_count + 1 into v_attempt from question_progress
   where user_id = v_uid and question_id = p_question_id for update;

  insert into practice_history(id, user_id, question_id, practice_date, attempt_number, confidence_rating, duration_minutes, practice_type)
  values (v_hid, v_uid, p_question_id, p_today, v_attempt, p_confidence, greatest(coalesce(p_duration,0),0), p_type);

  v_next := p_today + coalesce((p_intervals ->> p_confidence::text)::int, 1);
  select revision_date into v_pending from revision_schedule
   where user_id = v_uid and question_id = p_question_id and revision_status = 'pending' limit 1;

  if p_type = 'challenge' and v_pending is not null then
    v_next := v_pending;   -- a challenge attempt never completes or moves a scheduled revision
  else
    if not p_schedule_next then v_next := null; end if;
    update revision_schedule
       set revision_status = case when p_type = 'revision' then 'completed' else 'cancelled' end,
           completed_at = case when p_type = 'revision' then now() else null end,
           actual_completion_date = case when p_type = 'revision' then p_today else null end,
           confidence_level = case when p_type = 'revision' then p_confidence else confidence_level end,
           next_revision_date = case when p_type = 'revision' then v_next else null end
     where user_id = v_uid and question_id = p_question_id and revision_status = 'pending';
    if p_schedule_next then
      insert into revision_schedule(id, user_id, question_id, revision_date, revision_status, source_practice_history_id, confidence_level)
      values (coalesce(p_revision_id, gen_random_uuid()), v_uid, p_question_id, v_next, 'pending', v_hid, p_confidence);
    end if;
  end if;

  update question_progress set
    status = p_status,
    confidence_level = p_confidence,
    attempt_count = v_attempt,
    first_practised_at = coalesce(first_practised_at, now()),
    last_practised_at = now(),
    next_revision_at = v_next,
    total_revision_count = total_revision_count + case when p_type = 'revision' then 1 else 0 end
  where user_id = v_uid and question_id = p_question_id;

  update study_session_questions q set completion_status = 'completed', completed_at = now()
   from study_sessions s
   where q.session_id = s.id and q.user_id = v_uid and q.question_id = p_question_id
     and q.completion_status = 'pending' and s.status not in ('missed','rescheduled','superseded');
end $$;
grant execute on function public.record_practice(text,int,int,text,text,date,jsonb,uuid,uuid,boolean) to authenticated;
