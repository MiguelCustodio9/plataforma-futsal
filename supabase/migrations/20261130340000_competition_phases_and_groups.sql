-- Estrutura desportiva das competições: fases e séries/grupos.

create table if not exists public.competition_phases (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  phase_type text not null check (phase_type in ('league', 'groups', 'knockout')),
  order_index integer not null default 1 check (order_index > 0),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint competition_phase_order_unique unique (competition_id, order_index),
  constraint competition_phase_name_unique unique (competition_id, name)
);

create table if not exists public.competition_groups (
  id uuid primary key default gen_random_uuid(),
  phase_id uuid not null references public.competition_phases(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  order_index integer not null default 1 check (order_index > 0),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  constraint competition_group_order_unique unique (phase_id, order_index),
  constraint competition_group_name_unique unique (phase_id, name)
);

create index if not exists competition_phases_competition_idx
  on public.competition_phases (competition_id, order_index);
create index if not exists competition_groups_phase_idx
  on public.competition_groups (phase_id, order_index);

alter table public.competition_phases enable row level security;
alter table public.competition_groups enable row level security;

drop policy if exists competition_phases_read on public.competition_phases;
create policy competition_phases_read on public.competition_phases
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());

drop policy if exists competition_phases_manage on public.competition_phases;
create policy competition_phases_manage on public.competition_phases
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

drop policy if exists competition_groups_read on public.competition_groups;
create policy competition_groups_read on public.competition_groups
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());

drop policy if exists competition_groups_manage on public.competition_groups;
create policy competition_groups_manage on public.competition_groups
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

grant select, insert, update, delete on public.competition_phases to authenticated;
grant select, insert, update, delete on public.competition_groups to authenticated;

comment on table public.competition_phases is
  'Fases ordenadas de uma competição: fase regular, grupos/séries ou eliminatórias.';
comment on table public.competition_groups is
  'Séries ou grupos pertencentes a uma fase de grupos de uma competição.';
