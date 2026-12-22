-- Impede que uma Jogadora consulte o resumo coletivo de jogos de outras equipas.
-- A função só devolve eventos da nossa equipa quando o jogo está associado ao Núcleo.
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
    and exists (
      select 1
      from public.competition_matches match_record
      where match_record.id = e.match_id
        and (match_record.home_is_own_team is true or match_record.away_is_own_team is true)
    )
  group by e.team_side, e.event_type, e.period;
$$;

revoke all on function public.get_player_match_team_event_summary(uuid) from public, anon;
grant execute on function public.get_player_match_team_event_summary(uuid) to authenticated;
