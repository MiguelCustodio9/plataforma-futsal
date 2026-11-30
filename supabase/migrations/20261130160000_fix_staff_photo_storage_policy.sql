-- Corrige as políticas de fotografias do Staff.
-- O identificador do registo deve ser comparado com a segunda pasta do caminho
-- do objeto (staff/<staff_member_id>/<ficheiro>), não com o nome do elemento Staff.

drop policy if exists "profile_photos_staff_manager_insert" on storage.objects;
create policy "profile_photos_staff_manager_insert"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = 'staff'
  and exists (
    select 1
    from public.staff_members member
    where member.id::text = (storage.foldername(name))[2]
  )
  and public.current_user_can_manage_staff()
);

drop policy if exists "profile_photos_staff_manager_delete" on storage.objects;
create policy "profile_photos_staff_manager_delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = 'staff'
  and exists (
    select 1
    from public.staff_members member
    where member.id::text = (storage.foldername(name))[2]
  )
  and public.current_user_can_manage_staff()
);
