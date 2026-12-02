-- Integra minutagem, titularidades, entradas como suplente e posições por intervalo.
alter table public.match_player_position_periods
  add column if not exists start_second smallint not null default 0 check (start_second between 0 and 59),
  add column if not exists end_second smallint check (end_second is null or end_second between 0 and 59),
  add column if not exists position_slot text;

alter table public.match_player_ratings
  add column if not exists is_starting boolean not null default false,
  add column if not exists substitute_appearances integer not null default 0 check (substitute_appearances >= 0),
  add column if not exists position_minutes jsonb not null default '{}'::jsonb;

create index if not exists match_player_position_periods_open_idx
  on public.match_player_position_periods(match_id, period, player_id) where end_minute is null;

comment on column public.match_player_ratings.minutes_played is
  'Minutos acumulados a partir dos intervalos de presença em campo, com precisão ao segundo.';
comment on column public.match_player_ratings.is_starting is
  'Indica se a atleta integrou o cinco inicial em pelo menos um período do encontro.';
comment on column public.match_player_ratings.substitute_appearances is
  'Número de entradas em campo como suplente registadas no encontro.';
comment on column public.match_player_ratings.position_minutes is
  'Minutos acumulados por posição, calculados a partir dos intervalos de posição.';
comment on column public.match_player_position_periods.position_slot is
  'Posição exata em campo, incluindo Ala E e Ala D, para reconstruir o alinhamento.';
