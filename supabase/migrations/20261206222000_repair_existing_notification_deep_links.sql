-- Repair links already stored in the notification history.
update public.push_notifications pn
set url=case
 when pn.event_type='training' and pr.role::text='jogadora' then '?notificationArea=Os%20meus%20treinos&notificationTrainingId='||pn.event_id::text
 when pn.event_type='training' then '?notificationArea=Treinos&notificationTrainingId='||pn.event_id::text
 when pn.event_type='match' and pr.role::text='jogadora' then '?notificationArea=Os%20meus%20jogos&notificationMatchId='||pn.event_id::text
 when pn.event_type='match' and pr.role::text<>'administrador_principal' then '?notificationArea=Jogos&notificationMatchId='||pn.event_id::text
 when pn.event_type='match_statistics' then '?notificationArea=Os%20meus%20jogos&notificationMatchId='||pn.event_id::text
 when pn.event_type='convocation' then '?notificationArea=Os%20meus%20jogos&notificationMatchId='||pn.event_id::text
 when pn.event_type='staff_convocation' then '?notificationArea=Jogos&notificationMatchId='||pn.event_id::text
 when pn.event_type='other_team_result' then public.notification_deep_link('other_team_result',pn.event_id,null,pn.title)
 when pn.event_type='calendar' then '?notificationArea=Calend%C3%A1rio&notificationCalendarId='||pn.event_id::text
 when pn.event_type='video' then '?notificationArea=Biblioteca%20de%20v%C3%ADdeos&notificationVideoId='||pn.event_id::text
 when pn.event_type='training_attendance' then public.notification_deep_link('training_attendance',pn.event_id,null,pn.title)
 when pn.event_type in ('player_profile','player_status','player_personal_update','evaluation_physical','evaluation_technical','evaluation_tactical','medical_record') then '?notificationArea=O%20meu%20perfil'
 else pn.url end
from public.profiles pr
where pr.id=pn.profile_id and pn.url='/' and pn.event_id is not null;
update public.push_notifications pn
set url='?notificationArea=Os%20meus%20jogos&notificationMatchId='||pn.event_id::text
where pn.url='/' and pn.event_type='match_statistics' and pn.event_id is not null;
