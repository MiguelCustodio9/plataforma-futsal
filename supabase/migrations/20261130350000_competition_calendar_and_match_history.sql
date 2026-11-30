-- Calendários, jornadas, pavilhões e histórico de alterações dos jogos.

create table if not exists public.pavilions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 160),
  country text not null default 'Portugal',
  city text,
  address text,
  notes text,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists pavilions_name_city_unique
  on public.pavilions (lower(name), lower(coalesce(city, '')));

create table if not exists public.competition_matches (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  phase_id uuid not null references public.competition_phases(id) on delete cascade,
  group_id uuid references public.competition_groups(id) on delete set null,
  round_number integer not null default 1 check (round_number > 0),
  match_date date,
  kickoff_time time,
  pavilion_id uuid references public.pavilions(id) on delete set null,
  home_participant_id uuid references public.competition_participants(id) on delete restrict,
  away_participant_id uuid references public.competition_participants(id) on delete restrict,
  home_is_own_team boolean not null default false,
  away_is_own_team boolean not null default false,
  home_score integer check (home_score is null or home_score >= 0),
  away_score integer check (away_score is null or away_score >= 0),
  status text not null default 'scheduled'
    check (status in ('scheduled','live','completed','postponed','interrupted','cancelled')),
  notes text,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint competition_match_different_teams check (
    (home_participant_id is not null or home_is_own_team)
    and (away_participant_id is not null or away_is_own_team)
    and not (home_is_own_team and away_is_own_team)
    and (home_participant_id is null or away_participant_id is null or home_participant_id <> away_participant_id)
  )
);

create index if not exists competition_matches_competition_date_idx
  on public.competition_matches (competition_id, match_date, kickoff_time);
create index if not exists competition_matches_phase_round_idx
  on public.competition_matches (phase_id, round_number);
create index if not exists competition_matches_home_idx
  on public.competition_matches (home_participant_id);
create index if not exists competition_matches_away_idx
  on public.competition_matches (away_participant_id);

create table if not exists public.competition_match_history (
  id bigint generated always as identity primary key,
  match_id uuid not null references public.competition_matches(id) on delete cascade,
  changed_by uuid references public.profiles(id) default auth.uid(),
  changed_at timestamptz not null default now(),
  old_values jsonb not null,
  new_values jsonb not null,
  changed_fields text[] not null default '{}'
);

create or replace function public.audit_competition_match_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_data jsonb := to_jsonb(old);
  new_data jsonb := to_jsonb(new);
  changed text[];
begin
  select coalesce(array_agg(key order by key), '{}')
    into changed
  from jsonb_each(new_data) as n(key, value)
  where old_data -> key is distinct from n.value
    and key not in ('updated_at');

  if cardinality(changed) > 0 then
    insert into public.competition_match_history(match_id, changed_by, old_values, new_values, changed_fields)
    values (old.id, auth.uid(), old_data, new_data, changed);
  end if;
  return new;
end;
$$;

drop trigger if exists competition_match_audit_update on public.competition_matches;
create trigger competition_match_audit_update
after update on public.competition_matches
for each row execute function public.audit_competition_match_update();

alter table public.pavilions enable row level security;
alter table public.competition_matches enable row level security;
alter table public.competition_match_history enable row level security;

drop policy if exists pavilions_read on public.pavilions;
create policy pavilions_read on public.pavilions
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists pavilions_manage on public.pavilions;
create policy pavilions_manage on public.pavilions
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

drop policy if exists competition_matches_read on public.competition_matches;
create policy competition_matches_read on public.competition_matches
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists competition_matches_manage on public.competition_matches;
create policy competition_matches_manage on public.competition_matches
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

drop policy if exists competition_match_history_read on public.competition_match_history;
create policy competition_match_history_read on public.competition_match_history
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());

grant select, insert, update, delete on public.pavilions to authenticated;
grant select, insert, update, delete on public.competition_matches to authenticated;
grant select on public.competition_match_history to authenticated;
grant usage, select on sequence public.competition_match_history_id_seq to authenticated;

comment on table public.pavilions is 'Base central de pavilhões e recintos desportivos.';
comment on table public.competition_matches is 'Calendário de jogos de cada competição, fase e jornada, incluindo resultados e estado.';
comment on table public.competition_match_history is 'Histórico automático e imutável das alterações aos dados de cada jogo.';
