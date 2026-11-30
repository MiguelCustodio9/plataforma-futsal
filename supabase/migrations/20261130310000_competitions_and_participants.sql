-- Competições: registo das provas e equipas participantes
create table if not exists public.competitions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 160),
  season_label text not null check (char_length(btrim(season_label)) between 4 and 20),
  sport text not null check (char_length(btrim(sport)) between 2 and 80),
  gender text not null check (gender in ('Feminino', 'Masculino', 'Misto')),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint competitions_identity_unique unique (name, season_label, sport, gender)
);

create table if not exists public.competition_participants (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete restrict,
  team_name text not null check (char_length(btrim(team_name)) between 1 and 100),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  constraint competition_participant_team_unique unique (competition_id, club_id, team_name)
);

create index if not exists competitions_season_idx on public.competitions (season_label desc);
create index if not exists competition_participants_competition_idx on public.competition_participants (competition_id);
create index if not exists competition_participants_club_idx on public.competition_participants (club_id);

alter table public.competitions enable row level security;
alter table public.competition_participants enable row level security;

drop policy if exists competitions_read on public.competitions;
create policy competitions_read on public.competitions
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());

drop policy if exists competitions_manage on public.competitions;
create policy competitions_manage on public.competitions
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

drop policy if exists competition_participants_read on public.competition_participants;
create policy competition_participants_read on public.competition_participants
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());

drop policy if exists competition_participants_manage on public.competition_participants;
create policy competition_participants_manage on public.competition_participants
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

grant select, insert, update, delete on public.competitions to authenticated;
grant select, insert, update, delete on public.competition_participants to authenticated;

comment on table public.competitions is 'Competições oficiais organizadas por época, modalidade e género.';
comment on table public.competition_participants is 'Equipas inscritas numa competição; cada equipa pertence a um clube da base central.';
comment on column public.competition_participants.team_name is 'Designação da equipa dentro do clube, permitindo vários escalões/equipas do mesmo clube na mesma competição.';
