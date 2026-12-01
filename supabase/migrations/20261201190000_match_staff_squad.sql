-- Registo dos elementos do Staff que acompanham a equipa em cada jogo.
create table if not exists public.match_staff_squad (
  match_id uuid not null references public.competition_matches(id) on delete cascade,
  staff_member_id uuid not null references public.staff_members(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (match_id, staff_member_id)
);
create index if not exists match_staff_squad_staff_member_idx on public.match_staff_squad (staff_member_id);
alter table public.match_staff_squad enable row level security;
drop policy if exists match_staff_squad_read on public.match_staff_squad;
create policy match_staff_squad_read on public.match_staff_squad for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists match_staff_squad_manage on public.match_staff_squad;
create policy match_staff_squad_manage on public.match_staff_squad for all to authenticated
  using (public.current_user_can_manage_players()) with check (public.current_user_can_manage_players());
grant select, insert, update, delete on public.match_staff_squad to authenticated;
comment on table public.match_staff_squad is 'Elementos do Staff convocados para acompanhar a equipa em cada jogo.';
