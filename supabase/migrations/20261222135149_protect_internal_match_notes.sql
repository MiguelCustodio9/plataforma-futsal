-- A coluna de notas internas não pode ser consultada diretamente por Jogadoras.
-- O restante dos dados do jogo continua disponível segundo as políticas RLS existentes.
revoke select on table public.competition_matches from public, anon, authenticated;
grant select (
  id, competition_id, phase_id, group_id, round_number, match_date, kickoff_time,
  pavilion_id, home_participant_id, away_participant_id, home_is_own_team,
  away_is_own_team, home_score, away_score, status, created_by, created_at,
  updated_at, match_type, friendly_type, opponent_club_id, opponent_age_group,
  administrative_loss_side, statistics_recorded, video_url
) on table public.competition_matches to authenticated;

-- Leitura das notas internas apenas por Treinador Principal e Staff ativos.
create or replace function public.get_competition_match_notes(p_match_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_notes text;
begin
  if (select auth.uid()) is null
     or not public.current_user_can_read_players() then
    raise exception 'Não tens permissões para consultar as notas internas do jogo.'
      using errcode = '42501';
  end if;

  select match_record.notes
    into v_notes
  from public.competition_matches match_record
  where match_record.id = p_match_id;

  if not found then
    raise exception 'Jogo não encontrado.';
  end if;

  return v_notes;
end;
$$;

revoke all on function public.get_competition_match_notes(uuid) from public, anon;
grant execute on function public.get_competition_match_notes(uuid) to authenticated;
