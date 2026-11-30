# Nationwide support

Connected is for the whole United States. Nothing assumes a city.

## How location works
- Nearby uses **the area the member chose** (a saved city, or GPS). No saved area and no GPS = "Choose your area"; we never fall back to Charlotte.
- Picker: every state + DC (`src/data/usPlaces.ts`, includes AK and HI), plus the phone's geocoder for any other place. Works with location permission denied.
- The chosen city is saved on the phone only (`connected.area.v1`); it is city-level, never a GPS fix.
- People: `nearby_profiles(lat, lng, radius_mi, max_rows, skip)` filters with PostGIS `ST_DWithin` (index `profiles_area_geog_idx`), nearest first, max 150 per page, radius capped at 100 mi, rate limited. Hidden-location and non-discoverable members are never returned.
- Events: `nearby_external_events(p_lat, p_lng, radius_mi, max_rows, skip)`. A listing with coordinates must be within the radius. A listing with no coordinates (or online) shows only inside its source's home area (`event_sources.home_*`). Unplaced listings get no map pin, no distance and no directions.

## Event sources (live) and regions
Public Localist JSON calendars, crawled politely (1 s between pages) by `events-sync`, each with its own status row so one failing source never blocks the others:
UNC Charlotte (NC), Stanford (CA), University of Oregon (OR), UT Austin (TX), Florida State (FL), UC San Diego (CA).
Everywhere else: no listings yet. The app says so and offers "Suggest a calendar" (mailto). Planned coverage is not presented as live.
Before relying on a campus calendar commercially, confirm its terms (robots.txt allows the API for the ones above; terms not individually reviewed).

## Add a source
Add an entry to `LOCALIST_SOURCES` (`supabase/functions/_shared/eventsCore.ts`: id, origin, IANA timezone, label), add a matching `event_sources` row (label, home lat/lon/radius) in a migration, redeploy `events-sync`.

## Not nationwide yet
- Nearby posts board is a local-only prototype (sample Charlotte neighborhoods). It is hidden outside demo builds until it has a backend.
- Meetup/Devpost demo sources are Charlotte-only and run only in demo builds near Charlotte.
