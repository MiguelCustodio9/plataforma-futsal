-- A Edge Function autenticada usa service_role exclusivamente no servidor.
-- Mantém a coluna notes inacessível a anon/authenticated e permite a leitura server-side.
grant select on table public.competition_matches to service_role;
