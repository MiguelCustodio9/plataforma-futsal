-- As fotografias de perfil não devem ser acessíveis indiscriminadamente a todas as contas autenticadas.
-- Equipa técnica ativa mantém acesso às fotografias necessárias à gestão do plantel e Staff.
drop policy if exists profile_photos_authenticated_select on storage.objects;

create policy profile_photos_team_staff_select
on storage.objects for select to authenticated
using (
  bucket_id = 'profile-photos'
  and (
    public.current_user_can_read_players()
    or public.current_user_can_manage_staff()
  )
);

-- A Jogadora pode consultar a fotografia da sua própria ficha, sem aceder às restantes.
create policy profile_photos_player_own_select
on storage.objects for select to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(objects.name))[1] = 'players'
  and exists (
    select 1
    from public.players as player
    where player.id::text = (storage.foldername(objects.name))[2]
      and player.profile_id = (select auth.uid())
  )
);
