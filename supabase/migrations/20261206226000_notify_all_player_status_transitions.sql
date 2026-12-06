-- Notify on every player-status transition and avoid a duplicate generic profile notification.
create or replace function public.notify_player_status_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_status_label text;
begin
 if old.status is distinct from new.status then
  v_status_label:=case new.status::text when 'ativa' then 'ativa' when 'lesionada' then 'lesionada'
   when 'inativa' then 'inativa' when 'arquivada' then 'arquivada' else new.status::text end;
  perform public.enqueue_player_push_notification(new.id,'player_status',new.id,'Estado atualizado: '||v_status_label,
   'O teu estado na plataforma foi atualizado para '||v_status_label||'.',
   'player-status:'||new.id::text||':'||new.status::text||':'||coalesce(new.updated_at::text,now()::text));
 end if;
 return new;
end $$;

create or replace function public.notify_player_profile_update()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if (to_jsonb(old)-'updated_at'-'updated_by'-'created_at'-'status') is distinct from
    (to_jsonb(new)-'updated_at'-'updated_by'-'created_at'-'status') then
  perform public.enqueue_player_push_notification(new.id,'player_profile',new.id,'A tua ficha foi atualizada',
   'Foram atualizadas informações da tua ficha de atleta.',
   'player-profile:'||new.id::text||':'||coalesce(new.updated_at::text,now()::text));
 end if;
 return new;
end $$;
