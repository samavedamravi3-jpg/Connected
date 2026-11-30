# Nationwide support

Connected is for the whole United States. Nothing assumes a city.

## How location works
- Nearby uses **the area the member chose** (a saved city, or GPS). No saved area and no GPS = "Choose your area"; we never fall back to Charlotte.
- Picker: every state + DC (`src/data/usPlaces.ts`, includes AK and HI), plus the phone's geocoder for any other place. Works with location permission denied.
- The chosen city is saved on the phone only (`connected.area.v1`); it is city-level, never a GPS fix.
- People: `nearby_profiles(lat, lng, radius_mi, max_rows, skip)` filters with PostGIS `ST_DWithin` (index `profiles_area_geog_idx`), nearest first, max 150 per page, radius capped at 100 mi, rate limited. Hidden-location and non-discoverable members are never returned.
- Events: `nearby_external_events(p_lat, p_lng, radius_mi, max_rows, skip)`. A listing with coordinates must be within the radius. A listing with no coordinates (or online) shows only inside its source's home area (`event_sources.home_*`). Unplaced listings get no map pin, no distance and no directions.

## Event sources and coverage
Location support is nationwide. Event **coverage is not**: listings exist only for calendars that are switched on, and that is a small set.
Public Localist JSON calendars are crawled politely (1 s between pages) by `events-sync`, each with its own status row so one failing source never blocks the others.
- **On in production:** UNC Charlotte (already live before this branch).
- **Seeded OFF (`event_sources.enabled = false`), not ingested, not listed:** Stanford, University of Oregon, UT Austin, Florida State, UC San Diego. robots.txt (checked 2026-11-29) allows the API with `Crawl-Delay: 1` on all of them, but each campus's terms of use have **not** been reviewed. **Terms review (2026-11-29, lookup only; four campus pages returned 503 and need a retry):** none of the five publishes an explicit API/reuse permission. Localist's platform terms restrict automated access except where explicitly allowed and do not mention the public events API; its marketing page is not a license. Verdict for all five: **UNCLEAR, stay disabled**. Next step per school: ask its events office for written permission (University of Oregon lists uoevents@uoregon.edu; UC San Diego has a help site at calendarhelp.ucsd.edu). robots.txt is not a content license, and UNC Charlotte's own terms should get the same check. Turn one on only after permission is documented here: `update public.event_sources set enabled = true where source = '<id>';` (the next scheduled sync starts it).
- Everywhere else: no listings. The app says so and offers "Suggest a calendar" (mailto). Planned coverage is never presented as live.

## Add a source
Add an entry to `LOCALIST_SOURCES` (`supabase/functions/_shared/eventsCore.ts`: id, origin, IANA timezone, label), add a matching `event_sources` row (label, home lat/lon/radius; `enabled` defaults to false) in a migration, redeploy `events-sync`, then review the calendar's terms before enabling it.

## Not nationwide yet
- Nearby posts board is a local-only prototype (sample Charlotte neighborhoods). It is hidden outside demo builds until it has a backend.
- Meetup/Devpost demo sources are Charlotte-only and run only in demo builds near Charlotte.

## Hidden accounts: recommended wording (permissions unchanged)
Show only to the hidden member themselves, on Profile: "Your profile isn't visible to other members right now. We hide accounts that haven't finished verification or that are under review. Finish ID verification or contact connectedks@gmail.com if you think this is a mistake." Don't say which, don't mention reports or who made them.
