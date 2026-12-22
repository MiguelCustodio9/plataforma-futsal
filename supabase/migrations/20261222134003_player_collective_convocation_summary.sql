-- A Jogadora recebe apenas totais agregados das convocatórias da própria equipa.
-- Não são devolvidos IDs, nomes nem estados individuais das colegas.
create or replace function public.get_player_team_convocation_summary()
returns table (
  matches_with_records bigint,
  called_up_count bigint,
  not_called_count bigint,
  injured_count bigint,
  total_statuses bigint
)
language sql
security definer
set search_path = ''
as $$
  select
    count(distinct squad.match_id)::bigint,
    count(*) filter (where squad.status = 'called_up')::bigint,
    count(*) filter (where squad.status = 'not_called')::bigint,
    count(*) filter (where squad.status = 'injured')::bigint,
    count(*)::bigint
  from public.match_squad squad
  join public.competition_matches match_record
    on match_record.id = squad.match_id
  where match_record.status = 'completed'
    and (match_record.home_is_own_team is true or match_record.away_is_own_team is true)
    and public.current_user_has_role('jogadora'::public.app_role);
$$;

revoke all on function public.get_player_team_convocation_summary() from public, anon;
grant execute on function public.get_player_team_convocation_summary() to authenticated;
