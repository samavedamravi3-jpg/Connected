set local lock_timeout = '5s'; -- fail fast rather than queue behind a long query on a live database
-- Nationwide discovery. (1) nearby_profiles: PostGIS distance filter (uses profiles_area_geog_idx), ordered nearest-first,
-- paged, radius up to 100 mi. (2) event source registry: each source has a label and a home area. (3) nearby_external_events:
-- location-aware, paged event reads. Nothing here assumes a city; callers must pass the area the member chose.

-- 1) people ------------------------------------------------------------------------------------------------------
drop function if exists public.nearby_profiles(double precision, double precision, double precision);
drop function if exists public.nearby_profiles(double precision, double precision, double precision, integer, integer); -- re-runnable
create function public.nearby_profiles(
  lat double precision, lng double precision, radius_mi double precision default 25, max_rows integer default 150, skip integer default 0
)
returns table (
  id uuid, first_name text, last_name text, status text, org text, intro text, offer text, field text, mode text,
  interests text[], skills text[], languages text[], foods text[], diet text[], availability text[], meet_mode text,
  discoverable boolean, area_name text, area_lat double precision, area_lng double precision, verified boolean, id_verified boolean,
  distance_mi double precision
)
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  r double precision := least(greatest(coalesce(radius_mi, 25), 0), 100);
  n integer := least(greatest(coalesce(max_rows, 150), 1), 200);
  o integer := greatest(coalesce(skip, 0), 0);
begin
  if lat is null or lng is null or lat not between -90 and 90 or lng not between -180 and 180 then
    raise exception 'invalid coordinates' using errcode = '22023';
  end if;
  perform public.nearby_profiles_rate();
  return query
  select q.id, q.first_name, q.last_name, q.status, q.org, q.intro, q.offer, q.field, q.mode,
         q.interests, q.skills, q.languages, q.foods, q.diet, q.availability, q.meet_mode,
         q.discoverable, q.area_name, q.area_lat, q.area_lng, q.verified, q.id_verified, q.d
  from (
    select p.id, p.first_name, p.last_name, p.status, p.org, p.intro, p.offer, p.field, p.mode,
           p.interests, p.skills, p.languages, p.foods, p.diet, p.availability, p.meet_mode,
           p.discoverable, p.area_name, p.area_lat, p.area_lng, p.verified, p.id_verified,
           extensions.st_distance(
             extensions.st_setsrid(extensions.st_makepoint(p.area_lng, p.area_lat), 4326)::extensions.geography,
             extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography) / 1609.344 as d
    from public.profiles p
    where p.id <> (select auth.uid())
      and p.discoverable
      and p.area_lat is not null and p.area_lng is not null
      and extensions.st_dwithin(
            extensions.st_setsrid(extensions.st_makepoint(p.area_lng, p.area_lat), 4326)::extensions.geography,
            extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography, r * 1609.344)
  ) q
  order by q.d, q.id
  limit n offset o;
end;
$$;
revoke all on function public.nearby_profiles(double precision, double precision, double precision, integer, integer) from public, anon;
grant execute on function public.nearby_profiles(double precision, double precision, double precision, integer, integer) to authenticated;

-- 2) event source registry ----------------------------------------------------------------------------------------
alter table public.event_sources add column if not exists label text;
-- Ingested and listed only while enabled. A new calendar stays off until its terms of use have been reviewed (docs/nationwide.md).
alter table public.event_sources add column if not exists enabled boolean not null default false;
alter table public.event_sources add column if not exists home_lat double precision check (home_lat between -90 and 90);
alter table public.event_sources add column if not exists home_lon double precision check (home_lon between -180 and 180);
alter table public.event_sources add column if not exists home_radius_mi double precision check (home_radius_mi between 1 and 100);
-- Members may read the label and where a source covers (never errors or counts).
grant select (source, last_success_at, label, home_lat, home_lon, home_radius_mi, enabled) on table public.event_sources to authenticated;

