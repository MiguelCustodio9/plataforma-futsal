-- Agrupa as cinco categorias numa única sessão de avaliação física.
alter table public.player_physical_evaluations
  add column if not exists evaluation_id uuid;

update public.player_physical_evaluations
set evaluation_id = gen_random_uuid()
where evaluation_id is null;

alter table public.player_physical_evaluations
  alter column evaluation_id set default gen_random_uuid(),
  alter column evaluation_id set not null;

create index if not exists player_physical_evaluations_session_idx
  on public.player_physical_evaluations (player_id, evaluation_id);
