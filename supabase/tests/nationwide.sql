-- Nationwide discovery checks (20261130000000_nationwide_discovery). Throwaway database only.
begin;
insert into auth.users (id, aud, role, email, created_at, updated_at)
select ('00000000-0000-4000-8000-0000000001' || lpad(i::text, 2, '0'))::uuid, 'authenticated', 'authenticated', 'nw' || i || '@example.invalid', now() - interval '3 days', now()
from generate_series(1, 8) i;
-- 01 Charlotte viewer, 02 Charlotte, 03 Anchorage, 04 Honolulu, 05 Miami, 06 Seattle, 07 NYC, 08 Charlotte but not discoverable
insert into public.profiles (id, first_name, last_name, field, mode, meet_mode, availability, discoverable, share_mode, area_lat, area_lng, id_verified) values
  ('00000000-0000-4000-8000-000000000101', 'Cha', 'Viewer', 'tech', 'seeking',  'either', '{week}', true,  'area', 35.23, -80.84, true),
  ('00000000-0000-4000-8000-000000000102', 'Cha', 'Local',  'tech', 'offering', 'either', '{week}', true,  'area', 35.25, -80.80, true),
  ('00000000-0000-4000-8000-000000000103', 'Anc', 'Person', 'tech', 'offering', 'either', '{week}', true,  'area', 61.22, -149.90, true),
  ('00000000-0000-4000-8000-000000000104', 'Hon', 'Person', 'tech', 'offering', 'either', '{week}', true,  'area', 21.31, -157.86, true),
  ('00000000-0000-4000-8000-000000000105', 'Mia', 'Person', 'tech', 'offering', 'either', '{week}', true,  'area', 25.76, -80.19, true),
  ('00000000-0000-4000-8000-000000000106', 'Sea', 'Person', 'tech', 'offering', 'either', '{week}', true,  'area', 47.61, -122.33, true),
  ('00000000-0000-4000-8000-000000000107', 'Nyc', 'Person', 'tech', 'offering', 'either', '{week}', true,  'area', 40.71, -74.01, true),
  ('00000000-0000-4000-8000-000000000108', 'Cha', 'Hidden', 'tech', 'offering', 'either', '{week}', false, 'area', 35.24, -80.83, true);

insert into public.id_verifications (user_id, provider, session_id, status, livemode)
select p.id, 'stripe', 'vs_live_nw' || right(p.id::text, 3), 'verified', true from public.profiles p where p.id::text like '00000000-0000-4000-8000-000000000%' and p.id_verified;

insert into public.external_events (source, source_id, source_url, title, starts_at, ends_at, lat, lon, online) values
  ('uncc_localist',  'n1', 'https://campusevents.charlotte.edu/event/a', 'Charlotte venue known',  now() + interval '1 day', now() + interval '2 days', 35.3071, -80.7352, false),
  ('uncc_localist',  'n2', 'https://campusevents.charlotte.edu/event/b', 'Charlotte no venue',     now() + interval '1 day', now() + interval '2 days', null, null, false),
  ('uncc_localist',  'n3', 'https://campusevents.charlotte.edu/event/c', 'Charlotte online',       now() + interval '1 day', now() + interval '2 days', null, null, true),
  ('ucsd_localist',  's1', 'https://calendar.ucsd.edu/event/a',          'San Diego venue known',  now() + interval '1 day', now() + interval '2 days', 32.8811, -117.2376, false);

