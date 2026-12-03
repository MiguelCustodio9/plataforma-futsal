alter table public.competition_matches
  add column if not exists video_url text;

comment on column public.competition_matches.video_url is
  'Optional external video link associated with the match.';

create table if not exists public.video_library (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text null,
  source_type text not null check (source_type in ('link', 'upload')),
  video_url text null,
  storage_path text null,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint video_library_source_location_check check (
    (source_type = 'link' and video_url is not null and storage_path is null)
    or
    (source_type = 'upload' and video_url is null and storage_path is not null)
  )
);

create index if not exists video_library_created_at_idx
  on public.video_library (created_at desc);

alter table public.video_library enable row level security;

grant select, insert, delete on public.video_library to authenticated;

drop policy if exists video_library_read_team on public.video_library;
create policy video_library_read_team
  on public.video_library for select
  to authenticated
  using (public.current_user_can_read_players() or public.current_user_can_manage_players());

drop policy if exists video_library_insert_managers on public.video_library;
create policy video_library_insert_managers
  on public.video_library for insert
  to authenticated
  with check (
    public.current_user_can_manage_players()
    and created_by = (select auth.uid())
  );

drop policy if exists video_library_delete_managers on public.video_library;
create policy video_library_delete_managers
  on public.video_library for delete
  to authenticated
  using (public.current_user_can_manage_players());

insert into storage.buckets (id, name, public, file_size_limit)
values ('match-videos', 'match-videos', false, 104857600)
on conflict (id) do update
set public = false, file_size_limit = 104857600;

drop policy if exists match_videos_read_team on storage.objects;
create policy match_videos_read_team
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'match-videos'
    and (public.current_user_can_read_players() or public.current_user_can_manage_players())
  );

drop policy if exists match_videos_insert_managers on storage.objects;
create policy match_videos_insert_managers
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'match-videos'
    and public.current_user_can_manage_players()
  );

drop policy if exists match_videos_delete_managers on storage.objects;
create policy match_videos_delete_managers
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'match-videos'
    and public.current_user_can_manage_players()
  );
