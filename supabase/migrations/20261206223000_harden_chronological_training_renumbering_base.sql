-- Keep the existing sequence start (the current team sequence begins at 27),
-- while ensuring the function also works if all stored numbers are null.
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
 v_base_number:=coalesce(v_base_number,1);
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

-- Reconcile existing rows using the same ordering, without changing their base number.
update public.training_sessions set session_number=session_number
where id=(select id from public.training_sessions order by session_date asc,start_time asc nulls last,created_at asc,id asc limit 1);
