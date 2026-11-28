-- Permitir que as Edge Functions administrativas gerem convites
-- e associem contas às fichas Staff usando a chave service_role.
-- O service_role mantém o bypass de RLS do Supabase; estes GRANTs
-- concedem apenas os privilégios SQL necessários às operações usadas.

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.staff_members
TO service_role;

GRANT SELECT, INSERT, DELETE
ON TABLE public.staff_member_roles
TO service_role;
