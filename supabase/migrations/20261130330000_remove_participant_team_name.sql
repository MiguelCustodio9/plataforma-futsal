-- A inscrição passa a identificar a equipa pelo clube e pelo escalão.
-- Remove a designação manual que deixou de fazer parte do formulário.

alter table public.competition_participants
  drop constraint if exists competition_participant_team_unique;

alter table public.competition_participants
  drop column if exists team_name;

create unique index if not exists competition_participant_competition_club_age_unique
  on public.competition_participants (competition_id, club_id, age_group)
  where age_group is not null;

comment on table public.competition_participants is
  'Equipas inscritas numa competição, identificadas pelo clube e pelo escalão.';
