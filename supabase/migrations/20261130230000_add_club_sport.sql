-- Identifica a modalidade desportiva de cada clube da base central.
alter table public.clubs
  add column if not exists sport text;

comment on column public.clubs.sport is
  'Modalidade principal do clube, por exemplo Futsal, Futebol ou outra modalidade.';
