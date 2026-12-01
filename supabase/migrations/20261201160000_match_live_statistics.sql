-- Registo de eventos e estatísticas ao vivo dos jogos.
-- Não cria histórico de auditoria: os eventos podem ser corrigidos ou eliminados pela equipa técnica.

create table if not exists public.match_events (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.competition_matches(id) on delete cascade,
  team_side text not null default 'own' check (team_side in ('own','opponent')),
  player_id uuid references public.players(id) on delete set null,
  event_type text not null check (event_type in (
    'pass_success','pass_failed',
    'dribble_success','dribble_failed',
    'turnover','recovery',
    'foul_committed','foul_suffered',
    'interception','tackle','clearance',
    'shot_on_target','shot_off_target','shot_post',
    'big_chance_missed',
    'goal','own_goal',
    'error_causing_goal',
    'corner','throw_in',
    'yellow_card','red_card'
  )),
  period smallint not null check (period in (1,2,3,4,5)),
  minute integer not null check (minute >= 0),
  second smallint not null default 0 check (second between 0 and 59),
  details jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  constraint match_events_opponent_only_goals check (
    team_side = 'own' or (event_type in ('goal','own_goal') and player_id is null)
  )
);

create index if not exists match_events_match_period_minute_idx
  on public.match_events (match_id, period, minute, second);
create index if not exists match_events_match_player_idx
  on public.match_events (match_id, player_id);
create index if not exists match_events_match_type_idx
  on public.match_events (match_id, event_type);

create table if not exists public.match_lineups (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.competition_matches(id) on delete cascade,
  period smallint not null check (period in (1,2)),
  player_id uuid not null references public.players(id) on delete cascade,
  position text not null check (position in ('GR','Fixo','Ala','Pivot','Universal')),
  is_starting boolean not null default true,
  created_at timestamptz not null default now(),
  unique (match_id, period, player_id)
);

create table if not exists public.match_substitutions (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.competition_matches(id) on delete cascade,
  period smallint not null check (period in (1,2,3,4,5)),
  minute integer not null check (minute >= 0),
  second smallint not null default 0 check (second between 0 and 59),
  player_out_id uuid not null references public.players(id) on delete cascade,
  player_in_id uuid not null references public.players(id) on delete cascade,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  check (player_out_id <> player_in_id)
);

create index if not exists match_substitutions_match_time_idx
  on public.match_substitutions (match_id, period, minute, second);

create table if not exists public.match_player_position_periods (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.competition_matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  period smallint not null check (period in (1,2,3,4,5)),
  position text not null check (position in ('GR','Fixo','Ala','Pivot','Universal')),
  start_minute integer not null default 0 check (start_minute >= 0),
  end_minute integer check (end_minute is null or end_minute >= start_minute),
  created_at timestamptz not null default now()
);

create index if not exists match_player_position_periods_match_player_idx
  on public.match_player_position_periods (match_id, player_id, period, start_minute);

create table if not exists public.match_possession_segments (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.competition_matches(id) on delete cascade,
  team_side text not null check (team_side in ('own','opponent')),
  period smallint not null check (period in (1,2,3,4,5)),
  start_minute integer not null check (start_minute >= 0),
  start_second smallint not null default 0 check (start_second between 0 and 59),
  end_minute integer,
  end_second smallint,
  check (
    (end_minute is null and end_second is null)
    or (end_minute is not null and end_minute >= start_minute
        and end_second between 0 and 59
        and (end_minute > start_minute or end_second >= start_second))
  )
);

create index if not exists match_possession_segments_match_period_idx
  on public.match_possession_segments (match_id, period, start_minute, start_second);

create table if not exists public.match_heatmap_points (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.competition_matches(id) on delete cascade,
  team_side text not null check (team_side in ('own','opponent')),
  period smallint not null check (period in (1,2,3,4,5)),
  x numeric(5,2) not null check (x between 0 and 100),
  y numeric(5,2) not null check (y between 0 and 100),
  created_at timestamptz not null default now()
);

