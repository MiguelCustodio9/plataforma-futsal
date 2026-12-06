-- Notify players when existing physical, technical or tactical evaluations are edited.
drop trigger if exists player_physical_evaluation_personal_push_update on public.player_physical_evaluations;
create trigger player_physical_evaluation_personal_push_update after update on public.player_physical_evaluations
for each row execute function public.notify_player_personal_change('Avaliação física atualizada');

drop trigger if exists player_technical_evaluation_personal_push_update on public.player_technical_evaluations;
create trigger player_technical_evaluation_personal_push_update after update on public.player_technical_evaluations
for each row execute function public.notify_player_personal_change('Avaliação técnica atualizada');

drop trigger if exists player_tactical_evaluation_personal_push_update on public.player_tactical_evaluations;
create trigger player_tactical_evaluation_personal_push_update after update on public.player_tactical_evaluations
for each row execute function public.notify_player_personal_change('Avaliação tática atualizada');
