create or replace view public.trainer_access_activity
with (security_barrier = true)
as
select
  a.id,
  a.profile_id,
  p.display_name,
  a.event_type,
  a.content_id,
  a.content_title,
  a.created_at
from public.access_activity a
join public.profiles p on p.id = a.profile_id
where exists (
  select 1
  from public.profiles viewer
  where viewer.id = (select auth.uid())
    and viewer.role = 'treinador_principal'
    and viewer.status = 'ativo'
);
grant select on public.trainer_access_activity to authenticated;
