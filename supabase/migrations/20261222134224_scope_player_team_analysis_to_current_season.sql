-- Mantém a análise coletiva limitada à época desportiva em curso.
-- A média de RPE considera exclusivamente presenças com esforço registado.
create or replace function public.get_player_team_training_summary()
returns table (
  sessions_with_attendance bigint,
  present_count bigint,
  absent_count bigint,
  injured_count bigint,
  excused_count bigint,
  average_rpe numeric,
  rpe_responses bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start_year integer;
  v_season_start date;
  v_season_end date;
begin
  if (select auth.uid()) is null
     or not public.current_user_has_role('jogadora'::public.app_role) then
    return query select 0::bigint,0::bigint,0::bigint,0::bigint,0::bigint,null::numeric,0::bigint;
    return;
  end if;

  v_start_year := case
    when extract(month from current_date) >= 7 then extract(year from current_date)::integer
    else extract(year from current_date)::integer - 1
  end;
  v_season_start := make_date(v_start_year,7,1);
  v_season_end := make_date(v_start_year + 1,6,30);

  return query
  select
    count(distinct attendance.session_id)::bigint,
    count(*) filter (where attendance.status = 'present')::bigint,
    count(*) filter (where attendance.status = 'absent')::bigint,
    count(*) filter (where attendance.status = 'injured')::bigint,
    count(*) filter (where attendance.status = 'excused')::bigint,
    round(avg(attendance.rpe) filter (where attendance.status = 'present'),2),
    count(attendance.rpe) filter (where attendance.status = 'present')::bigint
  from public.training_attendance attendance
  join public.training_sessions session_record on session_record.id = attendance.session_id
  where session_record.session_date between v_season_start and v_season_end;
end;
$$;

revoke all on function public.get_player_team_training_summary() from public, anon;
grant execute on function public.get_player_team_training_summary() to authenticated;

-- Os totais de convocatórias são agregados e limitados à época em curso.
create or replace function public.get_player_team_convocation_summary()
returns table (
  matches_with_records bigint,
  called_up_count bigint,
  not_called_count bigint,
  injured_count bigint,
  total_statuses bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start_year integer;
  v_season_start date;
  v_season_end date;
  v_season_label text;
begin
  if (select auth.uid()) is null
     or not public.current_user_has_role('jogadora'::public.app_role) then
    return query select 0::bigint,0::bigint,0::bigint,0::bigint,0::bigint;
    return;
  end if;

  v_start_year := case
    when extract(month from current_date) >= 7 then extract(year from current_date)::integer
    else extract(year from current_date)::integer - 1
  end;
  v_season_start := make_date(v_start_year,7,1);
  v_season_end := make_date(v_start_year + 1,6,30);
  v_season_label := v_start_year::text || '/' || (v_start_year + 1)::text;

  return query
  select
    count(distinct squad.match_id)::bigint,
    count(*) filter (where squad.status = 'called_up')::bigint,
    count(*) filter (where squad.status = 'not_called')::bigint,
    count(*) filter (where squad.status = 'injured')::bigint,
    count(*)::bigint
  from public.match_squad squad
  join public.competition_matches match_record on match_record.id = squad.match_id
  left join public.competitions competition on competition.id = match_record.competition_id
  where match_record.status = 'completed'
    and (match_record.home_is_own_team is true or match_record.away_is_own_team is true)
    and (
      competition.season_label = v_season_label
      or (match_record.competition_id is null and match_record.match_date between v_season_start and v_season_end)
    );
end;
$$;

revoke all on function public.get_player_team_convocation_summary() from public, anon;
grant execute on function public.get_player_team_convocation_summary() to authenticated;
