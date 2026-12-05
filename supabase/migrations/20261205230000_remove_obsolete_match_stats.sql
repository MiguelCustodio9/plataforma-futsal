-- Remove estatísticas legadas que já não são registadas nem calculadas.
-- A verificação prévia confirmou que não existem registos nem valores agregados destas ações.
alter table public.match_events
  drop constraint if exists match_events_event_type_check;

alter table public.match_events
  add constraint match_events_event_type_check
  check (event_type = any (array[
    'pass_success','pass_failed',
    'dribble_success','dribble_failed','turnover','recovery',
    'anticipation','interception','tackle','clearance',
    'foul_committed','foul_suffered',
    'shot_on_target','shot_off_target','shot_post','shot_blocked',
    'big_chance_missed','big_chance_converted',
    'goal','own_goal','assist','error_causing_goal',
    'team_kick_in','team_corner','team_free_kick','opponent_shot',
    'yellow_card','red_card',
    'keeper_save_incomplete','keeper_save_complete','keeper_difficult_save',
    'keeper_big_chance_saved','keeper_goal_conceded',
    'keeper_exit_success','keeper_exit_failed',
    'keeper_distribution_success','keeper_distribution_failed',
    'keeper_foot_play_success','keeper_foot_play_failed',
    'penalty_shootout_started','penalty_goal','penalty_saved','penalty_post','penalty_wide'
  ]));
