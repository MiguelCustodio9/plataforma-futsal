-- A Jogadora só consulta mapas e posse da própria equipa, nunca dados coletivos do adversário.
drop policy if exists match_heatmap_points_read_player_portal on public.match_heatmap_points;
create policy match_heatmap_points_read_player_portal
  on public.match_heatmap_points
  for select to authenticated
  using (
    team_side = 'own'
    and public.current_user_has_role('jogadora'::public.app_role)
  );

drop policy if exists match_possession_segments_read_player_portal on public.match_possession_segments;
create policy match_possession_segments_read_player_portal
  on public.match_possession_segments
  for select to authenticated
  using (
    team_side = 'own'
    and public.current_user_has_role('jogadora'::public.app_role)
  );
