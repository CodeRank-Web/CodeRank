-- CodeRank Realtime Approval Requests + Speed Indexes
-- Run once in Supabase Dashboard -> SQL Editor

-- 1. Enable Supabase Realtime on public.profiles so new signup/approval requests
--    push to admins instantaneously without reloading.
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'profiles'
  ) then
    alter publication supabase_realtime add table public.profiles;
  end if;
end $$;

-- 2. Pending approval requests & candidate sorting
create index if not exists idx_profiles_status_created
  on public.profiles (status, created_at desc);

-- 3. Program Chat history speed
do $$
begin
  if to_regclass('public.program_chat_messages') is not null then
    execute 'create index if not exists idx_chat_program_created on public.program_chat_messages (program_id, created_at desc)';
  end if;
end $$;

-- 4. Task assignments (Submissions & Points + Leaderboard speed)
do $$
begin
  if to_regclass('public.task_assignments') is not null then
    execute 'create index if not exists idx_task_assignments_candidate on public.task_assignments (candidate_id, created_at desc)';
    execute 'create index if not exists idx_task_assignments_task on public.task_assignments (task_id, candidate_id)';
  end if;
end $$;

-- 5. Bans & Moderation speed (checks whichever ban table name exists)
do $$
begin
  if to_regclass('public.user_bans') is not null then
    execute 'create index if not exists idx_user_bans_active on public.user_bans (user_id, created_at desc)';
  end if;
  if to_regclass('public.bans') is not null then
    execute 'create index if not exists idx_bans_active on public.bans (user_id, created_at desc)';
  end if;
end $$;
