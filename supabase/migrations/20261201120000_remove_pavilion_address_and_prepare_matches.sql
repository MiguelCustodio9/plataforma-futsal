-- Remove a morada dos pavilhões e prepara o módulo Jogos para oficiais e amigáveis.
alter table public.pavilions drop column if exists address;
comment on table public.pavilions is 'Base central de pavilhões identificados por nome, país e localidade.';

alter table public.competition_matches
  alter column competition_id drop not null,
  alter column phase_id drop not null;

alter table public.competition_matches
  add column if not exists match_type text not null default 'official',
  add column if not exists friendly_type text,
  add column if not exists opponent_club_id uuid references public.clubs(id) on delete restrict,
  add column if not exists opponent_age_group text;

alter table public.competition_matches drop constraint if exists competition_match_different_teams;
alter table public.competition_matches
  add constraint competition_match_different_teams check (
    (
      match_type = 'official' and competition_id is not null and phase_id is not null
      and opponent_club_id is null
      and (home_participant_id is not null or home_is_own_team)
      and (away_participant_id is not null or away_is_own_team)
      and not (home_is_own_team and away_is_own_team)
      and (home_participant_id is null or away_participant_id is null or home_participant_id <> away_participant_id)
    )
    or
    (
      match_type = 'friendly' and competition_id is null and phase_id is null
      and home_participant_id is null and away_participant_id is null
      and opponent_club_id is not null and opponent_age_group is not null
      and home_is_own_team <> away_is_own_team
    )
  );

alter table public.competition_matches
  add constraint competition_match_type_valid check (
    (match_type = 'official' and friendly_type is null)
    or (match_type = 'friendly' and friendly_type is not null and friendly_type in ('preparation','presentation','tournament','commemorative','other'))
  );

create index if not exists competition_matches_opponent_club_idx
  on public.competition_matches (opponent_club_id);

comment on column public.competition_matches.match_type is 'Tipo de jogo: oficial ou amigável; os amigáveis permanecem integrados na lista geral de Jogos.';
comment on column public.competition_matches.friendly_type is 'Classificação do amigável: preparação, apresentação, torneio, comemorativo ou outro.';
comment on column public.competition_matches.opponent_club_id is 'Clube adversário nos jogos amigáveis.';
comment on column public.competition_matches.opponent_age_group is 'Escalão da equipa adversária nos jogos amigáveis.';