create index if not exists match_heatmap_points_match_period_idx
  on public.match_heatmap_points (match_id, period, team_side);

-- Convocatória, números e liderança do jogo (independente do cinco inicial).
create table if not exists public.match_squad (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.competition_matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  shirt_number smallint check (shirt_number between 1 and 99),
  leadership_role text check (leadership_role in ('captain','vice_captain')),
  created_at timestamptz not null default now(),
  unique (match_id, player_id)
);
create unique index if not exists match_squad_one_captain_role_idx
  on public.match_squad (match_id, leadership_role)
  where leadership_role is not null;
create index if not exists match_squad_match_idx on public.match_squad (match_id);

alter table public.match_events enable row level security;
alter table public.match_squad enable row level security;

drop policy if exists match_squad_read on public.match_squad;
create policy match_squad_read on public.match_squad
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists match_squad_manage on public.match_squad;
create policy match_squad_manage on public.match_squad
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

grant select, insert, update, delete on public.match_squad to authenticated;

alter table public.match_lineups enable row level security;
alter table public.match_substitutions enable row level security;
alter table public.match_player_position_periods enable row level security;
alter table public.match_possession_segments enable row level security;
alter table public.match_heatmap_points enable row level security;

drop policy if exists match_events_read on public.match_events;
create policy match_events_read on public.match_events
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists match_events_manage on public.match_events;
create policy match_events_manage on public.match_events
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

drop policy if exists match_lineups_read on public.match_lineups;
create policy match_lineups_read on public.match_lineups
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists match_lineups_manage on public.match_lineups;
create policy match_lineups_manage on public.match_lineups
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

drop policy if exists match_substitutions_read on public.match_substitutions;
create policy match_substitutions_read on public.match_substitutions
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists match_substitutions_manage on public.match_substitutions;
create policy match_substitutions_manage on public.match_substitutions
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

drop policy if exists match_player_position_periods_read on public.match_player_position_periods;
create policy match_player_position_periods_read on public.match_player_position_periods
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists match_player_position_periods_manage on public.match_player_position_periods;
create policy match_player_position_periods_manage on public.match_player_position_periods
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

drop policy if exists match_possession_segments_read on public.match_possession_segments;
create policy match_possession_segments_read on public.match_possession_segments
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists match_possession_segments_manage on public.match_possession_segments;
create policy match_possession_segments_manage on public.match_possession_segments
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

drop policy if exists match_heatmap_points_read on public.match_heatmap_points;
create policy match_heatmap_points_read on public.match_heatmap_points
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists match_heatmap_points_manage on public.match_heatmap_points;
create policy match_heatmap_points_manage on public.match_heatmap_points
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

grant select, insert, update, delete on public.match_events to authenticated;
grant select, insert, update, delete on public.match_lineups to authenticated;
grant select, insert, update, delete on public.match_substitutions to authenticated;
grant select, insert, update, delete on public.match_player_position_periods to authenticated;
grant select, insert, update, delete on public.match_possession_segments to authenticated;
grant select, insert, update, delete on public.match_heatmap_points to authenticated;

comment on table public.match_events is 'Eventos individuais e coletivos registados manualmente durante os jogos.';
comment on table public.match_squad is 'Convocatória do jogo, número de camisola e capitã/vice-capitã.';
comment on table public.match_lineups is 'Cinco inicial e alinhamento por jogadora e parte do jogo.';
comment on table public.match_substitutions is 'Substituições registadas com parte e minuto.';
comment on table public.match_player_position_periods is 'Posições ocupadas por cada jogadora ao longo do jogo.';
comment on table public.match_possession_segments is 'Intervalos de posse de bola para cálculo de posse coletiva.';
comment on table public.match_heatmap_points is 'Pontos do mapa de calor coletivo por equipa e parte, sem identificação individual.';
