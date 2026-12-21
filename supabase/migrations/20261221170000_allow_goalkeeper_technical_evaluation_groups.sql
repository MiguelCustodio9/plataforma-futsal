-- Permite guardar os três domínios específicos da avaliação técnica de guarda-redes.
alter table public.player_technical_evaluations
  drop constraint if exists player_technical_evaluations_group_name_check;

alter table public.player_technical_evaluations
  add constraint player_technical_evaluations_group_name_check
  check (group_name in (
    'Fundamentos ofensivos',
    'Fundamentos defensivos',
    'Ações ofensivas',
    'Ações defensivas',
    'Controlo e técnica de baliza',
    'Situações específicas',
    'Distribuição'
  ));
