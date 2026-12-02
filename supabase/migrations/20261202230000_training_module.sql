-- Primeira estrutura do módulo de Treinos: sessões, documento de plano e assiduidade.
create table if not exists public.training_sessions (
  id uuid primary key default gen_random_uuid(),
  session_date date not null,
  start_time time,
  duration_minutes integer check (duration_minutes is null or duration_minutes between 1 and 600),
  location text,
  session_type text not null default 'training'
    check (session_type in ('training','physical','tactical','recovery','other')),
  notes text,
  plan_document_path text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists training_sessions_date_idx
  on public.training_sessions(session_date desc, start_time desc);

create table if not exists public.training_attendance (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.training_sessions(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  status text not null default 'present'
    check (status in ('present','absent','injured','excused')),
  absence_reason text,
  rpe smallint check (rpe is null or rpe between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint training_attendance_session_player_unique unique(session_id, player_id),
  constraint training_attendance_rpe_status_check check (status = 'present' or rpe is null)
);
create index if not exists training_attendance_player_idx
  on public.training_attendance(player_id, session_id);

alter table public.training_sessions enable row level security;
alter table public.training_attendance enable row level security;
revoke all on public.training_sessions, public.training_attendance from public, anon, authenticated;
grant select, insert, update, delete on public.training_sessions, public.training_attendance to authenticated;

drop policy if exists training_sessions_read on public.training_sessions;
create policy training_sessions_read on public.training_sessions
for select to authenticated
using (public.current_user_can_read_players() or public.current_user_can_manage_players());
drop policy if exists training_sessions_manage on public.training_sessions;
create policy training_sessions_manage on public.training_sessions
for all to authenticated
using (public.current_user_can_manage_players())
with check (public.current_user_can_manage_players());

drop policy if exists training_attendance_read on public.training_attendance;
create policy training_attendance_read on public.training_attendance
for select to authenticated
using (
  public.current_user_can_read_players()
  or public.current_user_can_manage_players()
  or exists (
    select 1 from public.players p
    where p.id = player_id and p.profile_id = (select auth.uid())
  )
);
drop policy if exists training_attendance_manage on public.training_attendance;
create policy training_attendance_manage on public.training_attendance
for all to authenticated
using (public.current_user_can_manage_players())
with check (public.current_user_can_manage_players());

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'training-plans',
  'training-plans',
  false,
  15728640,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.oasis.opendocument.text',
    'image/jpeg',
    'image/png'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists training_plans_read on storage.objects;
create policy training_plans_read on storage.objects
for select to authenticated
using (
  bucket_id = 'training-plans'
  and (public.current_user_can_read_players() or public.current_user_can_manage_players())
);
drop policy if exists training_plans_insert on storage.objects;
create policy training_plans_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'training-plans'
  and public.current_user_can_manage_players()
);
drop policy if exists training_plans_update on storage.objects;
create policy training_plans_update on storage.objects
for update to authenticated
using (bucket_id = 'training-plans' and public.current_user_can_manage_players())
with check (bucket_id = 'training-plans' and public.current_user_can_manage_players());
drop policy if exists training_plans_delete on storage.objects;
create policy training_plans_delete on storage.objects
for delete to authenticated
using (bucket_id = 'training-plans' and public.current_user_can_manage_players());

comment on table public.training_sessions is 'Sessões planeadas e realizadas da equipa.';
comment on table public.training_attendance is 'Assiduidade por atleta e sessão, com motivo de ausência e RPE de 1 a 5.';
