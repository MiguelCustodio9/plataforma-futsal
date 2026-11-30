-- Avaliações físicas qualitativas das atletas, numa escala de 1 a 5.
create table if not exists public.player_physical_evaluations (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  category text not null check (category in (
    'Velocidade e aceleração',
    'Agilidade e mudanças de direção',
    'Força e potência',
    'Resistência física',
    'Mobilidade e equilíbrio'
  )),
  score smallint not null check (score between 1 and 5),
  evaluated_at date not null default current_date,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists player_physical_evaluations_player_date_idx
  on public.player_physical_evaluations (player_id, evaluated_at desc, created_at desc);

alter table public.player_physical_evaluations enable row level security;
revoke all on table public.player_physical_evaluations from public, anon, authenticated;
grant select, insert on table public.player_physical_evaluations to authenticated;

drop policy if exists "physical_evaluations_read_staff_and_self" on public.player_physical_evaluations;
create policy "physical_evaluations_read_staff_and_self"
on public.player_physical_evaluations for select to authenticated
using (
  public.current_user_can_read_players()
  or exists (
    select 1 from public.players p
    where p.id = player_id and p.profile_id = (select auth.uid())
  )
);

drop policy if exists "physical_evaluations_insert_trainer_only" on public.player_physical_evaluations;
create policy "physical_evaluations_insert_trainer_only"
on public.player_physical_evaluations for insert to authenticated
with check (
  public.current_user_can_manage_players()
  and created_by = (select auth.uid())
);

comment on table public.player_physical_evaluations is
  'Histórico ilimitado de avaliações físicas qualitativas das atletas, com classificação de 1 a 5 por categoria e data.';
