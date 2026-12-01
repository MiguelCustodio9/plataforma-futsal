-- Estado persistente do cronómetro e posse do jogo em direto.
create table if not exists public.match_live_state (
  match_id uuid primary key references public.competition_matches(id) on delete cascade,
  current_period smallint not null default 1 check (current_period between 1 and 5),
  elapsed_seconds integer not null default 0 check (elapsed_seconds >= 0),
  is_running boolean not null default false,
  started_at timestamptz,
  first_half_seconds integer not null default 1200 check (first_half_seconds between 60 and 7200),
  second_half_seconds integer not null default 1200 check (second_half_seconds between 60 and 7200),
  extra_half_seconds integer not null default 300 check (extra_half_seconds between 60 and 3600),
  possession_side text check (possession_side in ('own','opponent')),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  constraint match_live_state_running_started check (not is_running or started_at is not null)
);

alter table public.match_live_state enable row level security;

drop policy if exists match_live_state_read on public.match_live_state;
create policy match_live_state_read on public.match_live_state
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());

drop policy if exists match_live_state_manage on public.match_live_state;
create policy match_live_state_manage on public.match_live_state
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

grant select, insert, update, delete on public.match_live_state to authenticated;

comment on table public.match_live_state is 'Estado partilhado do cronómetro, duração dos períodos e posse de bola durante o jogo.';
