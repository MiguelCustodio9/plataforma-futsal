-- Chronological numbering: keep the current sequence base (e.g. 27) and
-- assign consecutive numbers by date, time, creation time and id.
create or replace function public.renumber_training_sessions_chronologically()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_base_number integer;
begin
 if pg_trigger_depth()>1 then return coalesce(new,old); end if;
 perform pg_advisory_xact_lock(hashtext('public.training_sessions.chronological_order'));
 lock table public.training_sessions in share row exclusive mode;
 if tg_op='INSERT' then
  select min(session_number) into v_base_number from public.training_sessions where id<>new.id;
  v_base_number:=coalesce(v_base_number,new.session_number,1);
 elsif tg_op='DELETE' then
  select min(session_number) into v_base_number from public.training_sessions;
  v_base_number:=least(coalesce(v_base_number,old.session_number),old.session_number);
 else
  select min(session_number) into v_base_number from public.training_sessions where id<>new.id;
  v_base_number:=least(coalesce(v_base_number,old.session_number),old.session_number);
 end if;
 with ordered_sessions as (
  select id,row_number() over(order by session_date asc,start_time asc nulls last,created_at asc,id asc)::bigint as position
  from public.training_sessions
 )
 update public.training_sessions as sessions
 set session_number=(v_base_number::bigint+ordered_sessions.position-1)::integer
 from ordered_sessions
 where sessions.id=ordered_sessions.id
  and sessions.session_number is distinct from (v_base_number::bigint+ordered_sessions.position-1)::integer;
 return coalesce(new,old);
end $$;

drop trigger if exists training_sessions_renumber_after_insert on public.training_sessions;
create trigger training_sessions_renumber_after_insert after insert on public.training_sessions
for each row execute function public.renumber_training_sessions_chronologically();
drop trigger if exists training_sessions_renumber_after_delete on public.training_sessions;
create trigger training_sessions_renumber_after_delete after delete on public.training_sessions
for each row execute function public.renumber_training_sessions_chronologically();
drop trigger if exists training_sessions_renumber_after_order_change on public.training_sessions;
create trigger training_sessions_renumber_after_order_change after update of session_date,start_time,session_number on public.training_sessions
for each row execute function public.renumber_training_sessions_chronologically();

create or replace function public.update_training_session_and_renumber(
 p_session_id uuid,p_new_number integer,p_content text,p_session_date date,p_start_time time,p_end_time time,
 p_duration_minutes integer,p_location text,p_pavilion_id uuid
) returns void language plpgsql security definer set search_path='' as $$
begin
 if (select auth.uid()) is null or not public.current_user_can_manage_players() then raise exception 'Não tens permissões para editar treinos.'; end if;
 if p_new_number is null or p_new_number<1 then raise exception 'O número do treino tem de ser um inteiro positivo.'; end if;
 perform pg_advisory_xact_lock(hashtext('public.training_sessions.chronological_order'));
 lock table public.training_sessions in share row exclusive mode;
 update public.training_sessions set session_number=p_new_number,content=p_content,session_date=p_session_date,start_time=p_start_time,
  end_time=p_end_time,duration_minutes=p_duration_minutes,location=p_location,pavilion_id=p_pavilion_id where id=p_session_id;
 if not found then raise exception 'Treino não encontrado.'; end if;
end $$;

