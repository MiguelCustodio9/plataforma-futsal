-- Evaluate auth.uid() once per statement rather than once per affected row.
alter policy calendar_events_insert_manager on public.calendar_events
with check (current_user_can_manage_players() and created_by = (select auth.uid()));

alter policy "Users read own push notifications" on public.push_notifications
using (profile_id = (select auth.uid()));

alter policy "Users manage own push subscriptions" on public.push_subscriptions
using (profile_id = (select auth.uid()))
with check (profile_id = (select auth.uid()));
