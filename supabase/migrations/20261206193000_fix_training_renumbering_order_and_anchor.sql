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
  v_target_rank bigint;
  v_last_number bigint;
begin
  if (select auth.uid()) is null or not public.current_user_can_manage_players() then
    raise exception 'Não tens permissões para editar treinos.';
  end if;

  lock table public.training_sessions in share row exclusive mode;

  if not exists (
    select 1 from public.training_sessions where id = p_session_id
  ) then
    raise exception 'Treino não encontrado.';
  end if;

  if p_new_number is null or p_new_number < 1 then
    raise exception 'O número do treino tem de ser um inteiro positivo.';
  end if;

  select count(*) into v_total
  from public.training_sessions;

  select ranked.position into v_target_rank
  from (
    select id,
           row_number() over (
             order by session_number asc nulls last, id
           ) as position
    from public.training_sessions
  ) as ranked
  where ranked.id = p_session_id;

  if v_target_rank is null then
    raise exception 'Não foi possível determinar a posição atual do treino.';
  end if;

  if p_new_number < v_target_rank then
    raise exception 'O número escolhido faria a sequência começar abaixo de 1. O mínimo permitido para este treino é %.', v_target_rank;
  end if;

  v_last_number := p_new_number::bigint + v_total - v_target_rank;
  if v_last_number > 2147483647 then
    raise exception 'O número escolhido é demasiado elevado para a sequência de treinos.';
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

  update public.training_sessions as sessions
     set session_number = -ranked.position::integer
    from (
      select id,
             row_number() over (
               order by session_number asc nulls last, id
             ) as position
      from public.training_sessions
    ) as ranked
   where sessions.id = ranked.id;

  update public.training_sessions
     set session_number = (
       p_new_number::bigint + (-session_number::bigint) - v_target_rank
     )::integer;
end;
$$;
