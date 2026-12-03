drop policy if exists video_library_read_team on public.video_library;
create policy video_library_read_team
  on public.video_library for select
  to authenticated
  using (
    public.current_user_can_read_players()
    or public.current_user_can_manage_players()
    or public.current_user_has_role('jogadora'::public.app_role)
  );

drop policy if exists match_videos_read_team on storage.objects;
create policy match_videos_read_team
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'match-videos'
    and (
      public.current_user_can_read_players()
      or public.current_user_can_manage_players()
      or public.current_user_has_role('jogadora'::public.app_role)
    )
  );