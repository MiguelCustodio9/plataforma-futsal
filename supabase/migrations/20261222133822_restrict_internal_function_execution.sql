-- Restringe funções internas ao seu uso previsto.
-- A função do emblema só é necessária a utilizadores autenticados.
revoke all on function public.get_platform_club_emblem_path() from public, anon;
grant execute on function public.get_platform_club_emblem_path() to authenticated;

-- Estas funções são executadas por triggers da base de dados.
-- Não devem ser invocáveis diretamente através da Data API/RPC.
revoke all on function public.notify_match_deleted_push() from public, anon, authenticated;
revoke all on function public.notify_training_session_deleted_push() from public, anon, authenticated;
revoke all on function public.renumber_training_sessions_chronologically() from public, anon, authenticated;
