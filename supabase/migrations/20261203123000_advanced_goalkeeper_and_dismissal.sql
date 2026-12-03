alter table public.match_squad_settings
  add column if not exists advanced_goalkeeper_id uuid null
  references public.players(id) on delete set null;

comment on column public.match_squad_settings.advanced_goalkeeper_id is
  'Called-up outfield player designated as an advanced goalkeeper; while occupying GR, she keeps outfield actions and does not use goalkeeper-specific statistics.';
