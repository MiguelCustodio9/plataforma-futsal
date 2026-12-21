alter table public.player_physical_evaluations
  add column if not exists bmi numeric(5,2);
