-- Keep trigger and event-trigger functions callable only by PostgreSQL's trigger machinery.
-- These functions are invoked by already-installed triggers, not by PostgREST RPC clients.
revoke execute on function public.enqueue_event_push_notifications(text, uuid, text, text, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.notify_calendar_event_push() from public, anon, authenticated;
revoke execute on function public.notify_match_push() from public, anon, authenticated;
revoke execute on function public.notify_match_squad_push() from public, anon, authenticated;
revoke execute on function public.notify_match_staff_squad_push() from public, anon, authenticated;
revoke execute on function public.notify_training_session_push() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
revoke execute on function public.validate_match_pavilion_club() from public, anon, authenticated;
revoke execute on function public.validate_training_pavilion_club() from public, anon, authenticated;
