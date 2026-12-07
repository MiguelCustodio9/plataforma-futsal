-- Mantém uma lista mínima de aniversários para o calendário.
-- Só nome e data de nascimento são expostos; as fichas completas continuam protegidas.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.calendar_birthdays (
  person_id uuid not null,
  person_type text not null check (person_type in ('player','staff')),
  display_name text not null,
  birth_date date not null,
  primary key (person_type, person_id)
);

alter table public.calendar_birthdays enable row level security;
revoke all on table public.calendar_birthdays from public, anon, authenticated;
grant select (person_id, person_type, display_name, birth_date)
  on table public.calendar_birthdays to authenticated;

drop policy if exists calendar_birthdays_read_active_accounts on public.calendar_birthdays;
create policy calendar_birthdays_read_active_accounts
on public.calendar_birthdays for select to authenticated
using (
  exists (
    select 1
    from public.profiles viewer
    where viewer.id = (select auth.uid())
      and viewer.status = 'ativo'::public.account_status
  )
);

create or replace function private.sync_calendar_birthday()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person_type text := tg_argv[0];
begin
  if tg_op = 'DELETE' then
    delete from public.calendar_birthdays
    where person_id = old.id and person_type = v_person_type;
    return old;
  end if;

  if new.birth_date is null then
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

revoke all on function private.sync_calendar_birthday() from public, anon, authenticated;

drop trigger if exists players_sync_calendar_birthday on public.players;
create trigger players_sync_calendar_birthday
after insert or update or delete on public.players
for each row execute function private.sync_calendar_birthday('player');

drop trigger if exists staff_sync_calendar_birthday on public.staff_members;
create trigger staff_sync_calendar_birthday
after insert or update or delete on public.staff_members
for each row execute function private.sync_calendar_birthday('staff');

insert into public.calendar_birthdays (person_id, person_type, display_name, birth_date)
select id, 'player', name, birth_date
from public.players
where birth_date is not null
on conflict (person_type, person_id) do update
  set display_name = excluded.display_name,
      birth_date = excluded.birth_date;

insert into public.calendar_birthdays (person_id, person_type, display_name, birth_date)
select id, 'staff', name, birth_date
from public.staff_members
where birth_date is not null
on conflict (person_type, person_id) do update
  set display_name = excluded.display_name,
      birth_date = excluded.birth_date;

comment on table public.calendar_birthdays is
  'Projeção mínima de nome e data de nascimento de atletas e Staff para o calendário; leitura apenas por contas ativas.';
