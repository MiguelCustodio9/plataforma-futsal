-- Prevent duplicate notification creation on repeated saves and avoid re-sending to devices
-- that already received a notification when another device temporarily fails.
alter table public.push_notifications
  add column if not exists delivered_subscription_ids uuid[] not null default '{}'::uuid[];

create or replace function public.enqueue_event_push_notifications(
 p_event_type text,p_event_id uuid,p_title text,p_body text,p_event_at timestamptz,p_change_token text
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_url text;
begin
 v_url:=public.notification_deep_link(p_event_type,p_event_id,null,p_title);
 insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
 select p.id,p_event_type,p_event_id,p_title,p_body,v_url,now(),
  p_event_type||':'||p_event_id||':'||p.id||':immediate:'||coalesce(p_change_token,'new')
 from public.profiles p where p.status::text='ativo'
 on conflict(dedupe_key) do nothing;

 if p_event_at is null then
  delete from public.push_notifications
   where event_type=p_event_type and event_id=p_event_id and sent_at is null
    and (dedupe_key like p_event_type||':'||p_event_id||':%:24h'
      or dedupe_key like p_event_type||':'||p_event_id||':%:2h');
  return;
 end if;

 if p_event_at>now()+interval '24 hours' then
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  select p.id,p_event_type,p_event_id,'Lembrete (24 horas): '||p_title,p_body,v_url,
   p_event_at-interval '24 hours',p_event_type||':'||p_event_id||':'||p.id||':24h'
  from public.profiles p where p.status::text='ativo'
  on conflict(dedupe_key) do update
   set scheduled_for=excluded.scheduled_for,title=excluded.title,body=excluded.body,url=excluded.url
   where public.push_notifications.sent_at is null;
 else
  delete from public.push_notifications
   where event_type=p_event_type and event_id=p_event_id and sent_at is null
    and dedupe_key like p_event_type||':'||p_event_id||':%:24h';
 end if;

 if p_event_at>now()+interval '2 hours' then
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  select p.id,p_event_type,p_event_id,'Lembrete (2 horas): '||p_title,p_body,v_url,
   p_event_at-interval '2 hours',p_event_type||':'||p_event_id||':'||p.id||':2h'
  from public.profiles p where p.status::text='ativo'
  on conflict(dedupe_key) do update
   set scheduled_for=excluded.scheduled_for,title=excluded.title,body=excluded.body,url=excluded.url
   where public.push_notifications.sent_at is null;
 else
  delete from public.push_notifications
   where event_type=p_event_type and event_id=p_event_id and sent_at is null
    and dedupe_key like p_event_type||':'||p_event_id||':%:2h';
 end if;
end $$;

create or replace function public.notify_player_personal_change()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_player_id uuid; v_event_id uuid; v_row jsonb; v_bucket bigint;
begin
 if tg_op='UPDATE' and
   (to_jsonb(old)-'updated_at'-'updated_by'-'created_at') is not distinct from
   (to_jsonb(new)-'updated_at'-'updated_by'-'created_at') then
  return new;
 end if;
 v_row:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 v_player_id:=nullif(v_row->>'player_id','')::uuid;
 v_event_id:=coalesce(nullif(v_row->>'id','')::uuid,v_player_id);
 if v_player_id is not null then
  v_bucket:=floor(extract(epoch from clock_timestamp())/60)::bigint;
  perform public.enqueue_player_push_notification(v_player_id,'player_personal_update',v_event_id,tg_argv[0],
   'Foi atualizada informação individual na tua ficha da plataforma.',
   'player-personal:'||tg_table_name||':'||coalesce(v_event_id::text,v_player_id::text)||':'||v_bucket::text);
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;

create or replace function public.notify_player_profile_update()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_bucket bigint;
begin
 if (to_jsonb(old)-'updated_at'-'updated_by'-'created_at'-'status') is distinct from
    (to_jsonb(new)-'updated_at'-'updated_by'-'created_at'-'status') then
  v_bucket:=floor(extract(epoch from clock_timestamp())/60)::bigint;
  perform public.enqueue_player_push_notification(new.id,'player_profile',new.id,'A tua ficha foi atualizada',
   'Foram atualizadas informações da tua ficha de atleta.',
   'player-profile:'||new.id::text||':'||v_bucket::text);
 end if;
 return new;
end $$;

create or replace function public.notify_training_attendance_personal_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_date date; v_profile_id uuid; v_bucket bigint;
begin
 if tg_op='DELETE' then
  select session_date into v_date from public.training_sessions where id=old.session_id;
  select profile_id into v_profile_id from public.players where id=old.player_id;
  if v_profile_id is not null then
   v_bucket:=floor(extract(epoch from clock_timestamp())/60)::bigint;
   insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
   select v_profile_id,'training_attendance',old.id,'Assiduidade do treino atualizada',
    'Foi removido o teu registo de presença ou avaliação num treino'||case when v_date is not null then ' de '||to_char(v_date,'DD/MM/YYYY') else '' end||'.',
    '?notificationArea=Os%20meus%20treinos&notificationTrainingId='||old.session_id::text,now(),
    'training-attendance-delete:'||old.id::text||':'||v_bucket::text
   from public.profiles pr where pr.id=v_profile_id and pr.status::text='ativo'
   on conflict(dedupe_key) do nothing;
  end if;
  return old;
 end if;
 if tg_op='INSERT' or row(old.status,old.absence_reason,old.rpe) is distinct from row(new.status,new.absence_reason,new.rpe) then
  select session_date into v_date from public.training_sessions where id=new.session_id;
  v_bucket:=floor(extract(epoch from clock_timestamp())/60)::bigint;
  perform public.enqueue_player_push_notification(new.player_id,'training_attendance',new.id,'Assiduidade do treino atualizada',
   'Foi atualizada a tua presença ou avaliação num treino'||case when v_date is not null then ' de '||to_char(v_date,'DD/MM/YYYY') else '' end||'.',
   'training-attendance:'||new.id::text||':'||v_bucket::text);
 end if;
 return new;
end $$;

create or replace function public.notify_match_squad_personal_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_date date; v_title text; v_body text;
begin
 if tg_op='DELETE' then
  perform public.enqueue_player_push_notification(old.player_id,'convocation',old.match_id,'Convocatória atualizada',
   'O teu registo na convocatória foi removido.',
   'convocation-delete:'||old.match_id::text||':'||old.player_id::text);
  return old;
 end if;
 if tg_op='INSERT' or row(old.status,old.shirt_number,old.leadership_role) is distinct from row(new.status,new.shirt_number,new.leadership_role) then
  select match_date into v_date from public.competition_matches where id=new.match_id;
  v_title:=case new.status when 'called_up' then 'Foste convocada' when 'not_called_up' then 'Estado da convocatória atualizado' else 'Convocatória atualizada' end;
  v_body:=case new.status when 'called_up' then 'Foste incluída na convocatória'||case when v_date is not null then ' de '||to_char(v_date,'DD/MM/YYYY') else '' end||'.' else 'O teu estado ou dados na convocatória foram atualizados.' end;
  perform public.enqueue_player_push_notification(new.player_id,'convocation',new.match_id,v_title,v_body,
   'convocation-update:'||new.match_id::text||':'||new.player_id::text||':'||coalesce(new.status,'')||':'||coalesce(new.shirt_number::text,'')||':'||coalesce(new.leadership_role,''));
 end if;
 return new;
end $$;

create or replace function public.notify_match_staff_squad_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_profile uuid; v_date date; v_url text;
begin
 select s.profile_id,m.match_date into v_profile,v_date
 from public.staff_members s join public.competition_matches m on m.id=new.match_id
 where s.id=new.staff_member_id and s.profile_id is not null;
 if v_profile is not null then
  v_url:=public.notification_deep_link('staff_convocation',new.match_id,null,'Convocatória Staff');
  insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
  values(v_profile,'staff_convocation',new.match_id,'Convocatória Staff',
   'Foste incluído na equipa técnica para o jogo'||case when v_date is not null then ' · '||to_char(v_date,'DD/MM/YYYY') else '' end||'.',
   v_url,now(),'staff-convocation:'||new.match_id::text||':'||new.staff_member_id::text)
  on conflict(dedupe_key) do nothing;
 end if;
 return new;
end $$;

revoke execute on function public.enqueue_event_push_notifications(text,uuid,text,text,timestamptz,text) from public,anon,authenticated;
revoke execute on function public.notify_player_personal_change() from public,anon,authenticated;
revoke execute on function public.notify_player_profile_update() from public,anon,authenticated;
revoke execute on function public.notify_training_attendance_personal_push() from public,anon,authenticated;
revoke execute on function public.notify_match_squad_personal_push() from public,anon,authenticated;
revoke execute on function public.notify_match_staff_squad_push() from public,anon,authenticated;
