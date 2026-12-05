-- Remove o perímetro abdominal da ficha e das avaliações físicas.
alter table public.player_physical_evaluations
  drop column if exists abdominal_perimeter;

alter table public.players
  drop column if exists abdominal_perimeter;
