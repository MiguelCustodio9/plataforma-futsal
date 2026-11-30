-- Sincroniza o email de contacto com o email real da conta de acesso.
-- A ficha mantém um único email, gerido pela conta da atleta.

grant update (contact_phone, contact_email) on table public.players to authenticated;
grant update (contact_email) on table public.players to service_role;

update public.players as player
set contact_email = auth_user.email
from auth.users as auth_user
where player.profile_id = auth_user.id
  and player.contact_email is distinct from auth_user.email;

update public.players
set contact_email = null
where profile_id is null and contact_email is not null;

comment on column public.players.contact_email is
  'Email sincronizado automaticamente com o email da conta de acesso da atleta.';
