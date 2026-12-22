-- CodeRank P0 RLS Enforcement & Audit Script
-- Run in Supabase -> SQL Editor -> New query

DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'programs',
    'profiles',
    'questions',
    'test_cases',
    'question_solutions',
    'question_submission_logs',
    'program_tasks',
    'task_assignments',
    'program_chat_messages',
    'user_bans',
    'platform_settings'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
      RAISE NOTICE 'RLS enabled on public.%', tbl;
    END IF;
  END LOOP;
END $$;

-- Verify RLS status across all public tables (every row should show rls_enabled = true)
SELECT
  tablename AS table_name,
  rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- Inspect active policies on all public tables
SELECT
  tablename AS table_name,
  policyname,
  cmd AS command,
  roles
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;
