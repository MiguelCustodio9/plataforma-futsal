-- Correct previously queued event links that were created before recipient-role routing.
update public.push_notifications pn
set url=case
 when pn.event_type='match' and pr.role::text='jogadora' then '?notificationArea=Os%20meus%20jogos&notificationMatchId='||pn.event_id::text
 when pn.event_type='match' and pr.role::text='administrador_principal' then '?notificationArea=Painel%20inicial'
 when pn.event_type='calendar' and pr.role::text='administrador_principal' then '?notificationArea=Painel%20inicial'
 else pn.url end
from public.profiles pr
where pr.id=pn.profile_id and pn.event_id is not null
 and ((pn.event_type='match' and pr.role::text in ('jogadora','administrador_principal'))
   or (pn.event_type='calendar' and pr.role::text='administrador_principal'));
