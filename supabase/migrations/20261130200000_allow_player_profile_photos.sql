-- Permite ao Administrador Principal e ao Treinador Principal
-- gerir fotografias das atletas no bucket privado profile-photos.
-- Caminho: players/<player_id>/<ficheiro>.

drop policy if exists "profile_photos_player_manager_insert" on storage.objects;
create policy "profile_photos_player_manager_insert"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(objects.name))[1] = 'players'
  and exists (
    select 1
    from public.players as player
    where player.id::text = (storage.foldername(objects.name))[2]
  )
  and public.current_user_can_manage_staff()
);

drop policy if exists "profile_photos_player_manager_delete" on storage.objects;
create policy "profile_photos_player_manager_delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(objects.name))[1] = 'players'
  and exists (
    select 1
    from public.players as player
    where player.id::text = (storage.foldername(objects.name))[2]
  )
  and public.current_user_can_manage_staff()
);
