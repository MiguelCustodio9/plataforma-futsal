-- Require a WHERE clause on every UPDATE, while preserving anchored renumbering.
create or replace function public.update_training_session_and_renumber(
 p_session_id uuid,p_new_number integer,p_content text,p_session_date date,p_start_time time,p_end_time time,
 p_duration_minutes integer,p_location text,p_pavilion_id uuid
) returns void language plpgsql security definer set search_path='' as $$
declare v_total bigint; v_target_rank bigint; v_last_number bigint;
begin
 if (select auth.uid()) is null or not public.current_user_can_manage_players() then raise exception 'Não tens permissões para editar treinos.'; end if;
 lock table public.training_sessions in share row exclusive mode;
 if not exists(select 1 from public.training_sessions where id=p_session_id) then raise exception 'Treino não encontrado.'; end if;
 if p_new_number is null or p_new_number<1 then raise exception 'O número do treino tem de ser um inteiro positivo.'; end if;
 select count(*) into v_total from public.training_sessions;
 select ranked.position into v_target_rank from (select id,row_number() over(order by session_number asc nulls last,id) position from public.training_sessions) ranked where ranked.id=p_session_id;
 if v_target_rank is null then raise exception 'Não foi possível determinar a posição atual do treino.'; end if;
 if p_new_number<v_target_rank then raise exception 'O número escolhido faria a sequência começar abaixo de 1. O mínimo permitido para este treino é %.',v_target_rank; end if;
 v_last_number:=p_new_number::bigint+v_total-v_target_rank;
 if v_last_number>2147483647 then raise exception 'O número escolhido é demasiado elevado para a sequência de treinos.'; end if;
 update public.training_sessions set content=p_content,session_date=p_session_date,start_time=p_start_time,end_time=p_end_time,duration_minutes=p_duration_minutes,location=p_location,pavilion_id=p_pavilion_id where id=p_session_id;
 update public.training_sessions as sessions set session_number=-ranked.position::integer from
 (select id,row_number() over(order by session_number asc nulls last,id) position from public.training_sessions) ranked where sessions.id=ranked.id;
 update public.training_sessions set session_number=(p_new_number::bigint+(-session_number::bigint)-v_target_rank)::integer where session_number<0;
end $$;

-- Every meaningful training-session edit triggers a notification.
drop trigger if exists training_session_push_update on public.training_sessions;
create trigger training_session_push_update after update on public.training_sessions for each row when (
 old.session_number is distinct from new.session_number or old.content is distinct from new.content
 or old.session_date is distinct from new.session_date or old.start_time is distinct from new.start_time
 or old.end_time is distinct from new.end_time or old.duration_minutes is distinct from new.duration_minutes
 or old.location is distinct from new.location or old.session_type is distinct from new.session_type
 or old.pavilion_id is distinct from new.pavilion_id or old.notes is distinct from new.notes
 or old.plan_document_path is distinct from new.plan_document_path
) execute function public.notify_training_session_push();

-- Every meaningful match edit, including score, state, venue, opponent, notes and video.
create or replace function public.notify_match_push() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_at timestamptz; v_body text;
begin
 v_at:=case when new.match_date is null then null else ((new.match_date+coalesce(new.kickoff_time,time '09:00')) at time zone 'Europe/Lisbon') end;
 v_body:='Jogo da equipa · '||coalesce(to_char(new.match_date,'DD/MM/YYYY'),'Data por definir')
 ||case when new.kickoff_time is not null then ' às '||left(new.kickoff_time::text,5) else '' end
 ||case when new.home_score is not null and new.away_score is not null then ' · Resultado '||new.home_score::text||'–'||new.away_score::text else '' end;
 perform public.enqueue_event_push_notifications('match',new.id,case when tg_op='INSERT' then 'Novo jogo agendado' else 'Jogo alterado' end,v_body,v_at,coalesce(new.updated_at::text,new.created_at::text));
 return new;
end $$;
drop trigger if exists competition_match_push_update on public.competition_matches;
create trigger competition_match_push_update after update on public.competition_matches for each row when (
 old.competition_id is distinct from new.competition_id or old.phase_id is distinct from new.phase_id or old.group_id is distinct from new.group_id
 or old.round_number is distinct from new.round_number or old.match_date is distinct from new.match_date
 or old.kickoff_time is distinct from new.kickoff_time or old.pavilion_id is distinct from new.pavilion_id
 or old.home_participant_id is distinct from new.home_participant_id or old.away_participant_id is distinct from new.away_participant_id
 or old.home_is_own_team is distinct from new.home_is_own_team or old.away_is_own_team is distinct from new.away_is_own_team
 or old.home_score is distinct from new.home_score or old.away_score is distinct from new.away_score
 or old.status is distinct from new.status or old.notes is distinct from new.notes or old.match_type is distinct from new.match_type
 or old.friendly_type is distinct from new.friendly_type or old.opponent_club_id is distinct from new.opponent_club_id
 or old.opponent_age_group is distinct from new.opponent_age_group or old.administrative_loss_side is distinct from new.administrative_loss_side
 or old.statistics_recorded is distinct from new.statistics_recorded or old.video_url is distinct from new.video_url
) execute function public.notify_match_push();

-- Notify the athlete for any update to her own player profile.
create or replace function public.notify_player_profile_update() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if (to_jsonb(old)-'updated_at'-'updated_by'-'created_at') is distinct from (to_jsonb(new)-'updated_at'-'updated_by'-'created_at') then
  perform public.enqueue_player_push_notification(new.id,'player_profile',new.id,'A tua ficha foi atualizada',
   'Foram atualizadas informações da tua ficha de atleta.','player-profile:'||new.id::text||':'||coalesce(new.updated_at::text,now()::text));
 end if;
 return new;
