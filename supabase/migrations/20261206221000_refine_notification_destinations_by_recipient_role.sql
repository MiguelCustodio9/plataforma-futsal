-- Recipient-specific destinations: athletes see their personal training and match areas.
create or replace function public.notification_deep_link(p_event_type text,p_event_id uuid,p_player_id uuid default null,p_title text default null)
returns text language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_target_id uuid; v_tab text;
begin
 case p_event_type
  when 'training' then return '?notificationArea=Treinos&notificationTrainingId='||p_event_id::text;
  when 'match','convocation','staff_convocation' then
   if p_event_type='convocation' then return '?notificationArea=Os%20meus%20jogos&notificationMatchId='||p_event_id::text; end if;
   if p_event_type='staff_convocation' then return '?notificationArea=Jogos&notificationMatchId='||p_event_id::text; end if;
   return '?notificationArea=Jogos&notificationMatchId='||p_event_id::text;
  when 'match_statistics' then return '?notificationArea=Os%20meus%20jogos&notificationMatchId='||p_event_id::text;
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
  v_tab:=case when p_event_type='medical_record' or coalesce(p_title,'') ilike '%médic%' or coalesce(p_title,'') ilike '%lesão%' then 'medicos'
   when coalesce(p_title,'') ilike '%física%' then 'fisica' when coalesce(p_title,'') ilike '%técnica%' then 'tecnica'
   when coalesce(p_title,'') ilike '%tática%' then 'tatica' when coalesce(p_title,'') ilike '%estatística%' then 'estatisticas' else 'dados' end;
  return '?notificationArea=O%20meu%20perfil&notificationPlayerId='||p_player_id::text||'&notificationTab='||v_tab;
 end if;
 return '?notificationArea=Painel%20inicial';
end $$;

create or replace function public.enqueue_event_push_notifications(
 p_event_type text,p_event_id uuid,p_title text,p_body text,p_event_at timestamptz,p_change_token text
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
 select p.id,p_event_type,p_event_id,p_title,p_body,
  case when p.role::text='jogadora' and p_event_type='training' then '?notificationArea=Os%20meus%20treinos&notificationTrainingId='||p_event_id::text
   when p.role::text='jogadora' and p_event_type='match' then '?notificationArea=Os%20meus%20jogos&notificationMatchId='||p_event_id::text
   when p.role::text='administrador_principal' then '?notificationArea=Painel%20inicial'
   else public.notification_deep_link(p_event_type,p_event_id,null,p_title) end,
  now(),p_event_type||':'||p_event_id||':'||p.id||':immediate:'||coalesce(p_change_token,'new')
 from public.profiles p where p.status::text='ativo' on conflict(dedupe_key) do nothing;
 if p_event_at is not null then
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  select p.id,p_event_type,p_event_id,'Lembrete: '||p_title,p_body,
   case when p.role::text='jogadora' and p_event_type='training' then '?notificationArea=Os%20meus%20treinos&notificationTrainingId='||p_event_id::text
    when p.role::text='jogadora' and p_event_type='match' then '?notificationArea=Os%20meus%20jogos&notificationMatchId='||p_event_id::text
    when p.role::text='administrador_principal' then '?notificationArea=Painel%20inicial'
    else public.notification_deep_link(p_event_type,p_event_id,null,p_title) end,
   p_event_at-interval '24 hours',p_event_type||':'||p_event_id||':'||p.id||':24h'
  from public.profiles p where p.status::text='ativo' and p_event_at>now()+interval '24 hours'
  on conflict(dedupe_key) do update set scheduled_for=excluded.scheduled_for,title=excluded.title,body=excluded.body,url=excluded.url,sent_at=null;
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  select p.id,p_event_type,p_event_id,'Lembrete: '||p_title,p_body,
   case when p.role::text='jogadora' and p_event_type='training' then '?notificationArea=Os%20meus%20treinos&notificationTrainingId='||p_event_id::text
    when p.role::text='jogadora' and p_event_type='match' then '?notificationArea=Os%20meus%20jogos&notificationMatchId='||p_event_id::text
    when p.role::text='administrador_principal' then '?notificationArea=Painel%20inicial'
    else public.notification_deep_link(p_event_type,p_event_id,null,p_title) end,
   p_event_at-interval '2 hours',p_event_type||':'||p_event_id||':'||p.id||':2h'
  from public.profiles p where p.status::text='ativo' and p_event_at>now()+interval '2 hours'
  on conflict(dedupe_key) do update set scheduled_for=excluded.scheduled_for,title=excluded.title,body=excluded.body,url=excluded.url,sent_at=null;
 end if;
end $$;

create or replace function public.notify_match_statistics_completed_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_match_label text; v_url text;
begin
 if old.statistics_recorded is distinct from new.statistics_recorded and new.statistics_recorded then
  v_match_label:=case when new.match_date is null then 'O jogo' else 'O jogo de '||to_char(new.match_date,'DD/MM/YYYY') end;
  v_url:='?notificationArea=Os%20meus%20jogos&notificationMatchId='||new.id::text;
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  select distinct p.profile_id,'match_statistics',new.id,'Estatísticas do jogo disponíveis',
   v_match_label||' foi concluído e as estatísticas estão disponíveis para consulta.',v_url,now(),
   'match-statistics:'||new.id::text||':'||p.profile_id::text
  from public.match_squad ms join public.players p on p.id=ms.player_id join public.profiles pr on pr.id=p.profile_id
  where ms.match_id=new.id and ms.status='called_up' and p.profile_id is not null and pr.status::text='ativo'
  on conflict(dedupe_key) do nothing;
 end if;
 return new;
end $$;