do $$
declare n int; first_id uuid; names text;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
  set local role authenticated;

  -- Charlotte sees only Charlotte (not Anchorage, Honolulu, Miami, Seattle, NYC) and never the non-discoverable one
  select string_agg(first_name || last_name, ',' order by distance_mi) into names from public.nearby_profiles(35.23, -80.84, 25);
  if names is distinct from 'ChaLocal' then raise exception 'nationwide: Charlotte radius 25 got %', names; end if;

  -- Each far city sees only itself, including Alaska and Hawaii
  select string_agg(first_name, ',') into names from public.nearby_profiles(61.2, -149.9, 25);   if names is distinct from 'Anc' then raise exception 'nationwide: Anchorage got %', names; end if;
  select string_agg(first_name, ',') into names from public.nearby_profiles(21.3, -157.85, 25);  if names is distinct from 'Hon' then raise exception 'nationwide: Honolulu got %', names; end if;
  select string_agg(first_name, ',') into names from public.nearby_profiles(47.6, -122.3, 25);   if names is distinct from 'Sea' then raise exception 'nationwide: Seattle got %', names; end if;
  select count(*) into n from public.nearby_profiles(40.7, -74.0, 25);                            if n <> 1 then raise exception 'nationwide: NYC got % rows', n; end if;
  -- Nowhere near anyone: an honest empty result, not Charlotte
  select count(*) into n from public.nearby_profiles(44.5, -100.3, 25);                           if n <> 0 then raise exception 'nationwide: empty plains returned % rows', n; end if;
  -- Across the antimeridian-adjacent west (Aleutians side) still works without error
  perform * from public.nearby_profiles(52.9, 172.7, 25);

  -- Radius is clamped to 100 mi (Miami is ~650 mi from Charlotte): a huge radius does not return everyone
  select count(*) into n from public.nearby_profiles(35.23, -80.84, 5000); if n <> 1 then raise exception 'nationwide: radius not clamped (% rows)', n; end if;

  -- Paging: nearest first, offset skips
  select count(*) into n from public.nearby_profiles(35.23, -80.84, 100, 1, 0); if n <> 1 then raise exception 'nationwide: max_rows ignored'; end if;
  select count(*) into n from public.nearby_profiles(35.23, -80.84, 100, 1, 1); if n <> 0 then raise exception 'nationwide: skip ignored'; end if;

  -- Bad coordinates are refused
  begin perform * from public.nearby_profiles(95, 0, 5); raise exception 'nationwide: bad lat accepted'; exception when sqlstate '22023' then null; end;

  -- Events: Charlotte sees Charlotte listings (venue known, no venue, online); San Diego listing is not "nearby"
  select string_agg(title, ',' order by title) into names from public.nearby_external_events(35.23, -80.84, 25);
  if names is distinct from 'Charlotte no venue,Charlotte online,Charlotte venue known' then raise exception 'nationwide: Charlotte events got %', names; end if;
  -- UC San Diego is seeded OFF (terms not reviewed): its listing stays hidden until a source is switched on
  select count(*) into n from public.event_sources where enabled; if n <> 1 then raise exception 'nationwide: % sources enabled by default (want only uncc)', n; end if;
  select count(*) into n from public.nearby_external_events(32.88, -117.23, 25); if n <> 0 then raise exception 'nationwide: disabled source listed % events', n; end if;
  select count(*) into n from public.external_events where source = 'ucsd_localist'; if n <> 0 then raise exception 'nationwide: direct read showed % rows of a disabled source', n; end if;
  reset role; update public.event_sources set enabled = true where source = 'ucsd_localist';
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true); set local role authenticated;
  -- San Diego sees only its own; Anchorage sees none
  select string_agg(title, ',') into names from public.nearby_external_events(32.88, -117.23, 25);
  if names is distinct from 'San Diego venue known' then raise exception 'nationwide: San Diego events got %', names; end if;
  select count(*) into n from public.nearby_external_events(61.2, -149.9, 25); if n <> 0 then raise exception 'nationwide: Anchorage saw % events', n; end if;
  -- Seattle 5 mi radius does not pull Charlotte's online/no-venue listings
  select count(*) into n from public.nearby_external_events(47.6, -122.3, 100); if n <> 0 then raise exception 'nationwide: Seattle saw % events', n; end if;
  -- 20 mi from campus with a 5 mi radius: the venue-known listing is filtered by distance; the no-venue and online ones
  -- still belong to the source's 30 mi home area. 40 mi out, none of them match.
  select string_agg(title, ',' order by title) into names from public.nearby_external_events(35.60, -80.84, 5);
  if names is distinct from 'Charlotte no venue,Charlotte online' then raise exception 'nationwide: 20 mi out got %', names; end if;
  select count(*) into n from public.nearby_external_events(35.95, -80.84, 5); if n <> 0 then raise exception 'nationwide: 40 mi out saw % events', n; end if;

  -- Signed-out / anon callers cannot use either function
  reset role; set local role anon;
  begin perform * from public.nearby_profiles(35.2, -80.8, 5); raise exception 'nationwide: anon nearby_profiles'; exception when insufficient_privilege then null; end;
  begin perform * from public.nearby_external_events(35.2, -80.8, 5); raise exception 'nationwide: anon events'; exception when insufficient_privilege then null; end;
  reset role;

  -- Members can read source label/home but not errors
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
  set local role authenticated;
  perform label, home_lat from public.event_sources;
  begin perform last_error from public.event_sources; raise exception 'nationwide: last_error readable'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'all checks passed';
end $$;
rollback;
