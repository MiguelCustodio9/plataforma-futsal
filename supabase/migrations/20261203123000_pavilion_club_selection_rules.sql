-- Treinos passam a guardar o pavilhão selecionado, sem perder a localização textual dos registos antigos.
alter table public.training_sessions
  add column if not exists pavilion_id uuid null
  references public.pavilions(id) on delete set null;

comment on column public.training_sessions.pavilion_id is
  'Pavilhão selecionado entre os que estão associados ao clube da equipa configurada na plataforma.';

create or replace function public.validate_training_pavilion_club()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  own_club_id uuid;
begin
  if new.pavilion_id is null then
    return new;
  end if;

  select c.id into own_club_id
  from public.platform_settings ps
  join public.clubs c
    on lower(trim(c.name)) = lower(trim(ps.club_name))
  where ps.singleton = true
  limit 1;

  if own_club_id is null or not exists (
    select 1
    from public.pavilion_clubs pc
    where pc.pavilion_id = new.pavilion_id
      and pc.club_id = own_club_id
  ) then
    raise exception 'O pavilhão selecionado não está associado ao clube da equipa.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists training_sessions_validate_pavilion_club on public.training_sessions;
create trigger training_sessions_validate_pavilion_club
before insert or update of pavilion_id on public.training_sessions
for each row execute function public.validate_training_pavilion_club();

create or replace function public.validate_match_pavilion_club()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  own_club_id uuid;
  home_club_id uuid;
  away_club_id uuid;
begin
  if new.pavilion_id is null then
    return new;
  end if;

  select c.id into own_club_id
  from public.platform_settings ps
  join public.clubs c
    on lower(trim(c.name)) = lower(trim(ps.club_name))
  where ps.singleton = true
  limit 1;

  if new.home_is_own_team then
    home_club_id := own_club_id;
  elsif new.match_type = 'friendly' then
    home_club_id := new.opponent_club_id;
  else
    select cp.club_id into home_club_id
    from public.competition_participants cp
    where cp.id = new.home_participant_id;
  end if;

  if new.away_is_own_team then
    away_club_id := own_club_id;
  elsif new.match_type = 'friendly' then
    away_club_id := new.opponent_club_id;
  else
    select cp.club_id into away_club_id
    from public.competition_participants cp
    where cp.id = new.away_participant_id;
  end if;

  if not exists (
    select 1
    from public.pavilion_clubs pc
    where pc.pavilion_id = new.pavilion_id
      and pc.club_id in (home_club_id, away_club_id)
  ) then
    raise exception 'O pavilhão selecionado não está associado a nenhum dos clubes deste jogo.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists competition_matches_validate_pavilion_club on public.competition_matches;
create trigger competition_matches_validate_pavilion_club
before insert or update of pavilion_id, home_participant_id, away_participant_id,
  home_is_own_team, away_is_own_team, match_type, opponent_club_id
on public.competition_matches
for each row execute function public.validate_match_pavilion_club();
