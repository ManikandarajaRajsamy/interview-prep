-- Interview Prep Platform: schema, row level security and the atomic practice function.
-- Safe to run more than once.

create extension if not exists pgcrypto;

-- 1. profiles ---------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. topics (shared, read-only for users) -----------------------------------
create table if not exists public.topics (
  id text primary key,
  name text not null,
  description text,
  total_questions int not null default 0,
  display_order int not null,
  created_at timestamptz not null default now()
);

-- 3. questions (shared, read-only for users) --------------------------------
create table if not exists public.questions (
  id text primary key,                       -- original ids, e.g. 'js-1'
  question_number int not null,
  topic_id text not null references public.topics(id),
  question_title text not null,
  question_description text,
  difficulty text not null default 'Medium' check (difficulty in ('Easy','Medium','Hard')),
  display_order int not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (topic_id, question_number)
);
create index if not exists questions_order_idx on public.questions(display_order);

-- 4. question_progress ------------------------------------------------------
create table if not exists public.question_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  question_id text not null references public.questions(id),
  status text not null default 'NOT_STARTED' check (status in ('NOT_STARTED','LEARNING','PRACTISED','CONFIDENT')),
  confidence_level int check (confidence_level between 1 and 5),
  attempt_count int not null default 0,
  first_practised_at timestamptz,
  last_practised_at timestamptz,
  next_revision_at date,
  total_revision_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, question_id)
);

-- 5. practice_history (append-only) -----------------------------------------
create table if not exists public.practice_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  question_id text not null references public.questions(id),
  practice_date date not null,
  attempt_number int not null,
  confidence_rating int not null check (confidence_rating between 1 and 5),
  duration_minutes int not null default 0 check (duration_minutes >= 0),
  practice_type text not null check (practice_type in ('new','revision')),
  created_at timestamptz not null default now(),
  unique (user_id, question_id, attempt_number)
);
create index if not exists practice_history_user_date_idx on public.practice_history(user_id, practice_date);

-- 6. revision_schedule ------------------------------------------------------
create table if not exists public.revision_schedule (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  question_id text not null references public.questions(id),
  revision_date date not null,
  revision_status text not null default 'pending' check (revision_status in ('pending','completed','cancelled')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists revision_user_date_idx on public.revision_schedule(user_id, revision_status, revision_date);
-- at most one pending revision per question
create unique index if not exists revision_one_pending on public.revision_schedule(user_id, question_id) where revision_status = 'pending';

-- 7. daily_goals ------------------------------------------------------------
create table if not exists public.daily_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  plan_date date not null,
  target_questions int not null default 0,
  target_duration_minutes int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, plan_date)
);

-- 8. study_sessions ---------------------------------------------------------
create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  daily_goal_id uuid not null references public.daily_goals(id) on delete cascade,
  session_title text not null,
  session_date date not null,
  start_time time not null,
  end_time time not null,
  topic_id text references public.topics(id),
  session_type text not null check (session_type in ('new','revision','review')),
  status text not null default 'upcoming' check (status in ('upcoming','in_progress','completed','missed','rescheduled','superseded')),
  rescheduled_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sessions_user_date_idx on public.study_sessions(user_id, session_date);
-- actual timing (scheduled date stays in session_date and is never overwritten)
alter table public.study_sessions add column if not exists started_at timestamptz;
alter table public.study_sessions add column if not exists completed_at timestamptz;
alter table public.study_sessions add column if not exists completed_on date;

-- 9. study_session_questions ------------------------------------------------
create table if not exists public.study_session_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  session_id uuid not null references public.study_sessions(id) on delete cascade,
  question_id text not null references public.questions(id),
  session_date date not null,
  completion_status text not null default 'pending' check (completion_status in ('pending','completed','carried_forward')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (session_id, question_id)
);
-- a question is allocated to at most one active session per day
create unique index if not exists ssq_one_per_day on public.study_session_questions(user_id, session_date, question_id)
  where completion_status <> 'carried_forward';
create index if not exists ssq_question_idx on public.study_session_questions(user_id, question_id);

