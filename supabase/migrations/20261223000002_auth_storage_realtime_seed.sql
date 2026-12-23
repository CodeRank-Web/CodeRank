-- Post-snapshot migration: objects outside `public` schema + default seed row
-- Safe and idempotent on both fresh local resets (`supabase db reset`) and existing live DBs.

-- 1. Auth trigger: auto-create public.profiles row on new auth.users signup
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. Private storage buckets used by Question Bank and Task ZIP submissions
insert into storage.buckets (id, name, public)
values
  ('question-files', 'question-files', false),
  ('task-submissions', 'task-submissions', false)
on conflict (id) do nothing;

-- 3. Supabase Realtime publication tables
do $do$
declare
  tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array[
      'profiles',
      'question_submission_logs',
      'task_assignments',
      'question_solutions',
      'program_chat_messages'
    ] loop
      if to_regclass('public.' || tbl) is not null
         and not exists (
           select 1
           from pg_publication_tables
           where pubname = 'supabase_realtime'
             and schemaname = 'public'
             and tablename = tbl
         ) then
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      end if;
    end loop;
  end if;
end $do$;

-- 4. Default platform_settings singleton row
insert into public.platform_settings (id)
values (1)
on conflict (id) do nothing;
