-- Permite que cada Jogadora consulte apenas os seus registos pessoais,
-- mantendo a gestão reservada ao Treinador Principal e ao Staff autorizado.

drop policy if exists clubs_read_player_portal on public.clubs;
create policy clubs_read_player_portal on public.clubs
  for select to authenticated
  using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists competitions_read_player_portal on public.competitions;
create policy competitions_read_player_portal on public.competitions
  for select to authenticated
  using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists competition_participants_read_player_portal on public.competition_participants;
create policy competition_participants_read_player_portal on public.competition_participants
  for select to authenticated
  using (public.current_user_has_role('jogadora'::public.app_role));

drop policy if exists competition_matches_read_player_portal on public.competition_matches;
create policy competition_matches_read_player_portal on public.competition_matches
  for select to authenticated
  using (
    exists (
      select 1
      from public.players p
      where p.profile_id = (select auth.uid())
        and (
          exists (
            select 1 from public.match_squad ms
            where ms.match_id = competition_matches.id
              and ms.player_id = p.id
              and ms.status = 'called_up'
          )
          or exists (
            select 1 from public.match_lineups ml
            where ml.match_id = competition_matches.id
              and ml.player_id = p.id
          )
        )
    )
  );

drop policy if exists match_squad_read_player_own on public.match_squad;
create policy match_squad_read_player_own on public.match_squad
  for select to authenticated
  using (
    exists (
      select 1 from public.players p
      where p.id = match_squad.player_id
        and p.profile_id = (select auth.uid())
      )
    )
  );

drop policy if exists match_lineups_read_player_own on public.match_lineups;
create policy match_lineups_read_player_own on public.match_lineups
  for select to authenticated
  using (
    exists (
      select 1 from public.players p
      where p.id = match_lineups.player_id
        and p.profile_id = (select auth.uid())
    )
  );

drop policy if exists training_sessions_read_player_own on public.training_sessions;
create policy training_sessions_read_player_own on public.training_sessions
  for select to authenticated
  using (
    public.current_user_has_role('jogadora'::public.app_role)
    or exists (
      select 1
      from public.training_attendance ta
      join public.players p on p.id = ta.player_id
      where ta.session_id = training_sessions.id
        and p.profile_id = (select auth.uid())
    )
  );

drop policy if exists training_plans_read_player_own on storage.objects;
create policy training_plans_read_player_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'training-plans'
    and (
      public.current_user_has_role('jogadora'::public.app_role)
      or exists (
      select 1
      from public.training_attendance ta
      join public.players p on p.id = ta.player_id
      where ta.session_id::text = split_part(storage.objects.name, '/', 1)
        and p.profile_id = (select auth.uid())
    )
  );
