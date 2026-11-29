// The sync run itself, with the database behind a narrow interface so node tests can inject failures.
// Rule: every write result is checked. "ok" is returned only when fetch, upsert, cancellation, pruning and the
// source-status write all succeeded. Writes are NOT one transaction: after a failure, earlier writes stay (see docs/events.md).
import { dedupeEvents, normalizeLocalist, type ExternalEventRow, type LocalistSource } from './eventsCore.ts';

type R = Promise<{ error: unknown }>;
export type SyncDb = {
  upsertEvents(rows: (ExternalEventRow & { status: 'live'; last_seen_at: string })[]): R;
  /** Upcoming, non-curated listings of this source not seen since `stamp` become cancelled. */
  cancelUnseen(source: string, stamp: string): R;
  /** Delete listings that ended before `cutoff`. */
  prune(cutoff: string): R;
  writeSource(row: Record<string, unknown>): R;
};
export type SyncResult = { status: number; body: { ok: boolean; events?: number; error?: string; stage?: string; partial?: boolean; status_recorded?: boolean } };

export const MAX_PAGES = 10;
const BATCH = 200;

export async function runSync(
  db: SyncDb,
  src: LocalistSource,
  fetchPage: (page: number) => Promise<unknown>,
  o: { now: () => Date; sleep: (ms: number) => Promise<void> },
): Promise<SyncResult> {
  const started = o.now();
  const stamp = started.toISOString();
  let wroteEvents = false;
  const fail = async (error: string, stage: string): Promise<SyncResult> => {
    // Record the error but never touch last_success_at, so the app can still see when data was last fully refreshed.
    const rec = await db.writeSource({ source: src.id, last_attempt_at: stamp, last_error: error });
    return { status: 502, body: { ok: false, error, stage, partial: wroteEvents, status_recorded: !rec.error } };
  };

  const rows: ExternalEventRow[] = [];
  let page = 1;
  for (let n = 0; n < MAX_PAGES && page; n++) {
    let body: unknown = null;
    try { body = await fetchPage(page); } catch { /* body stays null */ }
    const parsed = normalizeLocalist(body, o.now().getTime(), src);
    if (!parsed) return fail('source_unavailable', 'fetch'); // nothing written to external_events yet
    rows.push(...parsed.rows);
    page = parsed.nextPage ?? 0;
    if (page) await o.sleep(1100); // robots.txt: Crawl-Delay 1
  }
  if (page) return fail('source_incomplete', 'fetch');

  const unique = dedupeEvents(rows);
  for (let i = 0; i < unique.length; i += BATCH) {
    const { error } = await db.upsertEvents(unique.slice(i, i + BATCH).map((r) => ({ ...r, status: 'live' as const, last_seen_at: stamp })));
    if (error) return fail('db_error', 'upsert'); // earlier batches stay written
    wroteEvents = true;
  }
  if ((await db.cancelUnseen(src.id, stamp)).error) return fail('cancel_failed', 'cancel');
  if ((await db.prune(new Date(o.now().getTime() - 7 * 86_400_000).toISOString())).error) return fail('prune_failed', 'prune');
  const rec = await db.writeSource({ source: src.id, last_attempt_at: stamp, last_success_at: o.now().toISOString(), last_error: null, last_count: unique.length });
  if (rec.error) return { status: 500, body: { ok: false, error: 'status_write_failed', stage: 'status', partial: true, status_recorded: false } };
  return { status: 200, body: { ok: true, events: unique.length } };
}
