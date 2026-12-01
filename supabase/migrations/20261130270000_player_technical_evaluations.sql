-- Histórico de avaliações técnicas por atleta, sessão e fundamento/ação.
create table if not exists public.player_technical_evaluations (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  evaluation_id uuid not null default gen_random_uuid(),
  group_name text not null check (group_name in (
    'Fundamentos ofensivos',
    'Fundamentos defensivos',
    'Ações ofensivas',
    'Ações defensivas'
  )),
  subcategory text not null,
  item_name text not null,
  score smallint not null check (score between 1 and 5),
  evaluated_at date not null default current_date,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint player_technical_evaluations_session_item_unique
    unique (player_id, evaluation_id, group_name, subcategory, item_name)
);

create index if not exists player_technical_evaluations_player_date_idx
  on public.player_technical_evaluations (player_id, evaluated_at desc, created_at desc);
create index if not exists player_technical_evaluations_session_idx
  on public.player_technical_evaluations (player_id, evaluation_id);

alter table public.player_technical_evaluations enable row level security;
revoke all on table public.player_technical_evaluations from public, anon, authenticated;
grant select, insert on table public.player_technical_evaluations to authenticated;

drop policy if exists "technical_evaluations_read_staff_and_self" on public.player_technical_evaluations;
create policy "technical_evaluations_read_staff_and_self"
on public.player_technical_evaluations for select to authenticated
using (
  public.current_user_can_read_players()
  or exists (
    select 1 from public.players p
    where p.id = player_id and p.profile_id = (select auth.uid())
  )
);

drop policy if exists "technical_evaluations_insert_trainer_only" on public.player_technical_evaluations;
create policy "technical_evaluations_insert_trainer_only"
on public.player_technical_evaluations for insert to authenticated
with check (
  public.current_user_can_manage_players()
  and created_by = (select auth.uid())
);

comment on table public.player_technical_evaluations is
  'Histórico ilimitado de avaliações técnicas por atleta, com 32 fundamentos e ações classificados de 1 a 5 em cada sessão datada.';
