alter table public.match_substitutions
  add column if not exists position_slot text;

comment on column public.match_substitutions.position_slot is
  'Posição ocupada no momento da substituição (GR, Fixo, Ala E, Ala D ou Pivot).';
