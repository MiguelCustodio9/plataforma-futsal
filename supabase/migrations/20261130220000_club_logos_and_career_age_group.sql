-- Atualiza clubes e histórico de carreira: logótipo e escalão.
alter table public.clubs add column if not exists logo_path text;

drop policy if exists club_logos_manager_insert on storage.objects;
create policy club_logos_manager_insert
on storage.objects for insert to authenticated
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(objects.name))[1] = 'clubs'
  and public.current_user_can_manage_players()
);

drop policy if exists club_logos_manager_select on storage.objects;
create policy club_logos_manager_select
on storage.objects for select to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(objects.name))[1] = 'clubs'
  and public.current_user_can_read_players()
);

drop policy if exists club_logos_manager_delete on storage.objects;
create policy club_logos_manager_delete
on storage.objects for delete to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(objects.name))[1] = 'clubs'
  and public.current_user_can_manage_players()
);
