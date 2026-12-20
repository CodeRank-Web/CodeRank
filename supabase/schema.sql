-- ============================================================================
-- CodeRank Full-Stack Database Schema (Supabase / PostgreSQL)
-- Run this entire file once in Supabase -> SQL Editor -> New Query -> Run
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. PROFILES (extends auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  full_name text not null,
  avatar_url text,
  role text not null default 'candidate' check (role in ('admin', 'candidate')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  rank_title text not null default 'Beginner',
  points integer not null default 0,
  completed_assessments integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. PLATFORM SETTINGS (singleton row id = 1)
create table if not exists public.platform_settings (
  id integer primary key default 1 check (id = 1),
  supported_languages text[] not null default array['C', 'C++', 'Python', 'Java'],
  promotion_threshold integer not null default 75 check (promotion_threshold between 1 and 100),
  min_completed_assessments integer not null default 2 check (min_completed_assessments >= 1),
  leaderboard_visibility text not null default 'approved',
  evaluation_mode text not null default 'tests_and_ai' check (evaluation_mode in ('tests_only', 'tests_and_ai')),
  updated_at timestamptz not null default now()
);

insert into public.platform_settings (id) values (1) on conflict (id) do nothing;

-- 3. QUESTIONS
create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  difficulty text not null default 'Medium' check (difficulty in ('Easy', 'Medium', 'Hard')),
  statement text not null,
  allowed_languages text[] not null default array['C', 'C++', 'Python', 'Java'],
  points integer not null default 10 check (points > 0),
  sample_input text not null default '',
  sample_output text not null default '',
  attachment_url text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 4. TEST CASES (hidden cases are NEVER readable by candidates via RLS)
create table if not exists public.test_cases (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  stdin text not null default '',
  expected_stdout text not null default '',
  weight integer not null default 1 check (weight > 0),
  is_hidden boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_test_cases_question on public.test_cases(question_id);

-- 5. ASSESSMENTS
create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  duration_minutes integer not null default 60 check (duration_minutes > 0),
  status text not null default 'Draft' check (status in ('Draft', 'Upcoming', 'Live', 'Completed')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 6. ASSESSMENT <-> QUESTIONS JOIN TABLE
create table if not exists public.assessment_questions (
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  position integer not null default 0,
  primary key (assessment_id, question_id)
);

-- 7. CANDIDATE TIME WINDOWS (per-candidate schedules + autosaved drafts)
create table if not exists public.candidate_windows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  started_at timestamptz,
  submitted_at timestamptz,
  status text not null default 'Scheduled' check (status in ('Scheduled', 'In Progress', 'Submitted', 'Expired')),
  drafts jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint valid_window check (ends_at > starts_at),
  unique (user_id, assessment_id)
);

create index if not exists idx_windows_user on public.candidate_windows(user_id);
create index if not exists idx_windows_assessment on public.candidate_windows(assessment_id);

-- 8. SUBMISSIONS
create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  window_id uuid not null references public.candidate_windows(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  language text not null,
  source_code text not null,
  passed_tests integer not null default 0,
  total_tests integer not null default 0,
  test_score numeric(5,2) not null default 0,
  ai_score numeric(5,2),
  ai_feedback text,
  final_points numeric(6,2) not null default 0,
  verdict text not null default 'Pending',
  execution_ms integer,
  created_at timestamptz not null default now()
);

create index if not exists idx_submissions_window on public.submissions(window_id);
create index if not exists idx_submissions_user on public.submissions(user_id);

-- ============================================================================
-- TRIGGER: Auto-create profile when a user signs up via Google OAuth
-- ============================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name),
        avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ============================================================================
-- SECURITY DEFINER HELPERS (avoids RLS infinite recursion on profiles)
-- ============================================================================
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and status = 'approved'
  );
$$;

create or replace function public.is_approved()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'approved'
  );
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (Defense-in-Depth)
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.platform_settings enable row level security;
alter table public.questions enable row level security;
alter table public.test_cases enable row level security;
alter table public.assessments enable row level security;
alter table public.assessment_questions enable row level security;
alter table public.candidate_windows enable row level security;
alter table public.submissions enable row level security;

-- Profiles: users read self; approved users read approved peers (leaderboard); admins read/write all
drop policy if exists "profiles_select_self_or_approved" on public.profiles;
create policy "profiles_select_self_or_approved" on public.profiles
  for select using (
    id = auth.uid()
    or public.is_admin()
    or (public.is_approved() and status = 'approved')
  );

drop policy if exists "profiles_admin_update" on public.profiles;
create policy "profiles_admin_update" on public.profiles
  for update using (public.is_admin());

-- Platform settings: approved users can read; only admins can update
drop policy if exists "settings_read" on public.platform_settings;
create policy "settings_read" on public.platform_settings
  for select using (public.is_approved() or public.is_admin());

drop policy if exists "settings_admin_all" on public.platform_settings;
create policy "settings_admin_all" on public.platform_settings
  for all using (public.is_admin());

-- Questions: admins manage all; approved users read only questions in their active/submitted windows
drop policy if exists "questions_admin_all" on public.questions;
create policy "questions_admin_all" on public.questions
  for all using (public.is_admin());

drop policy if exists "questions_candidate_read" on public.questions;
create policy "questions_candidate_read" on public.questions
  for select using (
    public.is_approved() and exists (
      select 1
      from public.assessment_questions aq
      join public.candidate_windows cw on cw.assessment_id = aq.assessment_id
      where aq.question_id = questions.id
        and cw.user_id = auth.uid()
        and cw.starts_at <= now()
    )
  );

