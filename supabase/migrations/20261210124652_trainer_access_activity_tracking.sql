create table if not exists public.access_activity (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null check (event_type in ('app','training','match','video')),
  content_id uuid,
  content_title text,
  created_at timestamptz not null default now()
);
create index if not exists access_activity_created_at_idx on public.access_activity (created_at desc);
create index if not exists access_activity_content_idx on public.access_activity (event_type, content_id, created_at desc);
alter table public.access_activity enable row level security;
drop policy if exists "Users register own access activity" on public.access_activity;
create policy "Users register own access activity" on public.access_activity
for insert to authenticated with check (profile_id = (select auth.uid()));
drop policy if exists "Only head coach reads access activity" on public.access_activity;
create policy "Only head coach reads access activity" on public.access_activity
for select to authenticated using (
  exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'treinador_principal' and p.status = 'ativo')
);
grant insert on public.access_activity to authenticated;
grant select on public.access_activity to authenticated;
