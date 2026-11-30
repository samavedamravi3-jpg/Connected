// Edge function: refresh external_events from each public campus calendar in LOCALIST_SOURCES (logic and failure rules: _shared/eventsSync.ts).
// Auth: verify_jwt is OFF because the caller is pg_cron, which holds a narrow scheduler secret (Vault: events_sync_secret),
// not a JWT. The secret is checked in the database (events_sync_authorized); it can do nothing except run this sync.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { LOCALIST_SOURCES } from '../_shared/eventsCore.ts';
import { runSync, type SyncDb } from '../_shared/eventsSync.ts';

const json = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const DAYS = 60;
const UA = 'Connected-event-sync/1.0 (connectedks@gmail.com)';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
  const secret = req.headers.get('x-sync-secret') ?? '';
  const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: ok, error } = secret ? await client.rpc('events_sync_authorized', { token: secret }) : { data: false, error: null };
  if (error || ok !== true) return json(401, { error: 'unauthorized' });

  const db: SyncDb = {
    upsertEvents: async (rows) => await client.from('external_events').upsert(rows, { onConflict: 'source,source_id' }),
    cancelUnseen: async (source, stamp) => await client.from('external_events').update({ status: 'cancelled' }).eq('source', source).eq('curated', false).eq('status', 'live').lt('last_seen_at', stamp).gt('ends_at', stamp),
    prune: async (cutoff) => await client.from('external_events').delete().lt('ends_at', cutoff),
    writeSource: async (row) => await client.from('event_sources').upsert(row),
  };
  const sleep = (ms: number) => new Promise((x) => setTimeout(x, ms));
  // One source failing never stops the others; each records its own status row.
  const results: Record<string, object> = {};
  let worst = 200;
  // Only calendars switched on in event_sources (terms reviewed) are fetched. Unreadable list = fetch nothing.
  const { data: on, error: listErr } = await client.from('event_sources').select('source').eq('enabled', true);
  if (listErr) return json(500, { ok: false, error: 'source list unreadable' }); // loud, so the schedule shows the failure
  const enabled = new Set((on ?? []).map((r: { source: string }) => r.source));
  for (const src of LOCALIST_SOURCES.filter((s) => enabled.has(s.id))) {
    const fetchPage = async (page: number) => {
      const res = await fetch(`${src.origin}/api/2/events?days=${DAYS}&pp=100&page=${page}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
      return res.ok ? await res.json() : null;
    };
    try {
      const r = await runSync(db, src, fetchPage, { now: () => new Date(), sleep });
      results[src.id] = r.body;
      if (r.status !== 200) worst = r.status;
    } catch {
      results[src.id] = { error: 'source failed' }; // one hung or throwing source never stops the others
      worst = 502;
    }
  }
  return json(worst, { ok: worst === 200, sources: results });
});
