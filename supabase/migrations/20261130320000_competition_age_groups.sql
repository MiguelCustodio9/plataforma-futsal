-- Escalões associados à competição e a cada equipa participante.
-- Mantém os registos anteriores válidos; novos registos passam a exigir escalão na aplicação.

alter table public.competitions
  add column if not exists age_group text;

alter table public.competition_participants
  add column if not exists age_group text;

alter table public.competitions
  drop constraint if exists competitions_age_group_check;

alter table public.competitions
  add constraint competitions_age_group_check
  check (
    age_group is null
    or age_group in (
      'Seniores', 'Juniores', 'Juvenis', 'Iniciados',
      'Infantis', 'Benjamins', 'Traquinas', 'Petizes'
    )
  );

alter table public.competition_participants
  drop constraint if exists competition_participants_age_group_check;

alter table public.competition_participants
  add constraint competition_participants_age_group_check
  check (
    age_group is null
    or age_group in (
      'Seniores', 'Juniores', 'Juvenis', 'Iniciados',
      'Infantis', 'Benjamins', 'Traquinas', 'Petizes'
    )
  );

create index if not exists competitions_age_group_idx
  on public.competitions (age_group);

create index if not exists competition_participants_age_group_idx
  on public.competition_participants (age_group);

comment on column public.competitions.age_group is
  'Escalão principal a que a competição se destina.';

comment on column public.competition_participants.age_group is
  'Escalão da equipa inscrita nesta competição.';
