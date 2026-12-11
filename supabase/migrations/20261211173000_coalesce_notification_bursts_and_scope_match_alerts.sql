-- Coalesce rapid profile/statistics changes and avoid overlapping match alerts
-- for fixtures that do not involve the Núcleo.
create or replace function public.notify_match_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_at timestamptz;
begin
 if not coalesce(new.home_is_own_team,false) and not coalesce(new.away_is_own_team,false) then
  return new;
 end if;
 v_at:=case when new.match_date is null then null
  else ((new.match_date+coalesce(new.kickoff_time,time '09:00')) at time zone 'Europe/Lisbon') end;
 perform public.enqueue_event_push_notifications('match',new.id,
  case when tg_op='INSERT' then 'Novo jogo agendado' else 'Jogo alterado' end,
  'Jogo da equipa · '||coalesce(to_char(new.match_date,'DD/MM/YYYY'),'Data por definir')||
   case when new.kickoff_time is not null then ' às '||left(new.kickoff_time::text,5) else '' end,
  v_at,coalesce(new.updated_at::text,new.created_at::text));
 return new;
end $$;

create or replace function public.notify_player_personal_change()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_player_id uuid; v_row jsonb; v_bucket bigint; v_event_type text; v_title text; v_dedupe_key text;
begin
 if tg_op='UPDATE' and
   (to_jsonb(old)-'updated_at'-'updated_by'-'created_at') is not distinct from
   (to_jsonb(new)-'updated_at'-'updated_by'-'created_at') then
  return new;
 end if;
 v_row:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 v_player_id:=nullif(v_row->>'player_id','')::uuid;
 if v_player_id is not null then
  v_bucket:=floor(extract(epoch from clock_timestamp())/60)::bigint;
  if tg_table_name='match_player_ratings' then
   v_event_type:='player_personal_update';
   v_title:=tg_argv[0];
   v_dedupe_key:='player-ratings:'||v_player_id::text||':'||v_bucket::text;
  else
   v_event_type:='player_profile';
   v_title:='A tua ficha foi atualizada';
   v_dedupe_key:='player-profile:'||v_player_id::text||':'||v_bucket::text;
  end if;
  perform public.enqueue_player_push_notification(v_player_id,v_event_type,v_player_id,v_title,
   case when v_event_type='player_profile' then 'Foram atualizadas informações da tua ficha de atleta.'
    else 'Foram atualizadas as tuas estatísticas individuais.' end,
   v_dedupe_key);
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

revoke execute on function public.notify_match_push() from public,anon,authenticated;
revoke execute on function public.notify_player_personal_change() from public,anon,authenticated;
revoke execute on function public.notify_player_profile_update() from public,anon,authenticated;