-- 10. user_study_settings ---------------------------------------------------
create table if not exists public.user_study_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  study_start_time time not null default '07:00',
  daily_duration_minutes int not null default 120 check (daily_duration_minutes between 15 and 720),
  javascript_daily_target int not null default 5 check (javascript_daily_target between 0 and 50),
  typescript_daily_target int not null default 3 check (typescript_daily_target between 0 and 50),
  angular_daily_target int not null default 6 check (angular_daily_target between 0 and 50),
  study_days int[] not null default '{1,2,3,4,5,6}',
  weekly_review_day int default 0 check (weekly_review_day between 0 and 6),
  revision_settings jsonb not null default '{"intervals":{"1":1,"2":2,"3":3,"4":7,"5":15},"revision_minutes":30,"max_revisions_per_day":10,"review_day_max_revisions":25}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- updated_at trigger ----------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
do $$ declare t text; begin
  foreach t in array array['profiles','questions','question_progress','revision_schedule','daily_goals','study_sessions','user_study_settings'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s; create trigger touch_%1$s before update on public.%1$s for each row execute function public.touch_updated_at();', t);
  end loop;
end $$;

-- profile on sign-up ---------------------------------------------------------
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, email, display_name, avatar_url)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'phone', new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)), new.raw_user_meta_data->>'avatar_url')
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Row level security ---------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.topics enable row level security;
alter table public.questions enable row level security;
alter table public.question_progress enable row level security;
alter table public.practice_history enable row level security;
alter table public.revision_schedule enable row level security;
alter table public.daily_goals enable row level security;
alter table public.study_sessions enable row level security;
alter table public.study_session_questions enable row level security;
alter table public.user_study_settings enable row level security;

drop policy if exists "topics readable" on public.topics;
create policy "topics readable" on public.topics for select to authenticated using (true);
drop policy if exists "questions readable" on public.questions;
create policy "questions readable" on public.questions for select to authenticated using (true);

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all to authenticated using (id = auth.uid()) with check (id = auth.uid());

do $$ declare t text; begin
  foreach t in array array['question_progress','revision_schedule','daily_goals','study_sessions','study_session_questions','user_study_settings'] loop
    execute format('drop policy if exists "own rows" on public.%1$s; create policy "own rows" on public.%1$s for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());', t);
  end loop;
end $$;
-- practice history is append-only: read and insert, never update or delete
drop policy if exists "own history read" on public.practice_history;
create policy "own history read" on public.practice_history for select to authenticated using (user_id = auth.uid());
drop policy if exists "own history insert" on public.practice_history;
create policy "own history insert" on public.practice_history for insert to authenticated with check (user_id = auth.uid());

-- Atomic practice recording (one transaction) --------------------------------
drop function if exists public.record_practice(text,int,int,text,text,date,jsonb);
create or replace function public.record_practice(
  p_question_id text, p_confidence int, p_duration int, p_type text, p_status text, p_today date, p_intervals jsonb,
  p_history_id uuid default null, p_revision_id uuid default null
) returns void language plpgsql security invoker set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_attempt int;
  v_next date;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if p_confidence not between 1 and 5 then raise exception 'Confidence must be 1-5'; end if;
  if p_type not in ('new','revision') then raise exception 'Invalid practice type'; end if;
  if p_status not in ('PRACTISED','CONFIDENT') then raise exception 'Invalid status'; end if;

  insert into question_progress(user_id, question_id) values (v_uid, p_question_id)
  on conflict (user_id, question_id) do nothing;
  select attempt_count + 1 into v_attempt from question_progress
   where user_id = v_uid and question_id = p_question_id for update;

  insert into practice_history(id, user_id, question_id, practice_date, attempt_number, confidence_rating, duration_minutes, practice_type)
  values (coalesce(p_history_id, gen_random_uuid()), v_uid, p_question_id, p_today, v_attempt, p_confidence, greatest(coalesce(p_duration,0),0), p_type);

  update revision_schedule
     set revision_status = case when p_type = 'revision' then 'completed' else 'cancelled' end,
         completed_at = case when p_type = 'revision' then now() else null end
   where user_id = v_uid and question_id = p_question_id and revision_status = 'pending';

  v_next := p_today + coalesce((p_intervals ->> p_confidence::text)::int, 1);
  insert into revision_schedule(id, user_id, question_id, revision_date, revision_status) values (coalesce(p_revision_id, gen_random_uuid()), v_uid, p_question_id, v_next, 'pending');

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
