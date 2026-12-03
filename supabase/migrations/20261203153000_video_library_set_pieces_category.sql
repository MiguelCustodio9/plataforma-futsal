alter table public.video_library
  drop constraint if exists video_library_category_check;

alter table public.video_library
  add constraint video_library_category_check
  check (category in ('jogo', 'treino', 'exercicio', 'analise_tatica', 'analise_individual', 'bolas_paradas', 'outro'));