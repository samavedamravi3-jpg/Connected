-- Real, source-linked event listings (UNC Charlotte's calendar feed + hand-verified entries).
-- Writes happen only with the service role (the events-sync function, or an operator adding a verified listing):
-- there is no insert/update/delete policy, so no app user can add an event here.
create table if not exists public.external_events (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source ~ '^[a-z0-9_]{2,40}$'),
  source_id text not null check (length(source_id) between 1 and 200),
  source_url text not null check (source_url ~ '^https://' and length(source_url) <= 500),
  title text not null check (length(title) between 1 and 200),
  description text not null default '' check (length(description) <= 2000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null default 'America/New_York',
  venue_name text check (length(venue_name) <= 200),
  address text check (length(address) <= 300),
  lat double precision check (lat between -90 and 90),
  lon double precision check (lon between -180 and 180),
  online boolean not null default false,
  cost text check (length(cost) <= 80),
  -- Only an image we are licensed to show; null means the app shows its neutral fallback.
  image_url text check (image_url is null or image_url ~ '^https://'),
  image_credit text,
  -- A listing typed in by an operator must say who checked the source and when.
  curated boolean not null default false,
  verified_by text,
  verified_at timestamptz,
  status text not null default 'live' check (status in ('live', 'cancelled')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (source, source_id),
  check (ends_at >= starts_at),
  check ((lat is null) = (lon is null)),
  check (not curated or (verified_by is not null and verified_at is not null))
);
create index if not exists external_events_starts_idx on public.external_events (starts_at);

alter table public.external_events enable row level security;
revoke all on table public.external_events from anon, authenticated;
grant select on table public.external_events to authenticated;
drop policy if exists external_events_read on public.external_events;
create policy external_events_read on public.external_events for select to authenticated
  using (status = 'live' and ends_at > now());

-- When each source last answered, so the app can say how fresh the list is and a failing source is visible.
create table if not exists public.event_sources (
  source text primary key,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  last_count integer
);
alter table public.event_sources enable row level security;
revoke all on table public.event_sources from anon, authenticated;
grant select (source, last_success_at) on table public.event_sources to authenticated;
drop policy if exists event_sources_read on public.event_sources;
create policy event_sources_read on public.event_sources for select to authenticated using (true);
