// Pure event-ingestion logic (no Deno/Supabase imports) so node tests can drive it with sample payloads.
// Source: UNC Charlotte's public Localist calendar API (campusevents.charlotte.edu/api/2/events). robots.txt allows it
// with Crawl-Delay: 1, so the caller spaces requests by at least one second.

export type LocalistSource = { id: string; origin: string; timezone: string; label: string };
/** Public Localist calendars (JSON API, robots.txt Crawl-Delay 1). Keep in step with the event_sources seed in the nationwide migration. */
export const LOCALIST_SOURCES: LocalistSource[] = [
  { id: 'uncc_localist', origin: 'https://campusevents.charlotte.edu', timezone: 'America/New_York', label: 'UNC Charlotte Events Calendar' },
  { id: 'stanford_localist', origin: 'https://events.stanford.edu', timezone: 'America/Los_Angeles', label: 'Stanford Events' },
  { id: 'uoregon_localist', origin: 'https://calendar.uoregon.edu', timezone: 'America/Los_Angeles', label: 'University of Oregon Events' },
  { id: 'utexas_localist', origin: 'https://calendar.utexas.edu', timezone: 'America/Chicago', label: 'UT Austin Events' },
  { id: 'fsu_localist', origin: 'https://calendar.fsu.edu', timezone: 'America/New_York', label: 'Florida State University Events' },
  { id: 'ucsd_localist', origin: 'https://calendar.ucsd.edu', timezone: 'America/Los_Angeles', label: 'UC San Diego Events' },
];
export const UNCC_SOURCE = LOCALIST_SOURCES[0].id;
export const UNCC_ORIGIN = LOCALIST_SOURCES[0].origin;
export const UNCC_TZ = LOCALIST_SOURCES[0].timezone;

export type ExternalEventRow = {
  source: string;
  source_id: string;
  source_url: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  venue_name: string | null;
  address: string | null;
  lat: number | null;
  lon: number | null;
  online: boolean;
  cost: string | null;
};

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown, max: number): string | null => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : null);
const coord = (x: unknown, lim: number): number | null => {
  const n = typeof x === 'string' || typeof x === 'number' ? Number(x) : NaN;
  return Number.isFinite(n) && Math.abs(n) <= lim ? n : null;
};
const MAX_SPAN_MS = 72 * 3_600_000; // multi-week calendar entries (breaks, deadlines) are not events

/** Turn one Localist page into rows. null = the payload is not a Localist events page at all (a failed page, never "no events"). */
export function normalizeLocalist(json: unknown, nowMs: number, src: LocalistSource = LOCALIST_SOURCES[0]): { rows: ExternalEventRow[]; skipped: number; nextPage: number | null } | null {
  if (!isObj(json) || !Array.isArray(json.events)) return null;
  const rows: ExternalEventRow[] = [];
  let skipped = 0;
  for (const wrap of json.events) {
    const e = isObj(wrap) && isObj(wrap.event) ? wrap.event : null;
    const url = e ? str(e.localist_url, 500) : null;
    const title = e ? str(e.title, 200) : null;
    const types = e && isObj(e.filters) && Array.isArray(e.filters.event_types) ? e.filters.event_types : [];
    const academic = types.some((t) => isObj(t) && t.name === 'Academic Calendar');
    if (!e || !url || !url.startsWith(`${src.origin}/`) || !title || e.status !== 'live' || e.private === true || e.rejected === true || academic || /\b(cancell?ed|postponed)\b/i.test(title) || !Array.isArray(e.event_instances)) {
      skipped++;
      continue;
    }
    const geo = isObj(e.geo) ? e.geo : {};
    const lat = coord(geo.latitude, 90);
    const lon = coord(geo.longitude, 180);
    const hasCoord = lat !== null && lon !== null;
    // Localist calls remote events 'virtual'; some departments only put "Online" in the location.
    const online = e.experience === 'online' || e.experience === 'virtual' || (typeof e.location_name === 'string' && e.location_name.trim().toLowerCase() === 'online');
    for (const w of e.event_instances) {
      const i = isObj(w) && isObj(w.event_instance) ? w.event_instance : null;
      const start = i && typeof i.start === 'string' ? Date.parse(i.start) : NaN;
      const end = i && typeof i.end === 'string' ? Date.parse(i.end) : start + 2 * 3_600_000;
      if (!i || (typeof i.id !== 'number' && typeof i.id !== 'string') || !Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > MAX_SPAN_MS || end < nowMs) {
        skipped++;
        continue;
      }
      rows.push({
        source: src.id,
        source_id: String(i.id),
        source_url: url,
        title,
        description: str(e.description_text, 1200) ?? '',
        starts_at: new Date(start).toISOString(),
        ends_at: new Date(end).toISOString(),
        timezone: src.timezone,
        venue_name: str(e.location_name, 200),
        address: str(e.address, 300),
        lat: hasCoord ? lat : null,
        lon: hasCoord ? lon : null,
        online,
        cost: e.free === true ? 'Free' : str(e.ticket_cost, 80),
      });
    }
  }
  const next = isObj(json.page) && typeof json.page.next_page === 'number' ? json.page.next_page : null;
  return { rows, skipped, nextPage: next };
}

/** Same title + same start minute + same venue = one listing. Keeps the first seen (callers pass the preferred source first). */
export function dedupeEvents<T extends { title: string; starts_at: string; venue_name: string | null; source: string; source_id: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const r of rows) {
    const k = `${r.title.toLowerCase().replace(/\s+/g, ' ')}|${r.starts_at.slice(0, 16)}|${(r.venue_name ?? '').toLowerCase()}`;
    const id = `${r.source}:${r.source_id}`;
    if (seen.has(k) || seen.has(id)) continue;
    seen.add(k);
    seen.add(id);
    out.push(r);
  }
  return out;
}
