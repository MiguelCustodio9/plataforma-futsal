-- Limita o acesso server-side às colunas estritamente necessárias à consulta das notas.
revoke select on table public.competition_matches from service_role;
grant select (id, home_is_own_team, away_is_own_team, notes)
on table public.competition_matches to service_role;
