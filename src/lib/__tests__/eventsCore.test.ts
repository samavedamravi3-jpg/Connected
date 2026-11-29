import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dedupeEvents, normalizeLocalist, UNCC_ORIGIN } from '../../../supabase/functions/_shared/eventsCore';

const NOW = Date.parse('2026-11-29T12:00:00-05:00');
const ev = (over: Record<string, unknown> = {}, inst: Record<string, unknown>[] = [{ event_instance: { id: 1, start: '2026-12-01T18:00:00-05:00', end: '2026-12-01T19:30:00-05:00' } }]) => ({
  event: {
    id: 9, title: 'Career Fair', status: 'live', localist_url: `${UNCC_ORIGIN}/event/career-fair`, description_text: 'Meet employers.',
    location_name: 'Popp Martin Student Union', address: '9201 University City Blvd', experience: 'inperson', free: true,
    geo: { latitude: '35.3071', longitude: '-80.7352' }, filters: {}, event_instances: inst, ...over,
  },
});
const page = (events: unknown[], next: number | null = null) => ({ events, page: { current: 1, next_page: next } });

test('maps a live in-person event with its source url, zone and venue', () => {
  const r = normalizeLocalist(page([ev()], 2), NOW)!;
  assert.equal(r.rows.length, 1);
  assert.equal(r.nextPage, 2);
  const e = r.rows[0];
  assert.equal(e.source_url, `${UNCC_ORIGIN}/event/career-fair`);
  assert.equal(e.timezone, 'America/New_York');
  assert.equal(e.starts_at, '2026-12-01T23:00:00.000Z');
  assert.equal(e.cost, 'Free');
  assert.equal(e.lat, 35.3071);
  assert.equal(e.online, false);
});

test('a malformed payload is a failed page (null), never an empty list', () => {
  assert.equal(normalizeLocalist({ events: 'nope' }, NOW), null);
  assert.equal(normalizeLocalist(null, NOW), null);
  assert.equal(normalizeLocalist('<html>', NOW), null);
});

test('skips past, private, academic-calendar, long-span, non-live and foreign-url entries', () => {
  const past = [{ event_instance: { id: 2, start: '2026-11-01T10:00:00-05:00', end: '2026-11-01T11:00:00-05:00' } }];
  const long = [{ event_instance: { id: 3, start: '2026-12-01T00:00:00-05:00', end: '2026-12-20T00:00:00-05:00' } }];
  const r = normalizeLocalist(page([
    ev({}, past), ev({ private: true }), ev({ filters: { event_types: [{ name: 'Academic Calendar' }] } }), ev({}, long),
    ev({ status: 'draft' }), ev({ localist_url: 'https://evil.example/x' }), ev({ title: '' }),
  ]), NOW)!;
  assert.equal(r.rows.length, 0);
  assert.equal(r.skipped, 7);
});

test('no coordinates stays null (no invented location) and online is only from the feed', () => {
  const r = normalizeLocalist(page([ev({ geo: { latitude: null, longitude: null }, experience: 'online' })]), NOW)!;
  assert.equal(r.rows[0].lat, null);
  assert.equal(r.rows[0].online, true);
});

test('recurring events become one row per instance with distinct ids', () => {
  const inst = [1, 2].map((n) => ({ event_instance: { id: n, start: `2026-12-0${n}T18:00:00-05:00`, end: `2026-12-0${n}T19:00:00-05:00` } }));
  const r = normalizeLocalist(page([ev({}, inst)]), NOW)!;
  assert.deepEqual(r.rows.map((x) => x.source_id), ['1', '2']);
});

test('dedupe drops the same title, start minute and venue from another source', () => {
  const [a] = normalizeLocalist(page([ev()]), NOW)!.rows;
  const b = { ...a, source: 'curated', source_id: 'x', title: 'CAREER  fair' };
  assert.equal(dedupeEvents([a, b]).length, 1);
  assert.equal(dedupeEvents([a, { ...b, venue_name: 'Elsewhere' }]).length, 2);
});

test('virtual and Online-located events are online; cancelled or postponed titles are skipped', () => {
  const r = normalizeLocalist(page([
    ev({ experience: 'virtual', geo: {} }), ev({ experience: 'inperson', location_name: 'Online', geo: {} }), ev({ title: 'Grief Group (Cancelled)' }), ev({ title: 'Mixer - POSTPONED' }),
  ]), NOW)!;
  assert.deepEqual(r.rows.map((x) => x.online), [true, true]);
  assert.equal(r.skipped, 2);
});

test('normalizeLocalist stamps the given source and timezone, and rejects another host\'s links', async () => {
  const { LOCALIST_SOURCES, normalizeLocalist } = await import('../../../supabase/functions/_shared/eventsCore');
  const ucsd = LOCALIST_SOURCES.find((s) => s.id === 'ucsd_localist')!;
  const mk = (url: string) => ({ events: [{ event: { id: 1, title: 'Talk', status: 'live', localist_url: url, filters: {}, experience: 'inperson',
    geo: { latitude: '32.88', longitude: '-117.23' }, event_instances: [{ event_instance: { id: 9, start: '2026-12-01T18:00:00-08:00', end: '2026-12-01T19:00:00-08:00' } }] } }], page: { next_page: null } });
  const ok = normalizeLocalist(mk(`${ucsd.origin}/event/talk`), Date.parse('2026-11-29T00:00:00Z'), ucsd)!;
  assert.equal(ok.rows.length, 1);
  assert.equal(ok.rows[0].source, 'ucsd_localist');
  assert.equal(ok.rows[0].timezone, 'America/Los_Angeles');
  const foreign = normalizeLocalist(mk('https://campusevents.charlotte.edu/event/talk'), Date.parse('2026-11-29T00:00:00Z'), ucsd)!;
  assert.equal(foreign.rows.length, 0);
});