insert into public.event_sources (source, label, home_lat, home_lon, home_radius_mi) values
  ('uncc_localist',  'UNC Charlotte Events Calendar',   35.3071, -80.7352, 30),
  ('stanford_localist', 'Stanford Events',              37.4275, -122.1697, 30),
  ('uoregon_localist',  'University of Oregon Events',  44.0448, -123.0726, 30),
  ('utexas_localist',   'UT Austin Events',             30.2849, -97.7341, 30),
  ('fsu_localist',      'Florida State University Events', 30.4419, -84.2985, 30),
  ('ucsd_localist',     'UC San Diego Events',          32.8801, -117.2340, 30)
on conflict (source) do update set label = excluded.label, home_lat = excluded.home_lat, home_lon = excluded.home_lon, home_radius_mi = excluded.home_radius_mi;
-- Only the calendar already in production (UNC Charlotte) is on; the others are seeded off.
update public.event_sources set enabled = true where source = 'uncc_localist';
-- Direct reads (installed older builds) follow the same switch as the RPC: a disabled source's rows are invisible.
drop policy if exists external_events_read on public.external_events;
create policy external_events_read on public.external_events for select to authenticated
  using (status = 'live' and ends_at > now() and coalesce((select s.enabled from public.event_sources s where s.source = external_events.source), true));


-- 3) events near a place ------------------------------------------------------------------------------------------
create or replace function public.events_rate() returns void language plpgsql volatile security definer set search_path = '' as $$
begin perform public.rate_check('events', 120, 300, interval '1 hour'); end; $$;
revoke all on function public.events_rate() from public, anon;
grant execute on function public.events_rate() to authenticated;

-- A listing with coordinates matches when it is inside the radius. A listing without coordinates (or an online one)
-- matches only when the searcher is inside its source's home area. Runs as the caller, so RLS (live, upcoming) applies.
create or replace function public.nearby_external_events(
  p_lat double precision, p_lng double precision, radius_mi double precision default 25, max_rows integer default 200, skip integer default 0
)
returns table (
  id uuid, source text, source_url text, title text, description text, starts_at timestamptz, ends_at timestamptz,
  timezone text, venue_name text, address text, ev_lat double precision, ev_lon double precision, online boolean, cost text,
  image_url text, image_credit text, curated boolean, source_label text, distance_mi double precision
)
language plpgsql volatile security invoker set search_path = '' as $$
declare
  r double precision := least(greatest(coalesce(radius_mi, 25), 1), 100);
  n integer := least(greatest(coalesce(max_rows, 200), 1), 300);
  o integer := greatest(coalesce(skip, 0), 0);
begin
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid coordinates' using errcode = '22023';
  end if;
  perform public.events_rate();
  return query
  select e.id, e.source, e.source_url, e.title, e.description, e.starts_at, e.ends_at, e.timezone, e.venue_name, e.address,
         e.lat, e.lon, e.online, e.cost, e.image_url, e.image_credit, e.curated, s.label,
         case when e.lat is not null then extensions.st_distance(
           extensions.st_setsrid(extensions.st_makepoint(e.lon, e.lat), 4326)::extensions.geography,
           extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography) / 1609.344 end
  from public.external_events e
  left join public.event_sources s on s.source = e.source
  where e.ends_at > now()
    and (s.source is null or s.enabled)
    and (
      (e.lat is not null and e.lon is not null and extensions.st_dwithin(
        extensions.st_setsrid(extensions.st_makepoint(e.lon, e.lat), 4326)::extensions.geography,
        extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography, r * 1609.344))
      or ((e.lat is null or e.lon is null) and s.home_lat is not null and extensions.st_dwithin(
        extensions.st_setsrid(extensions.st_makepoint(s.home_lon, s.home_lat), 4326)::extensions.geography,
        extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography, s.home_radius_mi * 1609.344))
    )
  order by e.starts_at, e.id
  limit n offset o;
end; $$;
revoke all on function public.nearby_external_events(double precision, double precision, double precision, integer, integer) from public, anon;
grant execute on function public.nearby_external_events(double precision, double precision, double precision, integer, integer) to authenticated;
