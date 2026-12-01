-- Corrige as políticas de fotografias do Staff.
-- O caminho do objeto é staff/<staff_member_id>/<ficheiro>.
-- A coluna name deve ser qualificada como objects.name para evitar que
-- o subselect a resolva como member.name (nome da pessoa).

drop policy if exists "profile_photos_staff_manager_insert" on storage.objects;
create policy "profile_photos_staff_manager_insert"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(objects.name))[1] = 'staff'
  and exists (
    select 1
    from public.staff_members as member
    where member.id::text = (storage.foldername(objects.name))[2]
  )
  and public.current_user_can_manage_staff()
);

drop policy if exists "profile_photos_staff_manager_delete" on storage.objects;
create policy "profile_photos_staff_manager_delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(objects.name))[1] = 'staff'
  and exists (
    select 1
    from public.staff_members as member
    where member.id::text = (storage.foldername(objects.name))[2]
  )
  and public.current_user_can_manage_staff()
);
