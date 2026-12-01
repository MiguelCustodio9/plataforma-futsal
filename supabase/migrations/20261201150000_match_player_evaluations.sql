-- Avaliação individual das atletas após a conclusão formal do jogo.
-- Permite guardar cada critério separadamente e atualizar avaliações sem histórico de auditoria.
create table if not exists public.match_player_evaluations (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.competition_matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  criterion text not null check (criterion in (
    'Posicionamento',
    'Inteligência tática',
    'Comunicação',
    'Atitude e compromisso',
    'Cumprimento das indicações',
    'Contributo coletivo'
  )),
  score smallint not null check (score between 0 and 10),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint match_player_evaluations_unique unique (match_id, player_id, criterion)
);

create index if not exists match_player_evaluations_match_player_idx
  on public.match_player_evaluations (match_id, player_id);

alter table public.match_player_evaluations enable row level security;
revoke all on public.match_player_evaluations from public, anon, authenticated;
grant select, insert, update on public.match_player_evaluations to authenticated;

drop policy if exists match_player_evaluations_read on public.match_player_evaluations;
create policy match_player_evaluations_read
on public.match_player_evaluations for select to authenticated
using (
  public.current_user_can_read_players()
  or public.current_user_can_manage_players()
  or exists (
    select 1 from public.players p
    where p.id = player_id and p.profile_id = (select auth.uid())
  )
);

drop policy if exists match_player_evaluations_manage_completed on public.match_player_evaluations;
create policy match_player_evaluations_manage_completed
on public.match_player_evaluations for all to authenticated
using (
  public.current_user_can_manage_players()
  and exists (
    select 1 from public.competition_matches m
    where m.id = match_id and m.status = 'completed'
  )
)
with check (
  public.current_user_can_manage_players()
  and exists (
    select 1 from public.competition_matches m
    where m.id = match_id and m.status = 'completed'
  )
);

comment on table public.match_player_evaluations is
  'Avaliação manual individual por atleta e jogo concluído; cada critério é guardado separadamente, sem histórico de auditoria.';
