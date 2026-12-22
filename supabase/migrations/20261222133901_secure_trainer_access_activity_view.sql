-- A vista de atividade deve respeitar as permissões do utilizador que consulta.
-- A leitura de nomes é isolada numa função estreita, apenas para o Treinador Principal.
create or replace function public.trainer_access_activity_display_name(p_profile_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.display_name
  from public.profiles p
  where p.id = p_profile_id
    and public.current_user_can_manage_players();
$$;

revoke all on function public.trainer_access_activity_display_name(uuid) from public, anon;
grant execute on function public.trainer_access_activity_display_name(uuid) to authenticated;

create or replace view public.trainer_access_activity
with (security_barrier = true, security_invoker = true)
as
select
  a.id,
  a.profile_id,
  public.trainer_access_activity_display_name(a.profile_id) as display_name,
  a.event_type,
  a.content_id,
  a.content_title,
  a.created_at
from public.access_activity a
where public.current_user_can_manage_players();

grant select on public.trainer_access_activity to authenticated;
