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
