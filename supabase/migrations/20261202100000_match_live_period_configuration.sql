-- Configuração persistente do centro de jogo e suporte a cinco inicial por período.
alter table public.match_clock_state
  add column if not exists number_of_periods smallint not null default 2
    check (number_of_periods in (2, 4)),
  add column if not exists overtime_allowed boolean not null default false,
  add column if not exists phase_status text not null default 'setup'
    check (phase_status in ('setup', 'live', 'completed'));

alter table public.match_lineups
  drop constraint if exists match_lineups_period_check;

alter table public.match_lineups
  add constraint match_lineups_period_check
  check (period between 1 and 5);
