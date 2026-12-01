-- Associação de pavilhões aos clubes da base central.
create table if not exists public.pavilion_clubs (
  pavilion_id uuid not null references public.pavilions(id) on delete cascade,
  club_id uuid not null references public.clubs(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (pavilion_id, club_id)
);

create index if not exists pavilion_clubs_club_idx
  on public.pavilion_clubs (club_id, pavilion_id);

alter table public.pavilion_clubs enable row level security;
revoke all on table public.pavilion_clubs from public, anon;
grant select, insert, delete on table public.pavilion_clubs to authenticated;

drop policy if exists pavilion_clubs_read on public.pavilion_clubs;
create policy pavilion_clubs_read on public.pavilion_clubs
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());

drop policy if exists pavilion_clubs_manage on public.pavilion_clubs;
create policy pavilion_clubs_manage on public.pavilion_clubs
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

comment on table public.pavilion_clubs is
  'Associação muitos-para-muitos entre clubes e pavilhões autorizados para os seus jogos.';
