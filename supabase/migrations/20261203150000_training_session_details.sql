-- Novos campos e identificação sequencial dos treinos.
alter table public.training_sessions
  add column if not exists session_number integer,
  add column if not exists content text,
  add column if not exists end_time time;

create unique index if not exists training_sessions_session_number_unique
  on public.training_sessions(session_number)
  where session_number is not null;

alter table public.training_sessions
  drop constraint if exists training_sessions_valid_time_range;

alter table public.training_sessions
  add constraint training_sessions_valid_time_range
  check (
    start_time is null
    or end_time is null
    or end_time > start_time
  );

comment on column public.training_sessions.session_number is
  'Número sequencial apresentado no planeamento dos treinos.';
comment on column public.training_sessions.content is
  'Descrição dos conteúdos e exercícios planeados para o treino.';
comment on column public.training_sessions.end_time is
  'Hora prevista para terminar o treino; a duração é calculada a partir das horas de início e fim.';
