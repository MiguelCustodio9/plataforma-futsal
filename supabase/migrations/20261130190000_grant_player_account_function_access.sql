-- Permissões mínimas para a Edge Function manage-player-account.
-- A função precisa de consultar a ficha e atualizar apenas a associação à conta.
grant select on table public.players to service_role;
grant update (profile_id) on table public.players to service_role;
