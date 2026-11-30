-- O emblema do clube é identidade visual pública e deve aparecer no acesso e na plataforma.
-- Os restantes dados de configuração continuam protegidos por RLS.

create or replace function public.get_platform_club_emblem_path()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select ps.club_emblem_path
  from public.platform_settings ps
  where ps.singleton = true
  limit 1;
$$;

revoke all on function public.get_platform_club_emblem_path() from public;
grant execute on function public.get_platform_club_emblem_path() to anon, authenticated;

update storage.buckets
set public = true
where id = 'platform-branding';
