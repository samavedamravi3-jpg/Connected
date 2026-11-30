-- Checks for 20261129182510_external_events. NOT run against production. Throwaway database only:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/external_events.sql
begin;
insert into auth.users (id, aud, role, email) values ('00000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'ev-e1@example.invalid');
insert into public.external_events (source, source_id, source_url, title, starts_at, ends_at, status) values
  ('uncc_localist', 'live1', 'https://campusevents.charlotte.edu/event/a', 'Upcoming', now() + interval '1 day', now() + interval '2 days', 'live'),
  ('uncc_localist', 'past1', 'https://campusevents.charlotte.edu/event/b', 'Past', now() - interval '3 days', now() - interval '2 days', 'live'),
  ('uncc_localist', 'canc1', 'https://campusevents.charlotte.edu/event/c', 'Cancelled', now() + interval '1 day', now() + interval '2 days', 'cancelled');
insert into public.event_sources (source, last_success_at, last_error) values ('uncc_localist', now(), 'secret detail') on conflict (source) do update set last_success_at = excluded.last_success_at, last_error = excluded.last_error;

do $$
declare n int;
begin
  -- signed-in members see only upcoming, live listings
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000e1', true);
  set local role authenticated;
  select count(*) into n from public.external_events; if n <> 1 then raise exception 'events: member sees % rows, expected 1', n; end if;

  -- members cannot write at all
  begin insert into public.external_events (source, source_id, source_url, title, starts_at, ends_at) values ('x', 'x', 'https://x.example', 't', now(), now());
    raise exception 'events: member insert allowed'; exception when insufficient_privilege then null; end;
  begin update public.external_events set title = 'hacked'; raise exception 'events: member update allowed'; exception when insufficient_privilege then null; end;
  begin delete from public.external_events; raise exception 'events: member delete allowed'; exception when insufficient_privilege then null; end;

  -- source status exposes freshness only, never the error text
  select count(*) into n from public.event_sources where source = 'uncc_localist'; if n <> 1 then raise exception 'events: member cannot read source freshness'; end if;
  begin perform last_error from public.event_sources; raise exception 'events: member can read last_error'; exception when insufficient_privilege then null; end;

  -- signed out sees nothing and cannot even select
  reset role; set local role anon;
  begin perform 1 from public.external_events; raise exception 'events: anon select allowed'; exception when insufficient_privilege then null; end;
  reset role;

  -- constraints: https only, curated needs a verifier, coordinates come in pairs
  begin insert into public.external_events (source, source_id, source_url, title, starts_at, ends_at) values ('m', '1', 'http://plain.example', 't', now(), now());
    raise exception 'events: http url accepted'; exception when check_violation then null; end;
  begin insert into public.external_events (source, source_id, source_url, title, starts_at, ends_at, curated) values ('m', '2', 'https://ok.example', 't', now(), now(), true);
    raise exception 'events: unverified curated listing accepted'; exception when check_violation then null; end;
  begin insert into public.external_events (source, source_id, source_url, title, starts_at, ends_at, lat) values ('m', '3', 'https://ok.example', 't', now(), now(), 35.2);
    raise exception 'events: lone latitude accepted'; exception when check_violation then null; end;
  begin insert into public.external_events (source, source_id, source_url, title, starts_at, ends_at) values ('uncc_localist', 'live1', 'https://ok.example', 't', now(), now());
    raise exception 'events: duplicate source id accepted'; exception when unique_violation then null; end;
  raise notice 'external_events: all checks passed';
end $$;
rollback;
