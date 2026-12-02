-- Classificações automáticas individuais e coletivas por encontro.
create table if not exists public.match_player_ratings (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.competition_matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  season_label text not null,
  match_date date,
  rating numeric(4,2) not null check (rating between 0 and 10),
  minutes_played numeric(6,2) not null default 0 check (minutes_played >= 0),
  goals integer not null default 0,
  assists integer not null default 0,
  goals_conceded integer not null default 0,
  stats jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint match_player_ratings_unique unique (match_id, player_id)
);
create index if not exists match_player_ratings_player_season_idx
  on public.match_player_ratings(player_id, season_label, match_date desc);
create table if not exists public.match_team_ratings (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references public.competition_matches(id) on delete cascade,
  season_label text not null,
  match_date date,
  rating numeric(4,2) not null check (rating between 0 and 10),
  components jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.match_player_ratings enable row level security;
alter table public.match_team_ratings enable row level security;
revoke all on public.match_player_ratings, public.match_team_ratings from public, anon, authenticated;
grant select, insert, update, delete on public.match_player_ratings, public.match_team_ratings to authenticated;
drop policy if exists match_player_ratings_read on public.match_player_ratings;
create policy match_player_ratings_read on public.match_player_ratings for select to authenticated
using (public.current_user_can_read_players() or public.current_user_can_manage_players()
  or exists(select 1 from public.players p where p.id=player_id and p.profile_id=(select auth.uid())));
drop policy if exists match_player_ratings_manage on public.match_player_ratings;
create policy match_player_ratings_manage on public.match_player_ratings for all to authenticated
using (public.current_user_can_manage_players()) with check (public.current_user_can_manage_players());
drop policy if exists match_team_ratings_read on public.match_team_ratings;
create policy match_team_ratings_read on public.match_team_ratings for select to authenticated
using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists match_team_ratings_manage on public.match_team_ratings;
create policy match_team_ratings_manage on public.match_team_ratings for all to authenticated
using (public.current_user_can_manage_players()) with check (public.current_user_can_manage_players());
comment on table public.match_player_ratings is 'Classificação automática por atleta e jogo, recalculável a partir dos eventos.';
comment on table public.match_team_ratings is 'Classificação coletiva automática da equipa por jogo.';

-- Preserva a duração regulamentar mesmo quando o relógio passa para prolongamento.
alter table public.match_clock_state
  add column if not exists regular_period_duration_seconds integer not null default 1200
  check (regular_period_duration_seconds between 60 and 3600);
update public.match_clock_state
set regular_period_duration_seconds = half_duration_seconds
where period <= number_of_periods;
