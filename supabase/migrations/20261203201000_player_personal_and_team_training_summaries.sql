-- A Jogadora pode consultar o detalhe da sua própria utilização em campo.
drop policy if exists match_player_position_periods_read_player_own on public.match_player_position_periods;
create policy match_player_position_periods_read_player_own
  on public.match_player_position_periods
  for select to authenticated
  using (
    exists (
      select 1
      from public.players p
      where p.id = match_player_position_periods.player_id
        and p.profile_id = (select auth.uid())
    )
  );

-- Resumo global da assiduidade e esforço da equipa, sem devolver dados por atleta.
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
language sql
security definer
set search_path = ''
as $$
  select
    count(distinct ta.session_id)::bigint,
    count(*) filter (where ta.status = 'present')::bigint,
    count(*) filter (where ta.status = 'absent')::bigint,
    count(*) filter (where ta.status = 'injured')::bigint,
    count(*) filter (where ta.status = 'excused')::bigint,
    round(avg(ta.rpe)::numeric, 2),
    count(ta.rpe)::bigint
  from public.training_attendance ta
  where public.current_user_has_role('jogadora'::public.app_role)
$$;

revoke all on function public.get_player_team_training_summary() from public;
revoke all on function public.get_player_team_training_summary() from anon;
grant execute on function public.get_player_team_training_summary() to authenticated;
