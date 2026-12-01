-- Histórico de avaliações táticas por atleta e sessão.
create table if not exists public.player_tactical_evaluations (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  evaluation_id uuid not null default gen_random_uuid(),
  item_name text not null check (item_name in (
    'Inteligência tática',
    'Posicionamento defensivo',
    'Posicionamento ofensivo',
    'Modelo de jogo',
    'Entradas de fixo e ala',
    'Tabelas',
    'Paralelas',
    'Jogo de pivot',
    'Bolas paradas ofensivas',
    'Bolas paradas defensivas'
  )),
  score smallint not null check (score between 1 and 5),
  evaluated_at date not null default current_date,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint player_tactical_evaluations_session_item_unique unique (player_id,evaluation_id,item_name)
);
create index if not exists player_tactical_evaluations_player_date_idx on public.player_tactical_evaluations (player_id,evaluated_at desc,created_at desc);
create index if not exists player_tactical_evaluations_session_idx on public.player_tactical_evaluations (player_id,evaluation_id);
alter table public.player_tactical_evaluations enable row level security;
revoke all on table public.player_tactical_evaluations from public,anon,authenticated;
grant select,insert on table public.player_tactical_evaluations to authenticated;
drop policy if exists "tactical_evaluations_read_staff_and_self" on public.player_tactical_evaluations;
create policy "tactical_evaluations_read_staff_and_self" on public.player_tactical_evaluations for select to authenticated
using (public.current_user_can_read_players() or exists (select 1 from public.players p where p.id=player_id and p.profile_id=(select auth.uid())));
drop policy if exists "tactical_evaluations_insert_staff" on public.player_tactical_evaluations;
create policy "tactical_evaluations_insert_staff" on public.player_tactical_evaluations for insert to authenticated
with check (public.current_user_can_manage_players() and created_by=(select auth.uid()));
comment on table public.player_tactical_evaluations is 'Histórico ilimitado de avaliações táticas por atleta, com dez parâmetros classificados de 1 a 5 em cada sessão datada.';

-- Campos adicionais do percurso: modalidade e equipa por ordem alfabética.
alter table public.player_career_history add column if not exists team_hierarchy text;
alter table public.player_career_history add column if not exists sport text;
alter table public.player_career_history add column if not exists other_sport text;
alter table public.player_career_history drop constraint if exists player_career_history_team_hierarchy_check;
alter table public.player_career_history add constraint player_career_history_team_hierarchy_check check (team_hierarchy is null or (char_length(team_hierarchy) = 1 and team_hierarchy >= 'A' and team_hierarchy <= 'Z'));
