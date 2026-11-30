/**
 * Listings stored in public.external_events (official public campus calendars, plus operator-verified entries).
 * Read through the nearby_external_events function (server-side distance filter, paged) under row level security, so
 * signed-out visitors get nothing. Never fabricates a location or a photo: no coordinates -> coordKnown=false and a
 * "Location not listed" label; no licensed image -> the neutral fallback.
 */
import type { CommunityEvent, LatLng } from '@/data/types';
import { supabase } from './supabase';

/** One row of public.nearby_external_events. */
export type ExternalEventRow = {
  id: string; source: string; source_url: string; title: string; description: string;
  starts_at: string; ends_at: string; venue_name: string | null; address: string | null;
  ev_lat: number | null; ev_lon: number | null; online: boolean; cost: string | null;
  image_url: string | null; image_credit: string | null; curated: boolean; source_label: string | null;
};

export function rowToEvent(r: ExternalEventRow, searched: LatLng): CommunityEvent {
  const hasCoord = r.ev_lat !== null && r.ev_lon !== null;
  const label = r.source_label ?? (r.curated ? 'Verified listing' : r.source);
  return {
    id: `ext-${r.id}`,
    title: r.title,
    category: /career|job|internship|employer|recruit/i.test(r.title) ? 'career' : /hack/i.test(r.title) ? 'hackathon' : 'networking',
    host: label,
    venue: r.online ? 'Online event' : [r.venue_name, r.address].filter(Boolean).join(', ') || 'Venue not listed',
    areaName: r.online ? 'Online' : hasCoord ? 'Near the venue' : 'Location not listed',
    coord: hasCoord ? { latitude: r.ev_lat!, longitude: r.ev_lon! } : searched,
    coordKnown: hasCoord,
    start: Date.parse(r.starts_at),
    end: Date.parse(r.ends_at),
    cost: r.cost ?? 'See listing',
    description: r.description || 'No description was provided in the listing.',
    isDemo: false,
    image: r.image_url ?? undefined,
    url: r.source_url,
    source: label,
    online: r.online,
  };
}

/** Upcoming live listings near a place, soonest first. Throws on a failed read so the caller can say "couldn't load" instead of "none". */
export async function fetchExternalEvents(center: LatLng, radiusMi: number): Promise<{ events: CommunityEvent[]; freshAt: number | null }> {
  if (!supabase) return { events: [], freshAt: null };
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) return { events: [], freshAt: null };
  const [ev, src] = await Promise.all([
    supabase.rpc('nearby_external_events', { p_lat: center.latitude, p_lng: center.longitude, radius_mi: Math.min(radiusMi, 100), max_rows: 200, skip: 0 }),
    supabase.from('event_sources').select('last_success_at').order('last_success_at', { ascending: false, nullsFirst: false }).limit(1),
  ]);
  if (ev.error) throw new Error('external events read failed');
  const fresh = src.data?.[0]?.last_success_at;
  return { events: ((ev.data ?? []) as ExternalEventRow[]).map((r) => rowToEvent(r, center)), freshAt: fresh ? Date.parse(fresh) : null };
}
