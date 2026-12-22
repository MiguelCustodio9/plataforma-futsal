-- Remove políticas duplicadas da tabela de contactos parentais.
-- As políticas mantidas têm exatamente as mesmas condições de leitura/gestão.
drop policy if exists player_guardian_contacts_manage_trainer on public.player_guardian_contacts;
drop policy if exists player_guardian_contacts_read_staff_and_self on public.player_guardian_contacts;
