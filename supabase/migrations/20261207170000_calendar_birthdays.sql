-- Disponibiliza apenas nome e data de nascimento para os aniversários do calendário.
-- A função respeita contas ativas e evita abrir a leitura integral das fichas das atletas.
create or replace function public.get_calendar_birthdays()
returns table (
  person_id uuid,
  display_name text,
  birth_date date,
  person_type text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.name, p.birth_date, 'player'::text
  from public.players p
  where p.birth_date is not null
    and exists (
      select 1
      from public.profiles viewer
      where viewer.id = (select auth.uid())
        and viewer.status = 'ativo'::public.account_status
    )
  union all
  select s.id, s.name, s.birth_date, 'staff'::text
  from public.staff_members s
  where s.birth_date is not null
    and exists (
      select 1
      from public.profiles viewer
      where viewer.id = (select auth.uid())
        and viewer.status = 'ativo'::public.account_status
    );
$$;

revoke all on function public.get_calendar_birthdays() from public, anon;
grant execute on function public.get_calendar_birthdays() to authenticated;

comment on function public.get_calendar_birthdays() is
  'Devolve apenas nome e data de nascimento das atletas e Staff para assinalar aniversários no calendário, sem expor as restantes informações das fichas.';
