-- Define os formatos competitivos e o número de mãos por fase eliminatória.
-- As competições já existentes ficam como formato personalizado para não presumir
-- o seu regulamento; as novas competições começam como campeonato no formulário.

alter table public.competitions
  add column if not exists competition_format text not null default 'custom';

alter table public.competitions
  drop constraint if exists competitions_competition_format_check;

alter table public.competitions
  add constraint competitions_competition_format_check
  check (competition_format in ('championship', 'cup', 'groups_final', 'tournament', 'custom'));

alter table public.competition_phases
  add column if not exists legs_per_tie integer not null default 1;

alter table public.competition_phases
  drop constraint if exists competition_phases_legs_per_tie_check;

alter table public.competition_phases
  add constraint competition_phases_legs_per_tie_check
  check (legs_per_tie in (1, 2));

comment on column public.competitions.competition_format is
  'Formato competitivo: campeonato, taça, grupos com fase final, torneio ou formato personalizado.';

comment on column public.competition_phases.legs_per_tie is
  'Número de mãos por eliminatória nesta fase: uma ou duas. Aplicável às fases knockout.';
