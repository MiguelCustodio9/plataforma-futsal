-- Permite guardar os indicadores físicos e táticos específicos de guarda-redes.
alter table public.player_physical_evaluations
  drop constraint if exists player_physical_evaluations_category_check;
alter table public.player_physical_evaluations
  add constraint player_physical_evaluations_category_check
  check (category in (
    'Velocidade e aceleração',
    'Agilidade e mudanças de direção',
    'Força e potência',
    'Resistência física',
    'Mobilidade e equilíbrio',
    'Velocidade de reação',
    'Agilidade',
    'Explosividade',
    'Flexibilidade',
    'Mobilidade articular',
    'Coordenação motora',
    'Equilíbrio e estabilidade',
    'Resistência específica'
  ));

alter table public.player_tactical_evaluations
  drop constraint if exists player_tactical_evaluations_item_name_check;
alter table public.player_tactical_evaluations
  add constraint player_tactical_evaluations_item_name_check
  check (item_name in (
    'Inteligência tática',
    'Posicionamento defensivo',
    'Posicionamento ofensivo',
    'Modelo de jogo',
    'Entradas de fixo e ala',
    'Tabelas',
    'Paralelas',
    'Jogo de pivot',
    'Bolas paradas ofensivas',
    'Bolas paradas defensivas',
    'Leitura do jogo',
    'Gestão dos ângulos',
    'Leitura do 1x1',
    'Temporização',
    'Cobertura defensiva',
    'Comunicação defensiva',
    'Organização defensiva',
    'Transição ofensiva',
    'Decisão na reposição',
    'Participação no 5x4',
    'Gestão dos momentos do jogo'
  ));
