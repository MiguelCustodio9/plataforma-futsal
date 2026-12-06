-- Expanded athlete push notifications and in-app notification history.
alter table public.push_notifications add column if not exists read_at timestamptz;
update public.push_notifications set read_at=created_at where read_at is null;
grant update (read_at) on public.push_notifications to authenticated;
drop policy if exists "Users mark own push notifications read" on public.push_notifications;
create policy "Users mark own push notifications read" on public.push_notifications for update to authenticated
using (profile_id=(select auth.uid())) with check (profile_id=(select auth.uid()));

create or replace function public.enqueue_player_push_notification(p_player_id uuid,p_event_type text,p_event_id uuid,p_title text,p_body text,p_dedupe_key text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
 select p.profile_id,p_event_type,p_event_id,p_title,p_body,'/',now(),p_dedupe_key
 from public.players p join public.profiles pr on pr.id=p.profile_id
 where p.id=p_player_id and p.profile_id is not null and pr.status::text='ativo'
 on conflict(dedupe_key) do nothing;
end $$;

create or replace function public.notify_player_status_push() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if old.status is distinct from new.status and new.status::text in ('lesionada','inativa') then
  perform public.enqueue_player_push_notification(new.id,'player_status',new.id,
   case when new.status::text='lesionada' then 'Estado atualizado: lesionada' else 'Estado atualizado: inativa' end,
   case when new.status::text='lesionada' then 'O teu estado na plataforma foi atualizado para lesionada.' else 'O teu estado na plataforma foi atualizado para inativa.' end,
   'player-status:'||new.id::text||':'||new.status::text||':'||coalesce(new.updated_at::text,now()::text));
 end if;
 return new;
end $$;
drop trigger if exists players_status_push_update on public.players;
create trigger players_status_push_update after update of status on public.players for each row execute function public.notify_player_status_push();

create or replace function public.notify_player_evaluation_push() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_kind text:=tg_argv[0]; v_title text; v_body text;
begin
 v_title:=case v_kind when 'physical' then 'Nova avaliação física' when 'technical' then 'Nova avaliação técnica' else 'Nova avaliação tática' end;
 v_body:=case v_kind when 'physical' then 'Foi registada uma nova avaliação física na tua ficha.' when 'technical' then 'Foi registada uma nova avaliação técnica na tua ficha.' else 'Foi registada uma nova avaliação tática na tua ficha.' end;
 perform public.enqueue_player_push_notification(new.player_id,'evaluation_'||v_kind,coalesce(new.evaluation_id,new.id),v_title,v_body,
  'evaluation:'||v_kind||':'||new.player_id::text||':'||coalesce(new.evaluation_id,new.id)::text);
 return new;
end $$;
drop trigger if exists player_physical_evaluation_push_insert on public.player_physical_evaluations;
create trigger player_physical_evaluation_push_insert after insert on public.player_physical_evaluations for each row execute function public.notify_player_evaluation_push('physical');
drop trigger if exists player_technical_evaluation_push_insert on public.player_technical_evaluations;
create trigger player_technical_evaluation_push_insert after insert on public.player_technical_evaluations for each row execute function public.notify_player_evaluation_push('technical');
drop trigger if exists player_tactical_evaluation_push_insert on public.player_tactical_evaluations;
create trigger player_tactical_evaluation_push_insert after insert on public.player_tactical_evaluations for each row execute function public.notify_player_evaluation_push('tactical');

create or replace function public.notify_player_medical_record_push() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_title text;
begin
 v_title:=case new.record_type when 'injury' then 'Registo de lesão atualizado' when 'health' then 'Registo de saúde atualizado' else 'Registo de medicação atualizado' end;
 perform public.enqueue_player_push_notification(new.player_id,'medical_record',new.id,v_title,
  'Foi adicionado ou atualizado um registo na área de dados médicos da tua ficha.',
  'medical-record:'||new.id::text||':'||coalesce(new.updated_at::text,new.created_at::text,now()::text));
 return new;
end $$;
drop trigger if exists player_medical_record_push_insert on public.player_medical_records;
create trigger player_medical_record_push_insert after insert on public.player_medical_records for each row execute function public.notify_player_medical_record_push();
drop trigger if exists player_medical_record_push_update on public.player_medical_records;
create trigger player_medical_record_push_update after update on public.player_medical_records for each row
when (old.record_type is distinct from new.record_type or old.title is distinct from new.title or old.details is distinct from new.details
 or old.event_date is distinct from new.event_date or old.start_date is distinct from new.start_date or old.end_date is distinct from new.end_date
 or old.dosage is distinct from new.dosage or old.frequency is distinct from new.frequency or old.is_current is distinct from new.is_current)
execute function public.notify_player_medical_record_push();

create or replace function public.notify_video_library_push() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
 select distinct p.profile_id,'video',new.id,'Novo vídeo na biblioteca','Foi publicado um novo vídeo: '||new.title,'/',now(),
  'video-library:'||new.id::text||':'||p.profile_id::text
 from public.players p join public.profiles pr on pr.id=p.profile_id
 where p.profile_id is not null and p.status::text<>'arquivada' and pr.status::text='ativo'
 on conflict(dedupe_key) do nothing;
 return new;
end $$;
drop trigger if exists video_library_push_insert on public.video_library;
create trigger video_library_push_insert after insert on public.video_library for each row execute function public.notify_video_library_push();

create or replace function public.notify_match_statistics_completed_push() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_match_label text;
begin
 if old.statistics_recorded is distinct from new.statistics_recorded and new.statistics_recorded then
  v_match_label:=case when new.match_date is null then 'O jogo' else 'O jogo de '||to_char(new.match_date,'DD/MM/YYYY') end;
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  select distinct p.profile_id,'match_statistics',new.id,'Estatísticas do jogo disponíveis',
   v_match_label||' foi concluído e as estatísticas estão disponíveis para consulta.','/',now(),
   'match-statistics:'||new.id::text||':'||p.profile_id::text
  from public.match_squad ms join public.players p on p.id=ms.player_id join public.profiles pr on pr.id=p.profile_id
  where ms.match_id=new.id and ms.status='called_up' and p.profile_id is not null and pr.status::text='ativo'
  on conflict(dedupe_key) do nothing;
 end if;
 return new;
end $$;
drop trigger if exists match_statistics_completed_push on public.competition_matches;
create trigger match_statistics_completed_push after update of statistics_recorded on public.competition_matches for each row execute function public.notify_match_statistics_completed_push();

create or replace function public.notify_other_team_result_push() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_competition_name text;
begin
 if new.status='completed' and new.home_score is not null and new.away_score is not null
  and not new.home_is_own_team and not new.away_is_own_team
  and (tg_op='INSERT' or old.status is distinct from new.status or old.home_score is distinct from new.home_score or old.away_score is distinct from new.away_score) then
  select c.name into v_competition_name from public.competitions c where c.id=new.competition_id;
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  select distinct p.profile_id,'other_team_result',new.id,'Novo resultado na competição',
   coalesce(v_competition_name,'Uma competição')||': foi registado um novo resultado ('||new.home_score::text||'–'||new.away_score::text||').','/',now(),
   'other-team-result:'||new.id::text||':'||new.home_score::text||':'||new.away_score::text||':'||p.profile_id::text
  from public.players p join public.profiles pr on pr.id=p.profile_id
  where p.profile_id is not null and p.status::text<>'arquivada' and pr.status::text='ativo'
  on conflict(dedupe_key) do nothing;
 end if;
 return new;
end $$;
drop trigger if exists other_team_result_push_insert on public.competition_matches;
create trigger other_team_result_push_insert after insert on public.competition_matches for each row execute function public.notify_other_team_result_push();
drop trigger if exists other_team_result_push_update on public.competition_matches;
create trigger other_team_result_push_update after update of status,home_score,away_score on public.competition_matches for each row execute function public.notify_other_team_result_push();

revoke execute on function public.enqueue_player_push_notification(uuid,text,uuid,text,text,text) from public,anon,authenticated;
revoke execute on function public.notify_player_status_push() from public,anon,authenticated;
revoke execute on function public.notify_player_evaluation_push() from public,anon,authenticated;
revoke execute on function public.notify_player_medical_record_push() from public,anon,authenticated;
revoke execute on function public.notify_video_library_push() from public,anon,authenticated;
revoke execute on function public.notify_match_statistics_completed_push() from public,anon,authenticated;
revoke execute on function public.notify_other_team_result_push() from public,anon,authenticated;
