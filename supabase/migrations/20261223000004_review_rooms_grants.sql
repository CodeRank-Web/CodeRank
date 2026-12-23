grant all on table public.review_rooms to service_role;
grant all on table public.review_room_participants to service_role;
grant select, insert, update, delete on table public.review_rooms to authenticated;
grant select, insert, update, delete on table public.review_room_participants to authenticated;
