-- Remove o registo automático de alterações aos jogos.
drop trigger if exists competition_match_audit_update on public.competition_matches;
drop function if exists public.audit_competition_match_update();
drop table if exists public.competition_match_history;

comment on table public.competition_matches is
  'Calendário de jogos de cada competição, fase e jornada, incluindo resultados e estado.';
