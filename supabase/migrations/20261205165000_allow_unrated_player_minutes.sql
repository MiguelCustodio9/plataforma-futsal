-- Mantém a minutagem e as estatísticas das atletas com menos de três minutos,
-- permitindo que apenas a classificação individual fique por atribuir.
alter table public.match_player_ratings
  alter column rating drop not null;
comment on column public.match_player_ratings.rating is
  'Classificação automática de 0 a 10; NULL quando a atleta jogou menos de três minutos.';
