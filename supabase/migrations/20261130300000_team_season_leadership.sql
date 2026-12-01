-- Capitanias associadas a cada época, preservando as designações históricas.
create table if not exists public.team_season_leadership (
  season_label text primary key
    check (length(trim(season_label)) between 4 and 20),
  captain_player_id uuid references public.players(id) on delete set null,
  vice_captain_player_id uuid references public.players(id) on delete set null,
  third_captain_player_id uuid references public.players(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint team_season_leadership_distinct_players check (
    (captain_player_id is null or captain_player_id <> vice_captain_player_id)
    and (captain_player_id is null or captain_player_id <> third_captain_player_id)
    and (vice_captain_player_id is null or vice_captain_player_id <> third_captain_player_id)
  )
);

alter table public.team_season_leadership enable row level security;
revoke all on public.team_season_leadership from public, anon, authenticated;
grant select, insert, update on public.team_season_leadership to authenticated;

drop policy if exists team_season_leadership_read on public.team_season_leadership;
create policy team_season_leadership_read
on public.team_season_leadership for select to authenticated
using (public.current_user_can_read_players() or public.current_user_can_manage_players());

drop policy if exists team_season_leadership_manage on public.team_season_leadership;
create policy team_season_leadership_manage
on public.team_season_leadership for all to authenticated
using (public.current_user_can_manage_players())
with check (public.current_user_can_manage_players());

comment on table public.team_season_leadership is
  'Capitã, vice-capitã e terceira capitã por época. Os registos de épocas anteriores são preservados.';
