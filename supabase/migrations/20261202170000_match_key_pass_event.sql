-- Permite registar passes chave no centro de jogo ao vivo.
alter table public.match_events
  drop constraint if exists match_events_event_type_check;

alter table public.match_events
  add constraint match_events_event_type_check
  check (event_type in (
    'pass_success','pass_failed','key_pass',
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
