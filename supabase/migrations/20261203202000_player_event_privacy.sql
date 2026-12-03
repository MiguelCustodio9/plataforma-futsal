-- Não expor linhas de eventos em bruto no portal da Jogadora:
-- os seus dados individuais já estão disponíveis nos seus ratings; os dados coletivos
-- são fornecidos por RPC agregada sem IDs, detalhes ou referências a colegas.
drop policy if exists match_events_read_player_portal on public.match_events;
