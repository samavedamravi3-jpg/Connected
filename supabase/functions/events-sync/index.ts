// Edge function: refresh external_events from UNC Charlotte's calendar feed. Called on a schedule (see docs/events.md)
// with the service-role key as the bearer; anything else is refused. Deploy: supabase functions deploy events-sync (verify_jwt = true).
// A failed or partial fetch keeps the old rows (never wipes the list) and records the error on event_sources.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { dedupeEvents, normalizeLocalist, UNCC_ORIGIN, UNCC_SOURCE, type ExternalEventRow } from '../_shared/eventsCore.ts';

const json = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const MAX_PAGES = 10;
const DAYS = 60;
const UA = 'Connected-event-sync/1.0 (connectedks@gmail.com)';

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length || !b) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!sameSecret((req.headers.get('Authorization') ?? '').replace(/^Bearer /i, ''), key)) return json(401, { error: 'unauthorized' });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, key, { auth: { persistSession: false } });
  const started = new Date();
  const fail = async (error: string) => {
    await db.from('event_sources').upsert({ source: UNCC_SOURCE, last_attempt_at: started.toISOString(), last_error: error });
    return json(502, { error });
  };

  const rows: ExternalEventRow[] = [];
  let page = 1;
  for (let n = 0; n < MAX_PAGES && page; n++) {
    let body: unknown = null;
    try {
      const res = await fetch(`${UNCC_ORIGIN}/api/2/events?days=${DAYS}&pp=100&page=${page}`, { headers: { 'User-Agent': UA } });
      body = res.ok ? await res.json() : null;
    } catch { /* leaves body null */ }
    const parsed = normalizeLocalist(body, Date.now());
    if (!parsed) return fail('source_unavailable'); // keep what we have; do not mark anything cancelled on a partial read
    rows.push(...parsed.rows);
    page = parsed.nextPage ?? 0;
    if (page) await new Promise((r) => setTimeout(r, 1100)); // robots.txt: Crawl-Delay 1
  }
  if (page) return fail('source_incomplete');

  const unique = dedupeEvents(rows);
  const stamp = started.toISOString();
  for (let i = 0; i < unique.length; i += 200) {
    const { error } = await db.from('external_events').upsert(
      unique.slice(i, i + 200).map((r) => ({ ...r, status: 'live', last_seen_at: stamp })),
      { onConflict: 'source,source_id' },
    );
    if (error) return fail('db_error');
  }
  // Upcoming listings that vanished from a complete read were removed or cancelled at the source; old ones are just pruned.
  await db.from('external_events').update({ status: 'cancelled' }).eq('source', UNCC_SOURCE).eq('curated', false).lt('last_seen_at', stamp).gt('ends_at', stamp);
  await db.from('external_events').delete().lt('ends_at', new Date(Date.now() - 7 * 86_400_000).toISOString());
  await db.from('event_sources').upsert({ source: UNCC_SOURCE, last_attempt_at: stamp, last_success_at: new Date().toISOString(), last_error: null, last_count: unique.length });
  return json(200, { ok: true, events: unique.length });
});
