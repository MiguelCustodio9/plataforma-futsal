-- Permite que as jogadoras consultem a estrutura desportiva das competições.
-- A leitura das fases e grupos é necessária para apresentar calendários e classificações;
-- a gestão continua exclusiva do Treinador Principal através das policies existentes.

drop policy if exists competition_phases_read on public.competition_phases;
create policy competition_phases_read
  on public.competition_phases
  for select
  to authenticated
  using (
    public.current_user_can_read_players()
    or public.current_user_can_manage_players()
    or public.current_user_has_role('jogadora'::public.app_role)
  );

drop policy if exists competition_groups_read on public.competition_groups;
create policy competition_groups_read
  on public.competition_groups
  for select
  to authenticated
  using (
    public.current_user_can_read_players()
    or public.current_user_can_manage_players()
    or public.current_user_has_role('jogadora'::public.app_role)
  );
