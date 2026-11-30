-- Permite criar primeiro a ficha mínima da jogadora.
-- Os restantes dados são preenchidos posteriormente na edição da ficha.
alter table public.players
  alter column sex drop not null,
  alter column nationality drop not null,
  alter column dominant_foot drop not null;

comment on column public.players.sex is
  'Pode ficar por preencher na criação inicial da ficha.';
comment on column public.players.nationality is
  'Pode ficar por preencher na criação inicial da ficha.';
comment on column public.players.dominant_foot is
  'Pode ficar por preencher na criação inicial da ficha.';


-- A posição pode ficar por definir na criação inicial da ficha.
-- A edição continua a validar que é escolhida pelo menos uma posição na interface.
alter table public.players
  drop constraint if exists players_positions_valid;

alter table public.players
  add constraint players_positions_valid check (
    positions <@ array['GR', 'Fixo', 'Ala', 'Pivot', 'Universal']::text[]
    and cardinality(positions) <= 2
    and (cardinality(positions) < 2 or positions[1] <> positions[2])
    and (not ('Universal' = any(positions)) or cardinality(positions) = 1)
  );
