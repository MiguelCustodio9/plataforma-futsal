create or replace function private.sync_calendar_birthday()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person_type text := tg_argv[0];
  v_is_current_member boolean;
begin
  if tg_op = 'DELETE' then
    delete from public.calendar_birthdays
    where person_id = old.id and person_type = v_person_type;
    return old;
  end if;

  v_is_current_member := case
    when v_person_type = 'player' then new.status::text <> 'arquivada'
    when v_person_type = 'staff' then new.status::text = 'ativo'
    else false
  end;

  if new.birth_date is null or not v_is_current_member then
    delete from public.calendar_birthdays
    where person_id = new.id and person_type = v_person_type;
  else
    insert into public.calendar_birthdays (person_id, person_type, display_name, birth_date)
    values (new.id, v_person_type, new.name, new.birth_date)
    on conflict (person_type, person_id) do update
      set display_name = excluded.display_name,
          birth_date = excluded.birth_date;
  end if;
  return new;
end;
$$;

delete from public.calendar_birthdays b
where (b.person_type = 'player' and exists (
  select 1 from public.players p where p.id = b.person_id and p.status::text = 'arquivada'
))
or (b.person_type = 'staff' and exists (
  select 1 from public.staff_members s where s.id = b.person_id and s.status::text <> 'ativo'
));

insert into public.calendar_birthdays (person_id, person_type, display_name, birth_date)
select id, 'player', name, birth_date
from public.players
where birth_date is not null and status::text <> 'arquivada'
on conflict (person_type, person_id) do update
  set display_name = excluded.display_name,
      birth_date = excluded.birth_date;

insert into public.calendar_birthdays (person_id, person_type, display_name, birth_date)
select id, 'staff', name, birth_date
from public.staff_members
where birth_date is not null and status::text = 'ativo'
on conflict (person_type, person_id) do update
  set display_name = excluded.display_name,
      birth_date = excluded.birth_date;
