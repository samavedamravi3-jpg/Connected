import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOCALIST_SOURCES, UNCC_ORIGIN } from '../../../supabase/functions/_shared/eventsCore';
import { runSync, type SyncDb } from '../../../supabase/functions/_shared/eventsSync';

const NOW = new Date('2026-11-29T12:00:00-05:00');
const ev = (id: number) => ({ event: { id, title: `E${id}`, status: 'live', localist_url: `${UNCC_ORIGIN}/event/e${id}`, description_text: '', filters: {}, experience: 'inperson', geo: {},
  event_instances: [{ event_instance: { id, start: '2026-12-01T18:00:00-05:00', end: '2026-12-01T19:00:00-05:00' } }] } });
const feed = async () => ({ events: [ev(1), ev(2)], page: { next_page: null } });
const opts = { now: () => NOW, sleep: async () => {} };

function fakeDb(failAt: string[] = []) {
  const calls: string[] = [];
  const src: Record<string, unknown>[] = [];
  const step = (name: string) => async () => { calls.push(name); return { error: failAt.includes(name) ? { message: 'boom' } : null }; };
  const db: SyncDb = {
    upsertEvents: step('upsert'), cancelUnseen: step('cancel'), prune: step('prune'),
    writeSource: async (row) => { src.push(row); calls.push('source'); return { error: failAt.includes(`source${src.length}`) ? { message: 'boom' } : null }; },
  };
  return { db, calls, src };
}

test('success needs every write to succeed and records last_success_at', async () => {
  const { db, calls, src } = fakeDb();
  const r = await runSync(db, LOCALIST_SOURCES[0], feed, opts);
  assert.deepEqual(r, { status: 200, body: { ok: true, events: 2 } });
  assert.deepEqual(calls, ['upsert', 'cancel', 'prune', 'source']);
  assert.equal(src[0].last_error, null);
  assert.ok(src[0].last_success_at);
});

test('a failed cancellation is not success: error recorded, success time untouched, prune skipped', async () => {
  const { db, calls, src } = fakeDb(['cancel']);
  const r = await runSync(db, LOCALIST_SOURCES[0], feed, opts);
  assert.equal(r.status, 502);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error, 'cancel_failed');
  assert.equal(r.body.partial, true);
  assert.deepEqual(calls, ['upsert', 'cancel', 'source']);
  assert.equal(src[0].last_error, 'cancel_failed');
  assert.ok(!('last_success_at' in src[0]));
});

test('a failed prune is not success', async () => {
  const { db, src } = fakeDb(['prune']);
  const r = await runSync(db, LOCALIST_SOURCES[0], feed, opts);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error, 'prune_failed');
  assert.ok(!('last_success_at' in src[0]));
});

test('a failed upsert reports db_error and skips cancellation and pruning', async () => {
  const { db, calls } = fakeDb(['upsert']);
  const r = await runSync(db, LOCALIST_SOURCES[0], feed, opts);
  assert.equal(r.body.error, 'db_error');
  assert.equal(r.body.partial, false);
  assert.deepEqual(calls, ['upsert', 'source']);
});

test('a failed final status write is reported, not hidden', async () => {
  const { db } = fakeDb(['source1']);
  const r = await runSync(db, LOCALIST_SOURCES[0], feed, opts);
  assert.equal(r.status, 500);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error, 'status_write_failed');
});

test('a failed source fetch writes no events, and says if even the error could not be recorded', async () => {
  const { db, calls } = fakeDb(['source1']);
  const r = await runSync(db, LOCALIST_SOURCES[0], async () => ({ nope: true }), opts);
  assert.equal(r.body.error, 'source_unavailable');
  assert.equal(r.body.partial, false);
  assert.equal(r.body.status_recorded, false);
  assert.deepEqual(calls, ['source']);
});

test('an endless feed is source_incomplete, never a success', async () => {
  const { db, calls } = fakeDb();
  const r = await runSync(db, LOCALIST_SOURCES[0], async () => ({ events: [ev(1)], page: { next_page: 2 } }), opts);
  assert.equal(r.body.error, 'source_incomplete');
  assert.ok(!calls.includes('upsert'));
});
