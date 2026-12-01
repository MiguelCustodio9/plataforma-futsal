-- Dados médicos da atleta: lesões, problemas de saúde e medicação.
create table if not exists public.player_medical_records (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  record_type text not null check (record_type in ('injury','health','medication')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  details text,
  event_date date,
  start_date date,
  end_date date,
  dosage text,
  frequency text,
  is_current boolean not null default false,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint player_medical_records_dates_check check (
    (record_type in ('injury','health') and event_date is not null and start_date is null and end_date is null and dosage is null and frequency is null and is_current = false)
    or
    (record_type = 'medication' and event_date is null and start_date is not null and (end_date is null or end_date >= start_date))
  )
);
create index if not exists player_medical_records_player_type_date_idx
  on public.player_medical_records (player_id, record_type, event_date desc, start_date desc);
create index if not exists player_medical_records_player_created_idx
  on public.player_medical_records (player_id, created_at desc);

alter table public.player_medical_records enable row level security;
revoke all on table public.player_medical_records from public, anon, authenticated;
grant select, insert, update, delete on table public.player_medical_records to authenticated;

drop policy if exists "medical_records_read_staff_and_self" on public.player_medical_records;
create policy "medical_records_read_staff_and_self"
on public.player_medical_records for select to authenticated
using (
  (select public.current_user_can_read_players())
  or exists (
    select 1 from public.players p
    where p.id = player_id and p.profile_id = (select auth.uid())
  )
);

drop policy if exists "medical_records_insert_staff" on public.player_medical_records;
create policy "medical_records_insert_staff"
on public.player_medical_records for insert to authenticated
with check (
  (select public.current_user_can_manage_players())
  and created_by = (select auth.uid())
);

drop policy if exists "medical_records_update_staff" on public.player_medical_records;
create policy "medical_records_update_staff"
on public.player_medical_records for update to authenticated
using ((select public.current_user_can_manage_players()))
with check ((select public.current_user_can_manage_players()));

drop policy if exists "medical_records_delete_staff" on public.player_medical_records;
create policy "medical_records_delete_staff"
on public.player_medical_records for delete to authenticated
using ((select public.current_user_can_manage_players()));

comment on table public.player_medical_records is
  'Dados médicos confidenciais das atletas: histórico de lesões, problemas de saúde e medicação. A atleta consulta apenas os seus próprios registos; gestão reservada a utilizadores autorizados.';
