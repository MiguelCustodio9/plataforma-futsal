-- Separate the official match result from completion of the detailed statistics record.
alter table public.competition_matches
  add column if not exists statistics_recorded boolean not null default false;

-- Preserve the completed state for historical matches that already have a detailed record.
update public.competition_matches m
set statistics_recorded = true
where m.status = 'completed'
  and (
    exists (select 1 from public.match_events e where e.match_id = m.id)
    or exists (select 1 from public.match_player_ratings r where r.match_id = m.id)
    or exists (select 1 from public.match_team_ratings t where t.match_id = m.id)
  );

comment on column public.competition_matches.statistics_recorded is
  'True only after the detailed live match record has been finalized; independent from the official match status/result.';
