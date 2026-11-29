# Events: sources, sync, curated listings

## Sources
- **UNC Charlotte Events Calendar** (`uncc_localist`): the university's public Localist API, `campusevents.charlotte.edu/api/2/events`. `robots.txt` allows it with `Crawl-Delay: 1`. Read by the `events-sync` function only; no user data is sent. Listings are source-linked, in `America/New_York`, and never carry photos (not licensed to us) or invented coordinates.
- **Meetup / Devpost**: not used in production. Their public endpoints answer without a key, but Connected has no granted API access and their photos are not licensed. They stay behind `EXPO_PUBLIC_UNOFFICIAL_EVENT_SOURCES=1`. Apply for official access (Meetup Pro API / Devpost partnership) before enabling.
- **Curated listings** (clubs, local venues, anything without a feed): see below.

## Sync
`events-sync` (verify_jwt on, and it additionally requires the service-role key as the bearer) reads every page (cap 10), normalizes, deduplicates (same title + start minute + venue), upserts, marks upcoming listings that vanished from a *complete* read as `cancelled`, and prunes listings that ended over 7 days ago. A failed or partial read writes nothing to `external_events` and records `last_error` on `event_sources`; the old listings stay. The app reads only `last_success_at`.

Schedule (needs the service-role key stored once in Supabase Vault by a founder: `select vault.create_secret('<service role key>', 'service_role_key');`):
```sql
select cron.schedule('events-sync', '17 */6 * * *', $$
  select net.http_post(
    url := 'https://avfahjcgczcfyvcnhzyy.supabase.co/functions/v1/events-sync',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'))
  ) $$);
```
(requires the `pg_cron` and `pg_net` extensions). Until scheduled, run the function manually with the service-role key.

## Curated listings (authorized admin path)
Only the service role / Supabase SQL editor can write `external_events`; members cannot. A curated row must say who checked the source and when (table constraint) and needs an https source URL:
```sql
insert into public.external_events
  (source, source_id, source_url, title, description, starts_at, ends_at, venue_name, address, lat, lon, cost, curated, verified_by, verified_at)
values
  ('curated', 'club-2026-12-05-spring-kickoff', 'https://<the club or venue page>', '<exact title from the page>', '<short factual description>',
   '2026-12-05 18:00-05', '2026-12-05 20:00-05', '<venue>', '<address>', null, null, 'Free', true, '<your name>', now())
on conflict (source, source_id) do update set title = excluded.title, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
  verified_by = excluded.verified_by, verified_at = excluded.verified_at, status = 'live';
```
Rules: copy facts from the organizer's own page; never add attendee counts, reviews or partnership claims; leave `image_url` null unless the organizer licensed the image (then set `image_url` and `image_credit`); set `status = 'cancelled'` instead of deleting when an event is called off.
