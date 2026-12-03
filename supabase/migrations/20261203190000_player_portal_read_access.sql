-- Portal da Jogadora: dados próprios integrais e dados coletivos, sem individuais das colegas.

drop policy if exists clubs_read_player_portal on public.clubs;
create policy clubs_read_player_portal on public.clubs for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists competitions_read_player_portal on public.competitions;
create policy competitions_read_player_portal on public.competitions for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists competition_participants_read_player_portal on public.competition_participants;
create policy competition_participants_read_player_portal on public.competition_participants for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists competition_matches_read_player_portal on public.competition_matches;
create policy competition_matches_read_player_portal on public.competition_matches for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists calendar_events_read_player_portal on public.calendar_events;
create policy calendar_events_read_player_portal on public.calendar_events for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists pavilions_read_player_portal on public.pavilions;
create policy pavilions_read_player_portal on public.pavilions for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));

-- Todas as sessões e planos da equipa; assiduidade continua limitada à própria atleta.
drop policy if exists training_sessions_read_player_own on public.training_sessions;
create policy training_sessions_read_player_own on public.training_sessions for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists training_plans_read_player_own on storage.objects;
create policy training_plans_read_player_own on storage.objects for select to authenticated
using (bucket_id = 'training-plans' and public.current_user_has_role('jogadora'::public.app_role));

-- Convocatórias e alinhamentos apenas da própria atleta.
drop policy if exists match_squad_read_player_own on public.match_squad;
create policy match_squad_read_player_own on public.match_squad for select to authenticated using (
  exists (select 1 from public.players p where p.id = match_squad.player_id and p.profile_id = (select auth.uid()))
);

drop policy if exists match_lineups_read_player_own on public.match_lineups;
create policy match_lineups_read_player_own on public.match_lineups for select to authenticated using (
  exists (select 1 from public.players p where p.id = match_lineups.player_id and p.profile_id = (select auth.uid()))
);

-- Eventos coletivos sem atleta associada e eventos individuais da própria atleta.
drop policy if exists match_events_read_player_portal on public.match_events;
create policy match_events_read_player_portal on public.match_events for select to authenticated using (
  player_id is null
  or exists (select 1 from public.players p where p.id = match_events.player_id and p.profile_id = (select auth.uid()))
);

-- Dados agregados/coletivos do jogo.
drop policy if exists match_team_ratings_read_player_portal on public.match_team_ratings;
create policy match_team_ratings_read_player_portal on public.match_team_ratings for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists match_clock_state_read_player_portal on public.match_clock_state;
create policy match_clock_state_read_player_portal on public.match_clock_state for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists match_possession_segments_read_player_portal on public.match_possession_segments;
create policy match_possession_segments_read_player_portal on public.match_possession_segments for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists match_heatmap_points_read_player_portal on public.match_heatmap_points;
create policy match_heatmap_points_read_player_portal on public.match_heatmap_points for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));

-- Resumo coletivo agregado: não devolve IDs, nomes, detalhes nem ações individuais.
create or replace function public.get_player_match_team_event_summary(p_match_id uuid)
returns table (team_side text, event_type text, period smallint, event_count bigint)
language sql
security definer
set search_path = ''
as $$
  select e.team_side, e.event_type, e.period, count(*)::bigint
  from public.match_events e
  where e.match_id = p_match_id
    and public.current_user_has_role('jogadora'::public.app_role)
  group by e.team_side, e.event_type, e.period
$$;

revoke all on function public.get_player_match_team_event_summary(uuid) from public;
revoke all on function public.get_player_match_team_event_summary(uuid) from anon;
grant execute on function public.get_player_match_team_event_summary(uuid) to authenticated;

drop policy if exists team_season_leadership_read_player_portal on public.team_season_leadership;
create policy team_season_leadership_read_player_portal on public.team_season_leadership for select to authenticated using (public.current_user_has_role('jogadora'::public.app_role));
