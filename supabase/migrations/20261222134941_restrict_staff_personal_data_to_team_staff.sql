-- Dados pessoais da equipa técnica não são expostos ao perfil Jogadora.
-- Administrador Principal, Treinador Principal e Staff mantêm a leitura necessária.
drop policy if exists staff_members_read_active_accounts on public.staff_members;
create policy staff_members_read_team_staff
on public.staff_members for select to authenticated
using (
  public.current_user_can_read_players()
  or public.current_user_can_manage_staff()
);

drop policy if exists staff_member_roles_read_active_accounts on public.staff_member_roles;
create policy staff_member_roles_read_team_staff
on public.staff_member_roles for select to authenticated
using (
  public.current_user_can_read_players()
  or public.current_user_can_manage_staff()
);