create or replace function public.delete_training_session_and_renumber(p_session_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if (select auth.uid()) is null or not public.current_user_can_manage_players() then raise exception 'Não tens permissões para eliminar treinos.'; end if;
 perform pg_advisory_xact_lock(hashtext('public.training_sessions.chronological_order'));
 lock table public.training_sessions in share row exclusive mode;
 delete from public.training_sessions where id=p_session_id;
 if not found then raise exception 'Treino não encontrado ou sem permissões para o eliminar.'; end if;
end $$;

-- A number-only renumber is not a content edit and must not notify every athlete.
drop trigger if exists training_session_push_update on public.training_sessions;
create trigger training_session_push_update after update on public.training_sessions
for each row when (
 old.content is distinct from new.content or old.session_date is distinct from new.session_date
 or old.start_time is distinct from new.start_time or old.end_time is distinct from new.end_time
 or old.duration_minutes is distinct from new.duration_minutes or old.location is distinct from new.location
 or old.session_type is distinct from new.session_type or old.pavilion_id is distinct from new.pavilion_id
 or old.notes is distinct from new.notes or old.plan_document_path is distinct from new.plan_document_path
) execute function public.notify_training_session_push();

create or replace function public.notification_deep_link(p_event_type text,p_event_id uuid,p_player_id uuid default null,p_title text default null)
returns text language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_target_id uuid; v_tab text;
begin
 case p_event_type
  when 'training' then return '?notificationArea=Treinos&notificationTrainingId='||p_event_id::text;
  when 'match','match_statistics','convocation','staff_convocation' then
   if p_event_type='convocation' then return '?notificationArea=Os%20meus%20jogos&notificationMatchId='||p_event_id::text; end if;
   if p_event_type='staff_convocation' then return '?notificationArea=Jogos&notificationMatchId='||p_event_id::text; end if;
   return '?notificationArea=Jogos&notificationMatchId='||p_event_id::text;
  when 'other_team_result' then
   select competition_id into v_target_id from public.competition_matches where id=p_event_id;
   if v_target_id is not null then return '?notificationArea=Competi%C3%A7%C3%B5es&notificationCompetitionId='||v_target_id::text; end if;
   return '?notificationArea=Jogos&notificationMatchId='||p_event_id::text;
  when 'calendar' then return '?notificationArea=Calend%C3%A1rio&notificationCalendarId='||p_event_id::text;
  when 'video' then return '?notificationArea=Biblioteca%20de%20v%C3%ADdeos&notificationVideoId='||p_event_id::text;
  when 'training_attendance' then
   select session_id into v_target_id from public.training_attendance where id=p_event_id;
   if v_target_id is not null then return '?notificationArea=Os%20meus%20treinos&notificationTrainingId='||v_target_id::text; end if;
  else null;
 end case;
 if p_player_id is not null then
  v_tab:=case
   when p_event_type='medical_record' or coalesce(p_title,'') ilike '%médic%' or coalesce(p_title,'') ilike '%lesão%' then 'medicos'
   when coalesce(p_title,'') ilike '%física%' then 'fisica'
   when coalesce(p_title,'') ilike '%técnica%' then 'tecnica'
   when coalesce(p_title,'') ilike '%tática%' then 'tatica'
   when coalesce(p_title,'') ilike '%estatística%' then 'estatisticas'
   else 'dados' end;
  return '?notificationArea=O%20meu%20perfil&notificationPlayerId='||p_player_id::text||'&notificationTab='||v_tab;
 end if;
 return '?notificationArea=Painel%20inicial';
end $$;

create or replace function public.enqueue_event_push_notifications(
 p_event_type text,p_event_id uuid,p_title text,p_body text,p_event_at timestamptz,p_change_token text
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_url text;
begin
 v_url:=public.notification_deep_link(p_event_type,p_event_id,null,p_title);
 insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
 select p.id,p_event_type,p_event_id,p_title,p_body,v_url,now(),p_event_type||':'||p_event_id||':'||p.id||':immediate:'||coalesce(p_change_token,'new')
 from public.profiles p where p.status::text='ativo' on conflict(dedupe_key) do nothing;
 if p_event_at is not null then
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  select p.id,p_event_type,p_event_id,'Lembrete: '||p_title,p_body,v_url,p_event_at-interval '24 hours',p_event_type||':'||p_event_id||':'||p.id||':24h'
  from public.profiles p where p.status::text='ativo' and p_event_at>now()+interval '24 hours'
  on conflict(dedupe_key) do update set scheduled_for=excluded.scheduled_for,title=excluded.title,body=excluded.body,url=excluded.url,sent_at=null;
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  select p.id,p_event_type,p_event_id,'Lembrete: '||p_title,p_body,v_url,p_event_at-interval '2 hours',p_event_type||':'||p_event_id||':'||p.id||':2h'
  from public.profiles p where p.status::text='ativo' and p_event_at>now()+interval '2 hours'
  on conflict(dedupe_key) do update set scheduled_for=excluded.scheduled_for,title=excluded.title,body=excluded.body,url=excluded.url,sent_at=null;
 end if;
end $$;

create or replace function public.enqueue_player_push_notification(
 p_player_id uuid,p_event_type text,p_event_id uuid,p_title text,p_body text,p_dedupe_key text
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_profile_id uuid; v_url text;
begin
 select profile_id into v_profile_id from public.players where id=p_player_id;
 if v_profile_id is null then return; end if;
 v_url:=public.notification_deep_link(p_event_type,p_event_id,p_player_id,p_title);
 insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
 select v_profile_id,p_event_type,p_event_id,p_title,p_body,v_url,now(),p_dedupe_key
 from public.profiles pr where pr.id=v_profile_id and pr.status::text='ativo'
 on conflict(dedupe_key) do nothing;
end $$;

create or replace function public.notify_match_statistics_completed_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_match_label text; v_url text;
begin
 if old.statistics_recorded is distinct from new.statistics_recorded and new.statistics_recorded then
  v_match_label:=case when new.match_date is null then 'O jogo' else 'O jogo de '||to_char(new.match_date,'DD/MM/YYYY') end;
  v_url:=public.notification_deep_link('match_statistics',new.id,null,'Estatísticas do jogo disponíveis');
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  select distinct p.profile_id,'match_statistics',new.id,'Estatísticas do jogo disponíveis',v_match_label||' foi concluído e as estatísticas estão disponíveis para consulta.',
   v_url,now(),'match-statistics:'||new.id::text||':'||p.profile_id::text
  from public.match_squad ms join public.players p on p.id=ms.player_id join public.profiles pr on pr.id=p.profile_id
  where ms.match_id=new.id and ms.status='called_up' and p.profile_id is not null and pr.status::text='ativo'
  on conflict(dedupe_key) do nothing;
 end if;
 return new;
end $$;

create or replace function public.notify_other_team_result_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_competition_name text; v_url text;
begin
 if new.home_score is not null and new.away_score is not null and not new.home_is_own_team and not new.away_is_own_team
  and (tg_op='INSERT' or old.home_score is distinct from new.home_score or old.away_score is distinct from new.away_score) then
  select c.name into v_competition_name from public.competitions c where c.id=new.competition_id;
  v_url:=public.notification_deep_link('other_team_result',new.id,null,'Novo resultado na competição');
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  select distinct p.profile_id,'other_team_result',new.id,'Novo resultado na competição',
   coalesce(v_competition_name,'Uma competição')||': foi registado um novo resultado ('||new.home_score::text||'–'||new.away_score::text||').',
   v_url,now(),'other-team-result:'||new.id::text||':'||new.home_score::text||':'||new.away_score::text||':'||p.profile_id::text
  from public.players p join public.profiles pr on pr.id=p.profile_id
  where p.profile_id is not null and p.status::text<>'arquivada' and pr.status::text='ativo'
  on conflict(dedupe_key) do nothing;
 end if;
 return new;
end $$;

create or replace function public.notify_video_library_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_url text;
begin
 v_url:=public.notification_deep_link('video',new.id,null,new.title);
 insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
 select distinct p.profile_id,'video',new.id,'Novo vídeo na biblioteca','Foi publicado um novo vídeo: '||new.title,
  v_url,now(),'video-library:'||new.id::text||':'||p.profile_id::text
 from public.players p join public.profiles pr on pr.id=p.profile_id
 where p.profile_id is not null and p.status::text<>'arquivada' and pr.status::text='ativo'
 on conflict(dedupe_key) do nothing;
 return new;
end $$;

create or replace function public.notify_match_staff_squad_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_profile uuid; v_date date; v_url text;
begin
 select s.profile_id,m.match_date into v_profile,v_date from public.staff_members s join public.competition_matches m on m.id=new.match_id
 where s.id=new.staff_member_id and s.profile_id is not null;
 if v_profile is not null then
  v_url:=public.notification_deep_link('staff_convocation',new.match_id,null,'Convocatória Staff');
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  values(v_profile,'staff_convocation',new.match_id,'Convocatória Staff',
   'Foste incluído na equipa técnica para o jogo'||case when v_date is not null then ' · '||to_char(v_date,'DD/MM/YYYY') else '' end,
   v_url,now(),'staff-convocation:'||new.match_id::text||':'||new.staff_member_id::text||':'||now()::text)
  on conflict(dedupe_key) do nothing;
 end if;
 return new;
end $$;

create or replace function public.notify_training_session_deleted_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform public.enqueue_event_push_notifications('training',old.id,'Treino eliminado',
  'Foi eliminado o treino de '||to_char(old.session_date,'DD/MM/YYYY')||'.',null,'deleted:'||old.id::text||':'||clock_timestamp()::text);
 return old;
end $$;
drop trigger if exists training_session_push_delete on public.training_sessions;
create trigger training_session_push_delete after delete on public.training_sessions for each row execute function public.notify_training_session_deleted_push();

create or replace function public.notify_match_deleted_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform public.enqueue_event_push_notifications('match',old.id,'Jogo eliminado',
  'Foi eliminado um jogo'||case when old.match_date is not null then ' de '||to_char(old.match_date,'DD/MM/YYYY') else '' end||'.',
  null,'deleted:'||old.id::text||':'||clock_timestamp()::text);
 return old;
end $$;
drop trigger if exists competition_match_push_delete on public.competition_matches;
create trigger competition_match_push_delete after delete on public.competition_matches for each row execute function public.notify_match_deleted_push();

revoke execute on function public.notification_deep_link(text,uuid,uuid,text) from public,anon,authenticated;
