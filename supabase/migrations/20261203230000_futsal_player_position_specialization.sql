-- Especializa as posições das atletas para o modelo de futsal 3x1.
-- Mantém os valores antigos apenas para preservar registos existentes; a interface
-- deixa de permitir a criação de novas posições genéricas ou "Universal".
alter table public.players
  drop constraint if exists players_positions_valid;

alter table public.players
  add constraint players_positions_valid
  check (
    positions <@ array[
      'GR',
      'Fixo',
      'Ala esquerda',
      'Ala direita',
      'Pivot',
      'Ala',
      'Universal'
    ]::text[]
    and cardinality(positions) between 1 and 2
    and (cardinality(positions) < 2 or positions[1] <> positions[2])
    and (not ('Universal' = any(positions)) or cardinality(positions) = 1)
  );
