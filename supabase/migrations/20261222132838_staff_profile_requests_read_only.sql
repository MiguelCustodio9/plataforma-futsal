-- Pedidos de alteração de dados podem ser consultados por Staff,
-- mas só o Treinador Principal os pode rever/alterar.
drop policy if exists player_profile_requests_review_staff on public.player_profile_change_requests;
create policy player_profile_requests_review_trainer
  on public.player_profile_change_requests
  for update
  to authenticated
  using (public.current_user_can_manage_players())
  with check (public.current_user_can_manage_players());
