create or replace function public.update_training_session_and_renumber(
  p_session_id uuid,
  p_new_number integer,
  p_content text,
  p_session_date date,
  p_start_time time,
  p_end_time time,
  p_duration_minutes integer,
  p_location text,
  p_pavilion_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total bigint;
  v_max_number bigint;
  v_offset bigint;
  v_target_rank bigint;
begin
  if (select auth.uid()) is null or not public.current_user_can_manage_players() then
    raise exception 'Não tens permissões para editar treinos.';
  end if;

  lock table public.training_sessions in share row exclusive mode;

  if not exists (select 1 from public.training_sessions where id = p_session_id) then
    raise exception 'Treino não encontrado.';
  end if;

  if p_new_number is null or p_new_number < 1 then
    raise exception 'O número do treino tem de ser um inteiro positivo.';
  end if;

  select count(*), coalesce(max(session_number), 0)::bigint
    into v_total, v_max_number
  from public.training_sessions;

  select ranked.position
    into v_target_rank
  from (
    select id,
      row_number() over (
        order by session_number asc nulls last, session_date asc, start_time asc nulls last, id
      ) as position
    from public.training_sessions
  ) as ranked
  where ranked.id = p_session_id;

  if v_target_rank is null then
    raise exception 'Não foi possível determinar a posição do treino.';
  end if;

  if p_new_number < v_target_rank then
    raise exception 'O número escolhido é demasiado baixo para a posição deste treino. O mínimo permitido é %.', v_target_rank;
  end if;

  update public.training_sessions
     set content = p_content,
         session_date = p_session_date,
         start_time = p_start_time,
         end_time = p_end_time,
         duration_minutes = p_duration_minutes,
         location = p_location,
         pavilion_id = p_pavilion_id
   where id = p_session_id;

  v_offset := v_max_number + v_total + greatest(p_new_number, 1) + 1;

  update public.training_sessions
     set session_number = (session_number::bigint + v_offset)::integer
   where session_number is not null;

  with ranked_sessions as (
    select id,
      row_number() over (
        order by session_number::bigint - v_offset asc nulls last,
                 session_date asc,
                 start_time asc nulls last,
                 id
      ) as position
    from public.training_sessions
  )
  update public.training_sessions as sessions
     set session_number = (p_new_number::bigint + ranked_sessions.position - v_target_rank)::integer
    from ranked_sessions
   where sessions.id = ranked_sessions.id;
end;
$$;
