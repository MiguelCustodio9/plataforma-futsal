-- O portal da Jogadora só pode consultar dados coletivos de jogos do Núcleo.
-- Mantém a leitura de dados individuais limitada às políticas próprias já existentes.

drop policy if exists match_clock_state_read_player_portal on public.match_clock_state;
create policy match_clock_state_read_player_portal
on public.match_clock_state for select to authenticated
using (
  public.current_user_has_role('jogadora'::public.app_role)
  and exists (
    select 1 from public.competition_matches match_record
    where match_record.id = match_clock_state.match_id
      and (match_record.home_is_own_team is true or match_record.away_is_own_team is true)
  )
);

drop policy if exists match_team_ratings_read_player_portal on public.match_team_ratings;
create policy match_team_ratings_read_player_portal
on public.match_team_ratings for select to authenticated
using (
  public.current_user_has_role('jogadora'::public.app_role)
  and exists (
    select 1 from public.competition_matches match_record
    where match_record.id = match_team_ratings.match_id
      and (match_record.home_is_own_team is true or match_record.away_is_own_team is true)
  )
);

drop policy if exists match_possession_segments_read_player_portal on public.match_possession_segments;
create policy match_possession_segments_read_player_portal
on public.match_possession_segments for select to authenticated
using (
  team_side = 'own'
  and public.current_user_has_role('jogadora'::public.app_role)
  and exists (
    select 1 from public.competition_matches match_record
    where match_record.id = match_possession_segments.match_id
      and (match_record.home_is_own_team is true or match_record.away_is_own_team is true)
  )
);

drop policy if exists match_heatmap_points_read_player_portal on public.match_heatmap_points;
create policy match_heatmap_points_read_player_portal
on public.match_heatmap_points for select to authenticated
using (
  team_side = 'own'
  and public.current_user_has_role('jogadora'::public.app_role)
  and exists (
    select 1 from public.competition_matches match_record
    where match_record.id = match_heatmap_points.match_id
      and (match_record.home_is_own_team is true or match_record.away_is_own_team is true)
  )
);
