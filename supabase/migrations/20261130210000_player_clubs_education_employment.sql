-- Clubes centrais, percurso profissional/escolar e atividades da atleta.
create table if not exists public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  short_name text,
  country text,
  city text,
  website text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  constraint clubs_name_not_blank check (length(trim(name)) between 2 and 160)
);
create unique index if not exists clubs_name_country_unique
  on public.clubs (lower(name), lower(coalesce(country,'')));

alter table public.player_career_history
  add column if not exists club_id uuid references public.clubs(id) on delete set null;

alter table public.players
  add column if not exists previous_club_id uuid references public.clubs(id) on delete set null;
grant update (previous_club_id) on public.players to authenticated;

insert into public.clubs(name)
select distinct trim(source.club_name)
from (
  select previous_club as club_name from public.players
  union all
  select club_name from public.player_career_history
) source
where source.club_name is not null and length(trim(source.club_name)) >= 2
on conflict do nothing;

update public.player_career_history career
set club_id = club.id
from public.clubs club
where career.club_id is null and lower(trim(career.club_name)) = lower(club.name);

update public.players player
set previous_club_id = club.id
from public.clubs club
where player.previous_club_id is null
  and player.previous_club is not null
  and lower(trim(player.previous_club)) = lower(club.name);

alter table public.clubs enable row level security;
revoke all on public.clubs from public, anon;
grant select, insert, update on public.clubs to authenticated;
drop policy if exists clubs_read on public.clubs;
create policy clubs_read on public.clubs for select to authenticated
using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists clubs_manage on public.clubs;
create policy clubs_manage on public.clubs for all to authenticated
using (public.current_user_can_manage_players())
with check (public.current_user_can_manage_players());

create table if not exists public.player_sports_activities (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now(),
  unique(player_id, name)
);
create table if not exists public.player_education (
  player_id uuid primary key references public.players(id) on delete cascade,
  is_student boolean not null default false,
  institution text,
  year_course text,
  favorite_subject text,
  period_type text check (period_type is null or period_type in ('periodo','modulo','semestre')),
  period_count integer check (period_count is null or period_count between 1 and 20),
  updated_at timestamptz not null default now()
);
create table if not exists public.player_academic_grades (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  period_number integer not null check (period_number between 1 and 20),
  subject text not null check (length(trim(subject)) between 1 and 120),
  grade text not null check (length(trim(grade)) between 1 and 40),
  created_at timestamptz not null default now()
);
create table if not exists public.player_employment (
  player_id uuid primary key references public.players(id) on delete cascade,
  situation text not null check (situation in ('a_trabalhar','desempregada','nao_trabalha')),
  job_title text,
  workplace text,
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['player_sports_activities','player_education','player_academic_grades','player_employment'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.current_user_can_read_players() or exists (select 1 from public.players p where p.id = player_id and p.profile_id = (select auth.uid())))', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_manage', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.current_user_can_manage_players()) with check (public.current_user_can_manage_players())', t || '_manage', t);
  end loop;
end
$$;

grant select, insert, update, delete on public.player_career_history to authenticated;
