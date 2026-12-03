create or replace function public.delete_training_session_and_renumber(p_session_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_session_number integer;
  v_offset bigint;
begin
  lock table public.training_sessions in share row exclusive mode;

  select session_number
    into v_session_number
  from public.training_sessions
  where id = p_session_id
  for update;

  if not found then
    raise exception 'Treino não encontrado ou sem permissões para o eliminar.';
  end if;

  if v_session_number is not null then
    select coalesce(max(session_number), 0)::bigint + 1
      into v_offset
    from public.training_sessions;

    -- Move temporariamente os números seguintes para fora do intervalo atual,
    -- evitando colisões com o índice único durante a renumeração.
    update public.training_sessions
       set session_number = (session_number::bigint + v_offset)::integer
     where session_number > v_session_number;

    delete from public.training_sessions
     where id = p_session_id;

    update public.training_sessions
       set session_number = (session_number::bigint - v_offset - 1)::integer
     where session_number::bigint > v_offset;
  else
    delete from public.training_sessions
     where id = p_session_id;
  end if;
end;
$$;

revoke all on function public.delete_training_session_and_renumber(uuid) from public;
revoke all on function public.delete_training_session_and_renumber(uuid) from anon;
grant execute on function public.delete_training_session_and_renumber(uuid) to authenticated;
