-- Results for other teams are often entered before the fixture is explicitly marked completed.
-- Notify when both score fields become available or are corrected, regardless of match status.
create or replace function public.notify_other_team_result_push()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_competition_name text;
begin
  if new.home_score is not null and new.away_score is not null
     and not new.home_is_own_team and not new.away_is_own_team
     and (tg_op='INSERT' or old.home_score is distinct from new.home_score or old.away_score is distinct from new.away_score) then
    select c.name into v_competition_name from public.competitions c where c.id=new.competition_id;
    insert into public.push_notifications(profile_id,event_type,event_id,title,body,url,scheduled_for,dedupe_key)
    select distinct p.profile_id,'other_team_result',new.id,'Novo resultado na competição',
      coalesce(v_competition_name,'Uma competição')||': foi registado um novo resultado ('||new.home_score::text||'–'||new.away_score::text||').','/',now(),
      'other-team-result:'||new.id::text||':'||new.home_score::text||':'||new.away_score::text||':'||p.profile_id::text
    from public.players p join public.profiles pr on pr.id=p.profile_id
    where p.profile_id is not null and p.status::text<>'arquivada' and pr.status::text='ativo'
    on conflict(dedupe_key) do nothing;
  end if;
  return new;
end $$;
