create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text,
  event_type text not null default 'other'
    check (event_type in ('meeting','dinner','social','other')),
  event_date date not null,
  start_time time,
  end_time time,
  location text,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_events_valid_time check (start_time is null or end_time is null or end_time > start_time)
);

create index if not exists calendar_events_date_idx on public.calendar_events(event_date, start_time);
alter table public.calendar_events enable row level security;

drop policy if exists calendar_events_read_team on public.calendar_events;
create policy calendar_events_read_team on public.calendar_events
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());

drop policy if exists calendar_events_insert_manager on public.calendar_events;
create policy calendar_events_insert_manager on public.calendar_events
  for insert to authenticated
  with check (public.current_user_can_manage_players() and created_by = auth.uid());

drop policy if exists calendar_events_update_manager on public.calendar_events;
create policy calendar_events_update_manager on public.calendar_events
  for update to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

drop policy if exists calendar_events_delete_manager on public.calendar_events;
create policy calendar_events_delete_manager on public.calendar_events
  for delete to authenticated
  using (public.current_user_can_manage_players());

create or replace function public.set_calendar_event_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists calendar_events_set_updated_at on public.calendar_events;
create trigger calendar_events_set_updated_at before update on public.calendar_events
for each row execute function public.set_calendar_event_updated_at();
