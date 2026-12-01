-- Expansão do centro de jogo: ações da guarda-redes, assistências e estado persistente do cronómetro.
alter table public.match_events
  drop constraint if exists match_events_event_type_check;

alter table public.match_events
  drop constraint if exists match_events_opponent_only_goals;
alter table public.match_events
  add constraint match_events_opponent_only_goals check (
    team_side = 'own'
    or (event_type in ('goal','own_goal') and player_id is null)
    or (event_type = 'keeper_goal_conceded' and player_id is not null)
  );

alter table public.match_events
  add constraint match_events_event_type_check
  check (event_type in (
    'pass_success','pass_failed',
    'dribble_success','dribble_failed',
    'turnover','recovery',
    'foul_committed','foul_suffered',
    'interception','tackle','clearance',
    'shot_on_target','shot_off_target','shot_post',
    'big_chance_missed',
    'goal','own_goal','assist','big_chance_converted',
    'error_causing_goal',
    'corner','throw_in',
    'yellow_card','red_card',
    'keeper_save_incomplete','keeper_save_complete',
    'keeper_difficult_save','keeper_big_chance_saved',
    'keeper_goal_conceded',
    'keeper_exit_success','keeper_exit_failed',
    'keeper_distribution_success','keeper_distribution_failed',
    'keeper_foot_play_success','keeper_foot_play_failed'
  ));

create table if not exists public.match_clock_state (
  match_id uuid primary key references public.competition_matches(id) on delete cascade,
  period smallint not null default 1 check (period between 1 and 5),
  elapsed_seconds integer not null default 0 check (elapsed_seconds >= 0),
  half_duration_seconds integer not null default 1200 check (half_duration_seconds between 60 and 3600),
  is_running boolean not null default false,
  started_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint match_clock_running_started_check check (
    (is_running = false and started_at is null)
    or (is_running = true and started_at is not null)
  )
);

alter table public.match_clock_state enable row level security;

drop policy if exists match_clock_state_read on public.match_clock_state;
create policy match_clock_state_read on public.match_clock_state
  for select to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());

drop policy if exists match_clock_state_manage on public.match_clock_state;
create policy match_clock_state_manage on public.match_clock_state
  for all to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());

grant select, insert, update, delete on public.match_clock_state to authenticated;

comment on table public.match_clock_state is 'Estado persistente do cronómetro do jogo, período e duração configurada.';
