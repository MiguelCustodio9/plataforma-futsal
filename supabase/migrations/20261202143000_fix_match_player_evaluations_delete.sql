grant delete on table public.match_player_evaluations to authenticated;

drop policy if exists match_player_evaluations_manage_completed on public.match_player_evaluations;

create policy match_player_evaluations_insert_completed
on public.match_player_evaluations
for insert to authenticated
with check (
  current_user_can_manage_players()
  and exists (
    select 1 from public.competition_matches m
    where m.id = match_player_evaluations.match_id
      and m.status = 'completed'
  )
);

create policy match_player_evaluations_update_completed
on public.match_player_evaluations
for update to authenticated
using (
  current_user_can_manage_players()
  and exists (
    select 1 from public.competition_matches m
    where m.id = match_player_evaluations.match_id
      and m.status = 'completed'
  )
)
with check (
  current_user_can_manage_players()
  and exists (
    select 1 from public.competition_matches m
    where m.id = match_player_evaluations.match_id
      and m.status = 'completed'
  )
);

create policy match_player_evaluations_delete_manage
on public.match_player_evaluations
for delete to authenticated
using (current_user_can_manage_players());