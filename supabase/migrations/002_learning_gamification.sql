-- 002: Revision engine fields, daily random challenge, separate learning activity, XP, levels, streaks, achievements.
-- Additive and safe to run more than once. Does not touch the 275 questions or existing progress/history.

-- 1. revision_schedule: richer revision records ---------------------------------
alter table public.revision_schedule add column if not exists preparation_cycle_id text not null default 'main';
alter table public.revision_schedule add column if not exists source_practice_history_id uuid references public.practice_history(id) on delete set null;
alter table public.revision_schedule add column if not exists confidence_level int check (confidence_level between 1 and 5);
alter table public.revision_schedule add column if not exists actual_completion_date date;
alter table public.revision_schedule add column if not exists next_revision_date date;

-- 2. practice_history: allow challenge attempts (they never change unique coverage) --
alter table public.practice_history drop constraint if exists practice_history_practice_type_check;
alter table public.practice_history add constraint practice_history_practice_type_check check (practice_type in ('new','revision','challenge'));

-- 3. random_challenges: one stable challenge per user per calendar date ------------
create table if not exists public.random_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  preparation_cycle_id text not null default 'main',
  challenge_date date not null,
  question_count int not null default 5 check (question_count between 1 and 20),
  status text not null default 'not_started' check (status in ('not_started','in_progress','completed')),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, challenge_date)
);

create table if not exists public.random_challenge_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  challenge_id uuid not null references public.random_challenges(id) on delete cascade,
  question_id text not null references public.questions(id),
  display_order int not null,
  completion_status text not null default 'pending' check (completion_status in ('pending','completed','needs_improvement')),
  confidence_level int check (confidence_level between 1 and 5),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (challenge_id, question_id),
  unique (challenge_id, display_order)
);
create index if not exists rcq_user_idx on public.random_challenge_questions(user_id, challenge_id);

-- 4. learning_activity: every explicit completion, one row, typed ------------------
create table if not exists public.learning_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  preparation_cycle_id text not null default 'main',
  question_id text not null references public.questions(id),
  activity_type text not null check (activity_type in ('planned','revision','challenge')),
  session_id uuid references public.study_sessions(id) on delete set null,
  revision_id uuid references public.revision_schedule(id) on delete set null,
  challenge_id uuid references public.random_challenges(id) on delete set null,
  history_id uuid references public.practice_history(id) on delete set null,
  scheduled_date date,
  actual_completion_date date not null,
  started_at timestamptz,
  completed_at timestamptz not null default now(),
  status text not null default 'completed' check (status in ('completed','needs_practice')),
  confidence_rating int check (confidence_rating between 1 and 5),
  new_coverage boolean not null default false,
  xp_awarded int not null default 0 check (xp_awarded >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists activity_user_date_idx on public.learning_activity(user_id, actual_completion_date);
create index if not exists activity_user_type_idx on public.learning_activity(user_id, activity_type);
-- a revision record or a challenge question can be completed only once
create unique index if not exists activity_one_per_revision on public.learning_activity(user_id, revision_id) where revision_id is not null;
create unique index if not exists activity_one_per_challenge_q on public.learning_activity(user_id, challenge_id, question_id) where challenge_id is not null;

-- 5. xp_transactions: append-only ledger; award_key makes every award idempotent ---
create table if not exists public.xp_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  activity_id uuid references public.learning_activity(id) on delete set null,
  activity_type text not null,
  award_key text not null,            -- e.g. new:js-1, rev:<revision id>, ch:<challenge>:<q>, chbonus:<challenge>, targets:<date>, revtarget:<date>
  xp_amount int not null check (xp_amount > 0 and xp_amount <= 1000),
  award_date date not null,
  created_at timestamptz not null default now(),
  unique (user_id, award_key)
);
create index if not exists xp_user_date_idx on public.xp_transactions(user_id, award_date);

-- 6. user_gamification: cached totals (recomputable from the ledger) --------------
create table if not exists public.user_gamification (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  total_xp int not null default 0,
  current_level int not null default 1,
  current_streak int not null default 0,
  longest_streak int not null default 0,
  last_activity_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. user_achievements ---------------------------------------------------------------
create table if not exists public.user_achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  achievement_code text not null,
  unlocked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, achievement_code)
);

-- updated_at triggers ----------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['random_challenges','random_challenge_questions','learning_activity','user_gamification'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s; create trigger touch_%1$s before update on public.%1$s for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;

-- Row level security: every row belongs to exactly one user --------------------------
alter table public.random_challenges enable row level security;
alter table public.random_challenge_questions enable row level security;
alter table public.learning_activity enable row level security;
alter table public.xp_transactions enable row level security;
alter table public.user_gamification enable row level security;
alter table public.user_achievements enable row level security;

do $$ declare t text; begin
  foreach t in array array['random_challenges','random_challenge_questions','learning_activity','user_gamification'] loop
    execute format('drop policy if exists "own rows" on public.%1$s; create policy "own rows" on public.%1$s for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());', t);
  end loop;
  -- ledgers are append-only: read and insert, never update or delete
  foreach t in array array['xp_transactions','user_achievements'] loop
    execute format('drop policy if exists "own read" on public.%1$s; create policy "own read" on public.%1$s for select to authenticated using (user_id = auth.uid());', t);
    execute format('drop policy if exists "own insert" on public.%1$s; create policy "own insert" on public.%1$s for insert to authenticated with check (user_id = auth.uid());', t);
  end loop;
end $$;
-- a challenge question may only point at the caller's own challenge
drop policy if exists "own challenge" on public.random_challenge_questions;
create policy "own challenge" on public.random_challenge_questions as restrictive for all to authenticated
  using (exists (select 1 from public.random_challenges c where c.id = challenge_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.random_challenges c where c.id = challenge_id and c.user_id = auth.uid()));

-- Atomic practice recording, now with 'challenge' attempts and revision details -------
create or replace function public.record_practice(
  p_question_id text, p_confidence int, p_duration int, p_type text, p_status text, p_today date, p_intervals jsonb,
  p_history_id uuid default null, p_revision_id uuid default null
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
    update revision_schedule
       set revision_status = case when p_type = 'revision' then 'completed' else 'cancelled' end,
           completed_at = case when p_type = 'revision' then now() else null end,
           actual_completion_date = case when p_type = 'revision' then p_today else null end,
           confidence_level = case when p_type = 'revision' then p_confidence else confidence_level end,
           next_revision_date = case when p_type = 'revision' then v_next else null end
     where user_id = v_uid and question_id = p_question_id and revision_status = 'pending';
    insert into revision_schedule(id, user_id, question_id, revision_date, revision_status, source_practice_history_id, confidence_level)
    values (coalesce(p_revision_id, gen_random_uuid()), v_uid, p_question_id, v_next, 'pending', v_hid, p_confidence);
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
grant execute on function public.record_practice(text,int,int,text,text,date,jsonb,uuid,uuid) to authenticated;
