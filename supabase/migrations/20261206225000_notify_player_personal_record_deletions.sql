-- Extend athlete-specific change notifications to deletes, not just inserts/updates.
drop trigger if exists player_guardian_contacts_personal_push on public.player_guardian_contacts;
create trigger player_guardian_contacts_personal_push after insert or update or delete on public.player_guardian_contacts
for each row execute function public.notify_player_personal_change('Contactos familiares atualizados');
drop trigger if exists player_guardians_personal_push on public.player_guardians;
create trigger player_guardians_personal_push after insert or update or delete on public.player_guardians
for each row execute function public.notify_player_personal_change('Contactos familiares atualizados');
drop trigger if exists player_career_history_personal_push on public.player_career_history;
create trigger player_career_history_personal_push after insert or update or delete on public.player_career_history
for each row execute function public.notify_player_personal_change('Percurso desportivo atualizado');
drop trigger if exists player_education_personal_push on public.player_education;
create trigger player_education_personal_push after insert or update or delete on public.player_education
for each row execute function public.notify_player_personal_change('Dados escolares atualizados');
drop trigger if exists player_employment_personal_push on public.player_employment;
create trigger player_employment_personal_push after insert or update or delete on public.player_employment
for each row execute function public.notify_player_personal_change('Dados profissionais atualizados');
drop trigger if exists player_sports_activities_personal_push on public.player_sports_activities;
create trigger player_sports_activities_personal_push after insert or update or delete on public.player_sports_activities
for each row execute function public.notify_player_personal_change('Atividades desportivas atualizadas');
drop trigger if exists player_academic_grades_personal_push on public.player_academic_grades;
create trigger player_academic_grades_personal_push after insert or update or delete on public.player_academic_grades
for each row execute function public.notify_player_personal_change('Registo escolar atualizado');
drop trigger if exists match_player_ratings_personal_push on public.match_player_ratings;
create trigger match_player_ratings_personal_push after insert or update or delete on public.match_player_ratings
for each row execute function public.notify_player_personal_change('Estatísticas individuais atualizadas');

drop trigger if exists player_physical_evaluation_personal_push_delete on public.player_physical_evaluations;
create trigger player_physical_evaluation_personal_push_delete after delete on public.player_physical_evaluations
for each row execute function public.notify_player_personal_change('Avaliação física removida');
drop trigger if exists player_technical_evaluation_personal_push_delete on public.player_technical_evaluations;
create trigger player_technical_evaluation_personal_push_delete after delete on public.player_technical_evaluations
for each row execute function public.notify_player_personal_change('Avaliação técnica removida');
drop trigger if exists player_tactical_evaluation_personal_push_delete on public.player_tactical_evaluations;
create trigger player_tactical_evaluation_personal_push_delete after delete on public.player_tactical_evaluations
for each row execute function public.notify_player_personal_change('Avaliação tática removida');

create or replace function public.notify_player_medical_record_deleted_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform public.enqueue_player_push_notification(old.player_id,'medical_record',old.id,'Registo médico removido',
  'Foi removido um registo da tua área de dados médicos.','medical-record-delete:'||old.id::text||':'||clock_timestamp()::text);
 return old;
end $$;
drop trigger if exists player_medical_record_push_delete on public.player_medical_records;
create trigger player_medical_record_push_delete after delete on public.player_medical_records
for each row execute function public.notify_player_medical_record_deleted_push();

create or replace function public.notify_training_attendance_personal_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_date date; v_profile_id uuid;
begin
 if tg_op='DELETE' then
  select session_date into v_date from public.training_sessions where id=old.session_id;
  select profile_id into v_profile_id from public.players where id=old.player_id;
  if v_profile_id is not null then
   insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
   select v_profile_id,'training_attendance',old.id,'Assiduidade do treino atualizada',
    'Foi removido o teu registo de presença ou avaliação num treino'||case when v_date is not null then ' de '||to_char(v_date,'DD/MM/YYYY') else '' end||'.',
    '?notificationArea=Os%20meus%20treinos&notificationTrainingId='||old.session_id::text,now(),
    'training-attendance-delete:'||old.id::text||':'||clock_timestamp()::text
   from public.profiles pr where pr.id=v_profile_id and pr.status::text='ativo' on conflict(dedupe_key) do nothing;
  end if;
  return old;
 end if;
 if tg_op='INSERT' or row(old.status,old.absence_reason,old.rpe) is distinct from row(new.status,new.absence_reason,new.rpe) then
  select session_date into v_date from public.training_sessions where id=new.session_id;
  perform public.enqueue_player_push_notification(new.player_id,'training_attendance',new.id,'Assiduidade do treino atualizada',
   'Foi atualizada a tua presença ou avaliação num treino'||case when v_date is not null then ' de '||to_char(v_date,'DD/MM/YYYY') else '' end||'.',
   'training-attendance:'||new.id::text||':'||coalesce(new.updated_at::text,new.created_at::text,now()::text));
 end if;
 return new;
end $$;
drop trigger if exists training_attendance_personal_push on public.training_attendance;
create trigger training_attendance_personal_push after insert or update or delete on public.training_attendance
for each row execute function public.notify_training_attendance_personal_push();

create or replace function public.notify_match_squad_personal_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_date date; v_title text; v_body text;
begin
 if tg_op='DELETE' then
  perform public.enqueue_player_push_notification(old.player_id,'convocation',old.match_id,'Convocatória atualizada',
   'O teu registo na convocatória foi removido.','convocation-delete:'||old.id::text||':'||clock_timestamp()::text);
  return old;
 end if;
 if tg_op='INSERT' or row(old.status,old.shirt_number,old.leadership_role) is distinct from row(new.status,new.shirt_number,new.leadership_role) then
  select match_date into v_date from public.competition_matches where id=new.match_id;
  v_title:=case new.status when 'called_up' then 'Foste convocada' when 'not_called_up' then 'Estado da convocatória atualizado' else 'Convocatória atualizada' end;
  v_body:=case new.status when 'called_up' then 'Foste incluída na convocatória'||case when v_date is not null then ' de '||to_char(v_date,'DD/MM/YYYY') else '' end||'.' else 'O teu estado ou dados na convocatória foram atualizados.' end;
  perform public.enqueue_player_push_notification(new.player_id,'convocation',new.match_id,v_title,v_body,
   'convocation-update:'||new.id::text||':'||coalesce(new.status,'')||':'||coalesce(new.shirt_number::text,'')||':'||coalesce(new.leadership_role,''));
 end if;
 return new;
end $$;
drop trigger if exists match_squad_personal_push on public.match_squad;
create trigger match_squad_personal_push after insert or update or delete on public.match_squad
for each row execute function public.notify_match_squad_personal_push();
revoke execute on function public.notify_player_medical_record_deleted_push() from public,anon,authenticated;
