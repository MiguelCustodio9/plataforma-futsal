drop index if exists public.training_sessions_session_number_unique;
alter table public.training_sessions
  add constraint training_sessions_session_number_unique
  unique (session_number)
  deferrable initially deferred;

create or replace function public.renumber_training_sessions_chronologically()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_base_number integer; v_previous_flag text;
begin
 if current_setting('app.training_renumbering', true)='on' or pg_trigger_depth()>1 then
  return coalesce(new,old);
 end if;
 perform pg_advisory_xact_lock(hashtext('public.training_sessions.chronological_order'));
 lock table public.training_sessions in share row exclusive mode;
 if tg_op='INSERT' then
  select min(session_number) into v_base_number from public.training_sessions where id<>new.id;
  v_base_number:=coalesce(v_base_number,new.session_number,1);
 elsif tg_op='DELETE' then
  select min(session_number) into v_base_number from public.training_sessions;
  v_base_number:=coalesce(v_base_number,old.session_number,1);
 else
  select min(session_number) into v_base_number from public.training_sessions where id<>new.id;
  v_base_number:=coalesce(v_base_number,old.session_number,new.session_number,1);
 end if;
 v_previous_flag:=current_setting('app.training_renumbering',true);
 perform set_config('app.training_renumbering','on',true);
 with staged as (
  select id,row_number() over(order by id)::integer temporary_number from public.training_sessions
 )
 update public.training_sessions sessions set session_number=-staged.temporary_number
 from staged where sessions.id=staged.id and sessions.session_number is distinct from -staged.temporary_number;
 with ordered_sessions as (
  select id,row_number() over(order by session_date asc,start_time asc nulls last,created_at asc,id asc)::bigint position
  from public.training_sessions
 )
 update public.training_sessions sessions
 set session_number=(v_base_number::bigint+ordered_sessions.position-1)::integer
 from ordered_sessions where sessions.id=ordered_sessions.id
 and sessions.session_number is distinct from (v_base_number::bigint+ordered_sessions.position-1)::integer;
 perform set_config('app.training_renumbering',coalesce(v_previous_flag,'off'),true);
 return coalesce(new,old);
end $$;

create or replace function public.update_training_session_and_renumber(
 p_session_id uuid,p_new_number integer,p_content text,p_session_date date,p_start_time time,
 p_end_time time,p_duration_minutes integer,p_location text,p_pavilion_id uuid
)
returns void language plpgsql security definer set search_path='' as $$
declare v_total bigint; v_target_rank bigint; v_last_number bigint;
begin
 if (select auth.uid()) is null or not public.current_user_can_manage_players() then
  raise exception 'Não tens permissões para editar treinos.';
 end if;
 perform pg_advisory_xact_lock(hashtext('public.training_sessions.chronological_order'));
 lock table public.training_sessions in share row exclusive mode;
 if not exists(select 1 from public.training_sessions where id=p_session_id) then
  raise exception 'Treino não encontrado.';
 end if;
 if p_new_number is null or p_new_number<1 then
  raise exception 'O número do treino tem de ser um inteiro positivo.';
 end if;
 select count(*) into v_total from public.training_sessions;
 select ranked.position into v_target_rank
 from (select id,row_number() over(order by session_number asc nulls last,id) position from public.training_sessions) ranked
 where ranked.id=p_session_id;
 if v_target_rank is null then raise exception 'Não foi possível determinar a posição atual do treino.'; end if;
 if p_new_number<v_target_rank then
  raise exception 'O número escolhido faria a sequência começar abaixo de 1. O mínimo permitido para este treino é %.',v_target_rank;
 end if;
 v_last_number:=p_new_number::bigint+v_total-v_target_rank;
 if v_last_number>2147483647 then raise exception 'O número escolhido é demasiado elevado para a sequência de treinos.'; end if;
 perform set_config('app.training_renumbering','on',true);
 update public.training_sessions set content=p_content,session_date=p_session_date,start_time=p_start_time,
  end_time=p_end_time,duration_minutes=p_duration_minutes,location=p_location,pavilion_id=p_pavilion_id
 where id=p_session_id;
 with ranked as (
  select id,row_number() over(order by session_number asc nulls last,id)::integer position
  from public.training_sessions
 )
 update public.training_sessions sessions set session_number=-ranked.position
 from ranked where sessions.id=ranked.id and sessions.session_number is distinct from -ranked.position;
 update public.training_sessions
 set session_number=(p_new_number::bigint+(-session_number::bigint)-v_target_rank)::integer
 where session_number<0;
 perform set_config('app.training_renumbering','off',true);
end $$;
