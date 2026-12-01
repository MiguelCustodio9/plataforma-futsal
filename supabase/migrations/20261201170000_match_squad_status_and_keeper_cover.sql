-- Estado individual de cada atleta na convocatória e escolha da substituta de guarda-redes.
alter table public.match_squad
  add column if not exists status text not null default 'called_up';

alter table public.match_squad
  drop constraint if exists match_squad_status_check;

alter table public.match_squad
  add constraint match_squad_status_check
  check (status in ('called_up','not_called','injured'));

create table if not exists public.match_squad_settings (
  match_id uuid primary key references public.competition_matches(id) on delete cascade,
  emergency_goalkeeper_replacement_id uuid null references public.players(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.match_squad_settings enable row level security;

drop policy if exists match_squad_settings_read on public.match_squad_settings;
create policy match_squad_settings_read on public.match_squad_settings
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());

drop policy if exists match_squad_settings_manage on public.match_squad_settings;
create policy match_squad_settings_manage on public.match_squad_settings
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

grant select, insert, update, delete on public.match_squad_settings to authenticated;
