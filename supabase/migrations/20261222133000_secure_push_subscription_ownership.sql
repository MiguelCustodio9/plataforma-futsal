-- A push endpoint belongs to one browser installation and one authenticated account only.
-- Keep the most recently refreshed owner before enforcing endpoint uniqueness.
delete from public.push_subscriptions older
using public.push_subscriptions newer
where older.endpoint = newer.endpoint
  and (
    older.updated_at < newer.updated_at
    or (older.updated_at = newer.updated_at and older.id < newer.id)
  );

create unique index if not exists push_subscriptions_endpoint_unique
  on public.push_subscriptions (endpoint);

-- Subscription ownership is reassigned only by the authenticated Edge Function.
drop policy if exists "Users manage own push subscriptions" on public.push_subscriptions;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant all on public.push_subscriptions to service_role;
