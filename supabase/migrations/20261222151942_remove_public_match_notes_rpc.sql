-- A consulta das notas internas passou para a Edge Function autenticada.
-- Remove a RPC SECURITY DEFINER da API pública para evitar exposição desnecessária.
drop function if exists public.get_competition_match_notes(uuid);
