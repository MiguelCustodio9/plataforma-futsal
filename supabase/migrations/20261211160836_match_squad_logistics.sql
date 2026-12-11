-- Informação logística da convocatória: concentração e carrinha.
alter table public.match_squad_settings
  add column if not exists meeting_location text,
  add column if not exists meeting_time time,
  add column if not exists van_location text,
  add column if not exists van_time time;
