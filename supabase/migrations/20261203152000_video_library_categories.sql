alter table public.video_library
  add column if not exists category text not null default 'outro';

alter table public.video_library
  drop constraint if exists video_library_category_check;

alter table public.video_library
  add constraint video_library_category_check
  check (category in ('jogo', 'treino', 'exercicio', 'analise_tatica', 'analise_individual', 'outro'));

create index if not exists video_library_category_created_at_idx
  on public.video_library (category, created_at desc);