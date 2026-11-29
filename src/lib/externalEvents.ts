/**
 * Listings stored in public.external_events (UNC Charlotte's official calendar feed, plus operator-verified entries).
 * Read through row level security, so signed-out visitors get nothing. Never fabricates a location or a photo:
 * no coordinates -> the Charlotte city center and an "area" label only; no licensed image -> the neutral fallback.
 */
import { CHARLOTTE_CENTER } from '@/data/options';
import type { CommunityEvent } from '@/data/types';
import { supabase } from './supabase';

export type ExternalEventRow = {
  id: string; source: string; source_url: string; title: string; description: string;
  starts_at: string; ends_at: string; venue_name: string | null; address: string | null;
  lat: number | null; lon: number | null; online: boolean; cost: string | null;
  image_url: string | null; image_credit: string | null; curated: boolean;
};

export const SOURCE_LABELS: Record<string, string> = { uncc_localist: 'UNC Charlotte Events Calendar' };

export function rowToEvent(r: ExternalEventRow): CommunityEvent {
  const hasCoord = r.lat !== null && r.lon !== null;
  return {
    id: `ext-${r.id}`,
    title: r.title,
    category: /career|job|internship|employer|recruit/i.test(r.title) ? 'career' : /hack/i.test(r.title) ? 'hackathon' : 'networking',
    host: SOURCE_LABELS[r.source] ?? (r.curated ? 'Verified listing' : r.source),
    venue: r.online ? 'Online event' : [r.venue_name, r.address].filter(Boolean).join(', ') || 'Venue not listed',
    areaName: r.online ? 'Online' : hasCoord ? 'Charlotte' : 'Location not listed',
    coord: hasCoord ? { latitude: r.lat!, longitude: r.lon! } : CHARLOTTE_CENTER,
    start: Date.parse(r.starts_at),
    end: Date.parse(r.ends_at),
    cost: r.cost ?? 'See listing',
    description: r.description || 'No description was provided in the listing.',
    isDemo: false,
    image: r.image_url ?? undefined,
    url: r.source_url,
    source: SOURCE_LABELS[r.source] ?? 'Verified listing',
    online: r.online,
  };
}

/** Upcoming live listings, soonest first. Throws on a failed read so the caller can say "couldn't load" instead of "none". */
export async function fetchExternalEvents(): Promise<{ events: CommunityEvent[]; freshAt: number | null }> {
  if (!supabase) return { events: [], freshAt: null };
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) return { events: [], freshAt: null };
  const [ev, src] = await Promise.all([
    supabase.from('external_events')
      .select('id, source, source_url, title, description, starts_at, ends_at, venue_name, address, lat, lon, online, cost, image_url, image_credit, curated')
      .gt('ends_at', new Date().toISOString()).order('starts_at').limit(300),
    supabase.from('event_sources').select('last_success_at').order('last_success_at', { ascending: false, nullsFirst: false }).limit(1),
  ]);
  if (ev.error) throw new Error('external events read failed');
  const fresh = src.data?.[0]?.last_success_at;
  return { events: (ev.data as ExternalEventRow[]).map(rowToEvent), freshAt: fresh ? Date.parse(fresh) : null };
}
