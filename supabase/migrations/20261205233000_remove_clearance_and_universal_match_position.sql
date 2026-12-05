-- Retira definitivamente os alívios e a posição Universal do registo de jogo.
delete from public.match_events where event_type = 'clearance';
update public.match_player_ratings
set stats = coalesce(stats, '{}'::jsonb) - 'clearance' - 'clearances' - 'position_appearances_universal',
    position_minutes = coalesce(position_minutes, '{}'::jsonb) - 'Universal' - 'universal'
where coalesce(stats, '{}'::jsonb) ?| array['clearance','clearances','position_appearances_universal']
   or coalesce(position_minutes, '{}'::jsonb) ?| array['Universal','universal'];
alter table public.match_events drop constraint if exists match_events_event_type_check;
alter table public.match_events add constraint match_events_event_type_check check (event_type = any (array[
'pass_success','pass_failed','dribble_success','dribble_failed','turnover','recovery','anticipation','interception','tackle','foul_committed','foul_suffered',
'shot_on_target','shot_off_target','shot_post','shot_blocked','big_chance_missed','big_chance_converted','goal','own_goal','assist','error_causing_goal',
'team_kick_in','team_corner','team_free_kick','opponent_shot','yellow_card','red_card','keeper_save_incomplete','keeper_save_complete','keeper_difficult_save',
'keeper_big_chance_saved','keeper_goal_conceded','keeper_exit_success','keeper_exit_failed','keeper_distribution_success','keeper_distribution_failed',
'keeper_foot_play_success','keeper_foot_play_failed','penalty_shootout_started','penalty_goal','penalty_saved','penalty_post','penalty_wide'
]));
delete from public.match_lineups where position = 'Universal';
alter table public.match_lineups drop constraint if exists match_lineups_position_check;
alter table public.match_lineups add constraint match_lineups_position_check check ("position" = any (array['GR','Fixo','Ala','Pivot']::text[]));
delete from public.match_player_position_periods where position = 'Universal';
alter table public.match_player_position_periods drop constraint if exists match_player_position_periods_position_check;
alter table public.match_player_position_periods add constraint match_player_position_periods_position_check check ("position" = any (array['GR','Fixo','Ala','Pivot']::text[]));