end $$;
drop trigger if exists players_personal_profile_push_update on public.players;
create trigger players_personal_profile_push_update after update on public.players for each row execute function public.notify_player_profile_update();

-- Generic helper works with tables both with and without an id/updated_at column.
create or replace function public.notify_player_personal_change() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_player_id uuid; v_event_id uuid; v_row jsonb;
begin
 v_row:=to_jsonb(new); v_player_id:=nullif(v_row->>'player_id','')::uuid;
 if v_player_id is null then v_row:=to_jsonb(old); v_player_id:=nullif(v_row->>'player_id','')::uuid; end if;
 v_event_id:=coalesce(nullif(v_row->>'id','')::uuid,v_player_id);
 if v_player_id is not null then
  perform public.enqueue_player_push_notification(v_player_id,'player_personal_update',v_event_id,tg_argv[0],
   'Foi atualizada informação individual na tua ficha da plataforma.',
   'player-personal:'||tg_table_name||':'||coalesce(v_event_id::text,v_player_id::text)||':'||coalesce(to_jsonb(new)->>'updated_at',to_jsonb(new)->>'created_at',now()::text));
 end if;
 return new;
end $$;

drop trigger if exists player_guardian_contacts_personal_push on public.player_guardian_contacts;
create trigger player_guardian_contacts_personal_push after insert or update on public.player_guardian_contacts for each row execute function public.notify_player_personal_change('Contactos familiares atualizados');
drop trigger if exists player_guardians_personal_push on public.player_guardians;
create trigger player_guardians_personal_push after insert or update on public.player_guardians for each row execute function public.notify_player_personal_change('Contactos familiares atualizados');
drop trigger if exists player_career_history_personal_push on public.player_career_history;
create trigger player_career_history_personal_push after insert or update on public.player_career_history for each row execute function public.notify_player_personal_change('Percurso desportivo atualizado');
drop trigger if exists player_education_personal_push on public.player_education;
create trigger player_education_personal_push after insert or update on public.player_education for each row execute function public.notify_player_personal_change('Dados escolares atualizados');
drop trigger if exists player_employment_personal_push on public.player_employment;
create trigger player_employment_personal_push after insert or update on public.player_employment for each row execute function public.notify_player_personal_change('Dados profissionais atualizados');
drop trigger if exists player_sports_activities_personal_push on public.player_sports_activities;
create trigger player_sports_activities_personal_push after insert or update on public.player_sports_activities for each row execute function public.notify_player_personal_change('Atividades desportivas atualizadas');
drop trigger if exists player_academic_grades_personal_push on public.player_academic_grades;
create trigger player_academic_grades_personal_push after insert or update on public.player_academic_grades for each row execute function public.notify_player_personal_change('Registo escolar atualizado');
drop trigger if exists match_player_ratings_personal_push on public.match_player_ratings;
create trigger match_player_ratings_personal_push after insert or update on public.match_player_ratings for each row execute function public.notify_player_personal_change('Estatísticas individuais atualizadas');

-- Attendance updates are private to the player concerned.
create or replace function public.notify_training_attendance_personal_push() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_date date;
begin
 if tg_op='INSERT' or row(old.status,old.absence_reason,old.rpe) is distinct from row(new.status,new.absence_reason,new.rpe) then
  select session_date into v_date from public.training_sessions where id=new.session_id;
  perform public.enqueue_player_push_notification(new.player_id,'training_attendance',new.id,'Assiduidade do treino atualizada',
   'Foi atualizada a tua presença ou avaliação num treino'||case when v_date is not null then ' de '||to_char(v_date,'DD/MM/YYYY') else '' end||'.',
   'training-attendance:'||new.id::text||':'||coalesce(new.updated_at::text,new.created_at::text,now()::text));
 end if;
 return new;
end $$;
drop trigger if exists training_attendance_personal_push on public.training_attendance;
create trigger training_attendance_personal_push after insert or update on public.training_attendance for each row execute function public.notify_training_attendance_personal_push();

-- Any call-up state, shirt number or leadership role change notifies that player.
create or replace function public.notify_match_squad_personal_push() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_date date; v_title text; v_body text;
begin
 if tg_op='INSERT' or row(old.status,old.shirt_number,old.leadership_role) is distinct from row(new.status,new.shirt_number,new.leadership_role) then
  select match_date into v_date from public.competition_matches where id=new.match_id;
  v_title:=case new.status when 'called_up' then 'Foste convocada' when 'not_called_up' then 'Estado da convocatória atualizado' else 'Convocatória atualizada' end;
  v_body:=case new.status when 'called_up' then 'Foste incluída na convocatória'||case when v_date is not null then ' de '||to_char(v_date,'DD/MM/YYYY') else '' end||'.' else 'O teu estado ou dados na convocatória foram atualizados.' end;
  perform public.enqueue_player_push_notification(new.player_id,'convocation',new.match_id,v_title,v_body,
   'convocation-update:'||new.id::text||':'||coalesce(new.status,'')||':'||coalesce(new.shirt_number::text,'')||':'||coalesce(new.leadership_role,''));
 end if;
 return new;
end $$;
drop trigger if exists match_squad_push_insert on public.match_squad;
drop trigger if exists match_squad_push_update on public.match_squad;
create trigger match_squad_personal_push after insert or update on public.match_squad for each row execute function public.notify_match_squad_personal_push();

revoke execute on function public.notify_player_personal_change() from public,anon,authenticated;
revoke execute on function public.notify_player_profile_update() from public,anon,authenticated;
revoke execute on function public.notify_training_attendance_personal_push() from public,anon,authenticated;
revoke execute on function public.notify_match_squad_personal_push() from public,anon,authenticated;
