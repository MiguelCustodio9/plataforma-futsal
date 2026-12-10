-- Respect manually assigned training numbers on creation.
-- Deletion and chronological edits keep their existing renumbering behaviour.
create or replace function public.renumber_training_sessions_chronologically()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_base_number integer;
  v_previous_flag text;
begin
  if current_setting('app.training_renumbering', true) = 'on' or pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;

  -- A newly created session keeps exactly the number entered in the form.
  -- The unique constraint rejects duplicates without changing other sessions.
  if tg_op = 'INSERT' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext('public.training_sessions.chronological_order'));
  lock table public.training_sessions in share row exclusive mode;

  if tg_op = 'DELETE' then
    select min(session_number) into v_base_number
    from public.training_sessions;
    v_base_number := coalesce(v_base_number, old.session_number, 1);
  else
    select min(session_number) into v_base_number
    from public.training_sessions
    where id <> new.id;
    v_base_number := coalesce(v_base_number, old.session_number, new.session_number, 1);
  end if;

  v_previous_flag := current_setting('app.training_renumbering', true);
  perform set_config('app.training_renumbering', 'on', true);

  with staged as (
    select id, row_number() over (order by id)::integer as temporary_number
    from public.training_sessions
  )
  update public.training_sessions as sessions
  set session_number = -staged.temporary_number
  from staged
  where sessions.id = staged.id
    and sessions.session_number is distinct from -staged.temporary_number;

  with ordered_sessions as (
    select id,
           row_number() over (
             order by session_date asc, start_time asc nulls last, created_at asc, id asc
           )::bigint as position
    from public.training_sessions
  )
  update public.training_sessions as sessions
  set session_number = (v_base_number::bigint + ordered_sessions.position - 1)::integer
  from ordered_sessions
  where sessions.id = ordered_sessions.id
    and sessions.session_number is distinct from
        (v_base_number::bigint + ordered_sessions.position - 1)::integer;

  perform set_config('app.training_renumbering', coalesce(v_previous_flag, 'off'), true);
  return coalesce(new, old);
end;
$$;

-- The first session is intentionally numbered 1; keep every other existing
-- session number unchanged (28 -> 1, while 29..50 remain as they are).
do $$
begin
  perform set_config('app.training_renumbering', 'on', true);
  update public.training_sessions
  set session_number = 1
  where id = '19907e53-eb5f-4d79-bf2b-320d6ff20227'
    and session_number = 28;
  perform set_config('app.training_renumbering', 'off', true);
end;
$$;
