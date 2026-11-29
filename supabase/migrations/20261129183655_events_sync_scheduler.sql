-- Scheduler plumbing for events-sync. The scheduler credential is a random secret in Vault (events_sync_secret, created out of band,
-- never in git). It authorizes exactly one thing: running the sync. It is not the service-role key.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.events_sync_authorized(token text) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'events_sync_secret' and decrypted_secret = token and token <> '');
$$;

create or replace function public.run_events_sync() returns bigint
language plpgsql security definer set search_path = '' as $$
declare s text; rid bigint;
begin
  select decrypted_secret into s from vault.decrypted_secrets where name = 'events_sync_secret';
  if s is null then raise exception 'events_sync_secret is not set in Vault'; end if;
  select net.http_post(
    url := 'https://avfahjcgczcfyvcnhzyy.supabase.co/functions/v1/events-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-secret', s),
    body := '{}'::jsonb, timeout_milliseconds := 60000) into rid;
  return rid;
end $$;

revoke all on function public.events_sync_authorized(text), public.run_events_sync() from public, anon, authenticated;
grant execute on function public.events_sync_authorized(text), public.run_events_sync() to service_role;

select cron.schedule('events-sync', '17 */6 * * *', 'select public.run_events_sync()');
