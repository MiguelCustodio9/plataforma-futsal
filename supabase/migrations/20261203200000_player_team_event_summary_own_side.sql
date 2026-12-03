-- A Jogadora consulta apenas indicadores coletivos da própria equipa.
create or replace function public.get_player_match_team_event_summary(p_match_id uuid)
returns table (team_side text, event_type text, period smallint, event_count bigint)
language sql
security definer
set search_path = ''
as $$
  select e.team_side, e.event_type, e.period, count(*)::bigint
  from public.match_events e
  where e.match_id = p_match_id
    and e.team_side = 'own'
    and public.current_user_has_role('jogadora'::public.app_role)
  group by e.team_side, e.event_type, e.period
$$;

revoke all on function public.get_player_match_team_event_summary(uuid) from public;
revoke all on function public.get_player_match_team_event_summary(uuid) from anon;
grant execute on function public.get_player_match_team_event_summary(uuid) to authenticated;
