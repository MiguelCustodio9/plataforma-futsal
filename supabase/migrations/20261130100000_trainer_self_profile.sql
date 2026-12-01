-- Perfil próprio do Treinador Principal: edição limitada aos dados pessoais e fotografia.
-- Aplicar manualmente no SQL Editor do Supabase. Não altera recuperação de palavra-passe.

create or replace function public.update_own_trainer_profile(
  p_name text,
  p_full_name text,
  p_birth_date date,
  p_photo_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null
     or not public.current_user_has_role('treinador_principal'::public.app_role) then
    raise exception 'Apenas o Treinador Principal ativo pode editar o próprio perfil.';
  end if;

  if p_name is null or length(trim(p_name)) not between 1 and 80 then
    raise exception 'O nome deve ter entre 1 e 80 caracteres.';
  end if;

  if p_full_name is null or length(trim(p_full_name)) not between 1 and 200 then
    raise exception 'O nome completo deve ter entre 1 e 200 caracteres.';
  end if;

  if p_birth_date is null or p_birth_date > current_date then
    raise exception 'Indica uma data de nascimento válida.';
  end if;

  if p_photo_path is not null
     and (length(p_photo_path) > 500 or split_part(p_photo_path, '/', 1) <> v_user_id::text) then
    raise exception 'O caminho da fotografia não é válido para esta conta.';
  end if;

  update public.profiles
     set display_name = trim(p_name)
   where id = v_user_id
     and role = 'treinador_principal'::public.app_role
     and status = 'ativo'::public.account_status;

  if not found then
    raise exception 'Não foi encontrado um perfil ativo de Treinador Principal.';
  end if;

  update public.staff_members sm
     set name = trim(p_name),
         full_name = trim(p_full_name),
         birth_date = p_birth_date,
         photo_path = p_photo_path
   where sm.profile_id = v_user_id
     and sm.status = 'ativo'::public.staff_member_status
     and exists (
       select 1
       from public.staff_member_roles smr
       where smr.staff_member_id = sm.id
         and smr.role_name = 'Treinador Principal'
     );

  if not found then
    raise exception 'Não foi encontrada a ficha Staff associada a esta conta de Treinador Principal.';
  end if;
end;
$$;

revoke all on function public.update_own_trainer_profile(text, text, date, text) from public, anon;
grant execute on function public.update_own_trainer_profile(text, text, date, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-photos',
  'profile-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "profile_photos_owner_select" on storage.objects;
create policy "profile_photos_owner_select"
on storage.objects for select to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "profile_photos_owner_insert" on storage.objects;
create policy "profile_photos_owner_insert"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "profile_photos_owner_update" on storage.objects;
create policy "profile_photos_owner_update"
on storage.objects for update to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "profile_photos_owner_delete" on storage.objects;
create policy "profile_photos_owner_delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'profile-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);


-- A função Treinador Principal é reservada à gestão do Administrador Principal.
drop policy if exists "staff_member_roles_insert_managers" on public.staff_member_roles;
create policy "staff_member_roles_insert_managers"
on public.staff_member_roles for insert to authenticated
with check (
  public.current_user_can_manage_staff()
  and (
    public.current_user_has_role('administrador_principal'::public.app_role)
    or role_name <> 'Treinador Principal'
  )
);

drop policy if exists "staff_member_roles_delete_managers" on public.staff_member_roles;
create policy "staff_member_roles_delete_managers"
on public.staff_member_roles for delete to authenticated
using (
  public.current_user_can_manage_staff()
  and (
    public.current_user_has_role('administrador_principal'::public.app_role)
    or role_name <> 'Treinador Principal'
  )
);
