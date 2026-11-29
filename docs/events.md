# Events: sources, sync, curated listings

## Sources
- **UNC Charlotte Events Calendar** (`uncc_localist`): the university's public Localist API, `campusevents.charlotte.edu/api/2/events`. `robots.txt` allows it with `Crawl-Delay: 1`. Read by the `events-sync` function only; no user data is sent. Listings are source-linked, in `America/New_York`, and never carry photos (not licensed to us) or invented coordinates.
- **Meetup / Devpost**: not used in production. Their public endpoints answer without a key, but Connected has no granted API access and their photos are not licensed. They are off in production and preview builds; they run only in dev builds (`DEMO_ALLOWED`) or when `EXPO_PUBLIC_UNOFFICIAL_EVENT_SOURCES=1` is set. Apply for official access (Meetup Pro API / Devpost partnership) before enabling.
- **Curated listings** (clubs, local venues, anything without a feed): see below.

## Sync
`events-sync` reads every feed page (cap 10), normalizes, deduplicates (same title + start minute + venue), upserts, marks upcoming listings that vanished from a *complete* read as `cancelled`, and prunes listings that ended over 7 days ago (curated rows included: they are deleted 7 days after they end). The logic is `supabase/functions/_shared/eventsSync.ts`; the database is behind an interface so tests inject failures.

**Success means every step succeeded.** The response is `ok: true` only after fetch, upsert, cancellation, pruning and the source-status write all succeeded. Otherwise it returns `ok: false` with `error`, `stage`, `partial` and `status_recorded`, and `event_sources.last_error` records the error. `last_success_at` is only advanced on full success, so the app's "last updated" never overstates freshness.

**Writes are not one transaction.** What a failure leaves behind:
| Failure | Events table | Source status |
|---|---|---|
| Feed unreachable, malformed or over 10 pages (`source_unavailable`, `source_incomplete`) | untouched; old listings stay | `last_error` set |
| Upsert batch fails (`db_error`) | batches before it stay written; the rest are not | `last_error` set |
| Cancellation fails (`cancel_failed`) | listings refreshed, but vanished ones are still `live` until the next run | `last_error` set |
| Prune fails (`prune_failed`) | refreshed and cancelled, old rows not deleted (they are hidden from members anyway: the read policy requires `ends_at > now()`) | `last_error` set |
| Final status write fails (`status_write_failed`) | complete | stale; response says `status_recorded: false` |
If even the error write fails, the response says `status_recorded: false`; the next scheduled run retries everything (all writes are idempotent).

**Auth and schedule.** `verify_jwt` is off because the caller is `pg_cron`. The function requires an `x-sync-secret` header and checks it in the database (`events_sync_authorized`, service-role only) against the Vault secret `events_sync_secret`. That secret is a random scheduler credential: it can only run this sync, it is not the service-role key, and it was generated inside the database, never printed or committed. `pg_cron` job `events-sync` runs `select public.run_events_sync()` at minute 17 every 6 hours; `run_events_sync()` is not callable by `anon` or `authenticated`.
Rotate: `select vault.update_secret((select id from vault.secrets where name='events_sync_secret'), encode(extensions.gen_random_bytes(32),'hex'));`
Run now / inspect: `select public.run_events_sync();` then `select status_code, content from net._http_response order by id desc limit 1;`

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
