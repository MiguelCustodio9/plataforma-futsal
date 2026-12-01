alter table public.competition_matches
  add column if not exists administrative_loss_side text;

alter table public.competition_matches
  drop constraint if exists competition_matches_administrative_loss_side_check;

alter table public.competition_matches
  add constraint competition_matches_administrative_loss_side_check
  check (administrative_loss_side is null or administrative_loss_side in ('home', 'away'));

comment on column public.competition_matches.administrative_loss_side is
  'Identifica a equipa que sofreu derrota administrativa; o resultado oficial é 0-3 para a equipa visitante ou 3-0 para a equipa da casa.';
