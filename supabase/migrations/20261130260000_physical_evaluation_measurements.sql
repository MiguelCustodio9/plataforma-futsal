-- Guarda medições antropométricas na própria sessão de avaliação física.
-- Os valores são repetidos nas cinco linhas da sessão para manter o registo conjunto atómico.
alter table public.player_physical_evaluations
  add column if not exists weight_kg numeric(6,2)
    check (weight_kg is null or weight_kg between 0.1 and 300),
  add column if not exists height_cm numeric(6,2)
    check (height_cm is null or height_cm between 50 and 250),
  add column if not exists abdominal_perimeter numeric(6,2)
    check (abdominal_perimeter is null or abdominal_perimeter between 0.1 and 300);

comment on column public.player_physical_evaluations.weight_kg is
  'Peso da atleta, em kg, medido na data da sessão de avaliação física.';
comment on column public.player_physical_evaluations.height_cm is
  'Altura da atleta, em cm, medida na data da sessão de avaliação física.';
comment on column public.player_physical_evaluations.abdominal_perimeter is
  'Perímetro abdominal da atleta, em cm, medido na data da sessão de avaliação física.';
