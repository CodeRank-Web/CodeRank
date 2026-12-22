-- Shared Postgres rate-limiting table + atomic RPC for Vercel serverless instances
-- Run once in Supabase SQL Editor.

create table if not exists public.rate_limit_buckets (
  key text primary key,
  count integer not null default 1,
  reset_at timestamptz not null
);

alter table public.rate_limit_buckets enable row level security;

-- Revoke direct client access; only service_role / SECURITY DEFINER RPC touches this table.
revoke all on table public.rate_limit_buckets from anon, authenticated;

create or replace function public.check_rate_limit(
  p_key text,
  p_max_requests integer,
  p_window_ms integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window interval := (greatest(p_window_ms, 1000) || ' milliseconds')::interval;
  v_count integer;
  v_reset_at timestamptz;
  v_retry_sec integer;
begin
  -- Opportunistic cleanup of expired buckets (~2% of calls)
  if random() < 0.02 then
    delete from public.rate_limit_buckets where reset_at < v_now - interval '5 minutes';
  end if;

  insert into public.rate_limit_buckets (key, count, reset_at)
  values (p_key, 1, v_now + v_window)
  on conflict (key) do update
  set
    count = case
      when public.rate_limit_buckets.reset_at <= v_now then 1
      else public.rate_limit_buckets.count + 1
    end,
    reset_at = case
      when public.rate_limit_buckets.reset_at <= v_now then v_now + v_window
      else public.rate_limit_buckets.reset_at
    end
  returning count, reset_at into v_count, v_reset_at;

  if v_count > p_max_requests then
    v_retry_sec := greatest(1, ceil(extract(epoch from (v_reset_at - v_now)))::integer);
    return jsonb_build_object('allowed', false, 'retry_after_sec', v_retry_sec);
  end if;

  return jsonb_build_object('allowed', true, 'retry_after_sec', 0);
end;
$$;

revoke all on function public.check_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_rate_limit(text, integer, integer) to service_role;
