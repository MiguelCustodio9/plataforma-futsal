-- Remove duplicate historical entries caused by delete/recreate saves and rapid repeated updates.
with ranked_convocations as (
 select id,row_number() over(
  partition by profile_id,event_type,event_id order by created_at desc,id desc
 ) as rn
 from public.push_notifications
 where event_type in ('convocation','staff_convocation')
), ranked_bursts as (
 select id,row_number() over(
  partition by profile_id,event_type,event_id,title,body,
   date_trunc('minute',created_at),
   case when dedupe_key like '%:24h' then '24h'
        when dedupe_key like '%:2h' then '2h' else '' end
  order by created_at desc,id desc
 ) as rn
 from public.push_notifications
 where event_type not in ('convocation','staff_convocation')
)
delete from public.push_notifications n
where n.id in (select id from ranked_convocations where rn>1)
   or n.id in (select id from ranked_bursts where rn>1);

update public.push_notifications
set title=regexp_replace(title,'^Lembrete: ','Lembrete (24 horas):')
where dedupe_key like '%:24h' and title like 'Lembrete:%';
update public.push_notifications
set title=regexp_replace(title,'^Lembrete: ','Lembrete (2 horas):')
where dedupe_key like '%:2h' and title like 'Lembrete:%';

delete from public.push_notifications n
where n.sent_at is null
 and (n.dedupe_key like '%:24h' or n.dedupe_key like '%:2h')
 and ((n.event_type='training' and not exists(select 1 from public.training_sessions s where s.id=n.event_id))
   or (n.event_type='match' and not exists(select 1 from public.competition_matches m where m.id=n.event_id))
   or (n.event_type='calendar' and not exists(select 1 from public.calendar_events c where c.id=n.event_id)));