-- Test cases: admins manage all; candidates ONLY read visible (is_hidden = false) cases
drop policy if exists "test_cases_admin_all" on public.test_cases;
create policy "test_cases_admin_all" on public.test_cases
  for all using (public.is_admin());

drop policy if exists "test_cases_candidate_visible" on public.test_cases;
create policy "test_cases_candidate_visible" on public.test_cases
  for select using (
    is_hidden = false and public.is_approved()
  );

-- Assessments & join table
drop policy if exists "assessments_admin_all" on public.assessments;
create policy "assessments_admin_all" on public.assessments
  for all using (public.is_admin());

drop policy if exists "assessments_candidate_read" on public.assessments;
create policy "assessments_candidate_read" on public.assessments
  for select using (
    public.is_approved() and exists (
      select 1 from public.candidate_windows cw
      where cw.assessment_id = assessments.id and cw.user_id = auth.uid()
    )
  );

drop policy if exists "aq_admin_all" on public.assessment_questions;
create policy "aq_admin_all" on public.assessment_questions
  for all using (public.is_admin());

drop policy if exists "aq_candidate_read" on public.assessment_questions;
create policy "aq_candidate_read" on public.assessment_questions
  for select using (public.is_approved());

-- Candidate windows: users read own windows; admins manage all
drop policy if exists "windows_admin_all" on public.candidate_windows;
create policy "windows_admin_all" on public.candidate_windows
  for all using (public.is_admin());

drop policy if exists "windows_candidate_read" on public.candidate_windows;
create policy "windows_candidate_read" on public.candidate_windows
  for select using (user_id = auth.uid() and public.is_approved());

-- Submissions: users read own submissions; admins read all
drop policy if exists "submissions_admin_all" on public.submissions;
create policy "submissions_admin_all" on public.submissions
  for all using (public.is_admin());

drop policy if exists "submissions_candidate_read" on public.submissions;
create policy "submissions_candidate_read" on public.submissions
  for select using (user_id = auth.uid() and public.is_approved());

-- ============================================================================
-- STORAGE BUCKET FOR QUESTION BRIEFS (PDF, DOCX, CSV)
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('question-files', 'question-files', false)
on conflict (id) do nothing;

-- ============================================================================
-- STARTER SEED DATA (3 classic DSA questions with sample + hidden test cases)
-- ============================================================================
do $$
declare
  q1 uuid;
  q2 uuid;
  q3 uuid;
  a1 uuid;
begin
  if not exists (select 1 from public.questions) then
    insert into public.questions (title, difficulty, statement, allowed_languages, points, sample_input, sample_output)
    values (
      'Two Sum',
      'Easy',
      E'Given an integer n, a target integer t, and an array of n space-separated integers, print the 0-based indices (i j, with i < j) of the two numbers that add up to t.

Input Format:
Line 1: n t
Line 2: a[0] a[1] ... a[n-1]

Output Format:
Two space-separated indices i j.',
      array['C', 'C++', 'Python', 'Java'],
      10,
      E'4 9
2 7 11 15',
      '0 1'
    ) returning id into q1;

    insert into public.test_cases (question_id, stdin, expected_stdout, weight, is_hidden) values
      (q1, E'4 9
2 7 11 15', '0 1', 1, false),
      (q1, E'3 6
3 2 4', '1 2', 2, true),
      (q1, E'2 6
3 3', '0 1', 2, true),
      (q1, E'5 -1
-3 4 3 90 -4', '1 4', 3, true);

    insert into public.questions (title, difficulty, statement, allowed_languages, points, sample_input, sample_output)
    values (
      'Reverse a Sequence',
      'Medium',
      E'Given an integer n followed by n space-separated integers representing a singly linked list, reverse the list and print the reversed elements separated by single spaces.

Input Format:
Line 1: n
Line 2: n space-separated integers

Output Format:
The reversed sequence separated by spaces.',
      array['C', 'C++', 'Python', 'Java'],
      20,
      E'5
1 2 3 4 5',
      '5 4 3 2 1'
    ) returning id into q2;

    insert into public.test_cases (question_id, stdin, expected_stdout, weight, is_hidden) values
      (q2, E'5
1 2 3 4 5', '5 4 3 2 1', 1, false),
      (q2, E'1
42', '42', 2, true),
      (q2, E'4
-10 0 7 99', '99 7 0 -10', 3, true);

    insert into public.questions (title, difficulty, statement, allowed_languages, points, sample_input, sample_output)
    values (
      'Longest Substring Without Repeating Characters',
      'Medium',
      E'Given a single line string s (no spaces), print the length of the longest substring without repeating characters.

Input Format:
Line 1: string s

Output Format:
A single integer representing the maximum length.',
      array['C', 'C++', 'Python', 'Java'],
      20,
      'abcabcbb',
      '3'
    ) returning id into q3;

    insert into public.test_cases (question_id, stdin, expected_stdout, weight, is_hidden) values
      (q3, 'abcabcbb', '3', 1, false),
      (q3, 'bbbbb', '1', 2, true),
      (q3, 'pwwkew', '3', 2, true),
      (q3, 'dvdf', '3', 3, true);

    insert into public.assessments (name, description, duration_minutes, status)
    values (
      'Data Structures — Set A',
      'Starter screening assessment covering hashing, lists, and sliding window.',
      60,
      'Live'
    ) returning id into a1;

    insert into public.assessment_questions (assessment_id, question_id, position) values
      (a1, q1, 0),
      (a1, q2, 1),
      (a1, q3, 2);
  end if;
end $$;
