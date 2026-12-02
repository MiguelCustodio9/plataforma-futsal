-- Remove a avaliação individual pós-jogo, já retirada da interface e da lógica da plataforma.
-- A avaliação física e a avaliação técnica do perfil da atleta são independentes e mantêm-se.
drop table if exists public.match_player_evaluations cascade;
