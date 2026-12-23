-- Private review rooms with DB-backed participant authorization

create table if not exists public.review_rooms (
  id uuid primary key default gen_random_uuid(),
  program_id uuid references public.programs(id) on delete cascade,
  slug text not null unique,
  title text not null default '1-on-1 Screen Review',
  created_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'ended')),
  expires_at timestamptz not null default (now() + interval '12 hours'),
  created_at timestamptz not null default now()
);

create table if not exists public.review_room_participants (
  room_id uuid not null references public.review_rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  invited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index if not exists idx_review_rooms_status_expires
  on public.review_rooms (status, expires_at desc);

create index if not exists idx_review_room_participants_user
  on public.review_room_participants (user_id, room_id);

alter table public.review_rooms enable row level security;
alter table public.review_room_participants enable row level security;

drop policy if exists "review_rooms_admin_all" on public.review_rooms;
create policy "review_rooms_admin_all" on public.review_rooms
  for all
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "review_rooms_participant_read" on public.review_rooms;
create policy "review_rooms_participant_read" on public.review_rooms
  for select
  using (
    public.is_approved()
    and exists (
      select 1
      from public.review_room_participants p
      where p.room_id = review_rooms.id
        and p.user_id = auth.uid()
    )
  );

drop policy if exists "review_room_participants_admin_all" on public.review_room_participants;
create policy "review_room_participants_admin_all" on public.review_room_participants
  for all
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "review_room_participants_self_read" on public.review_room_participants;
create policy "review_room_participants_self_read" on public.review_room_participants
  for select
  using (user_id = auth.uid() and public.is_approved());
