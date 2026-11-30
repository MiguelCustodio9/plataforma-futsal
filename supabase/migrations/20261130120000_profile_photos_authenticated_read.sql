-- Permite que utilizadores autenticados vejam fotografias de perfil de outros membros.
-- Escrita e remoção continuam limitadas à pasta da própria conta.

drop policy if exists "profile_photos_authenticated_select" on storage.objects;
create policy "profile_photos_authenticated_select"
on storage.objects for select to authenticated
using (bucket_id = 'profile-photos');
