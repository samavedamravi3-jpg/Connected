import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDemoEvents } from '../../data/demo';
import { CHARLOTTE, TOWNS, nearCharlotte, townOf } from '../../data/towns';
import { bestMatch, isProfessional, scoreEvent } from '../eventMatch';
import { builtInGuide, type GuideEvent } from '../townGuide';

const at = (latitude: number, longitude: number) => ({ coord: { latitude, longitude } });

test('events land in the right town hub', () => {
  assert.equal(townOf(at(35.2287, -80.8415)), 'uptown');
  assert.equal(townOf(at(35.1171, -80.7224)), 'matthews');
  assert.equal(townOf(at(35.4096, -80.5806)), 'concord');
  assert.equal(townOf(at(35.4303, -80.8605)), 'huntersville');
  assert.equal(townOf(at(35.3059, -80.7311)), 'university');
  assert.equal(townOf(at(35.1798, -80.6476)), 'minthill');
  assert.equal(townOf(at(35.0538, -80.8452)), 'pineville');
  assert.equal(townOf({ ...at(0, 0), online: true }), 'online');
  assert.equal(townOf({ ...at(35.2, -80.8), coordKnown: false }), null);
  assert.equal(townOf(at(40.7128, -74.006)), null); // New York
});

test('hubs only show around Charlotte', () => {
  assert.ok(nearCharlotte(CHARLOTTE));
  assert.ok(nearCharlotte({ latitude: 35.4088, longitude: -80.5795 }));
  assert.ok(!nearCharlotte({ latitude: 35.7796, longitude: -78.6382 })); // Raleigh
  assert.ok(!nearCharlotte(null));
});

test('every town has demo events to explore', () => {
  const evs = buildDemoEvents();
  for (const t of TOWNS) assert.ok(evs.some((e) => townOf(e) === t.id), `${t.name} has no demo events`);
});

const NOW = new Date(2026, 11, 2, 12).getTime(); // a Wednesday, noon
const ev = (id: string, over: Partial<GuideEvent>): GuideEvent => {
  const start = over.start ?? NOW + 864e5;
  return { id, title: id, category: 'networking', start, end: start + 36e5, cost: 'Free', venue: 'Cafe', areaName: 'Matthews', coord: { latitude: 35.11, longitude: -80.72 }, ...over };
};

test('the guide picks events for common questions', () => {
  const events = [
    ev('paid', { cost: '$10', start: NOW + 3 * 864e5 }), // Saturday
    ev('free', {}),
    ev('jobs', { category: 'career', start: NOW + 5 * 864e5 }),
    ev('tonight', { start: NOW + 6 * 36e5 }),
  ];
  const c = { town: 'Matthews', events, now: NOW };
  assert.ok(!builtInGuide('anything free?', c).ids.includes('paid'));
  assert.deepEqual(builtInGuide('what’s on this weekend?', c).ids, ['paid']);
  assert.deepEqual(builtInGuide('something tonight', c).ids, ['tonight']);
  assert.deepEqual(builtInGuide('job hunting help', c).ids, ['jobs']);
  assert.equal(builtInGuide('hi', { ...c, events: [] }).ids.length, 0);
  assert.ok(builtInGuide('closest to me', { ...c, here: { latitude: 35.11, longitude: -80.72 } }).ids.length > 0);
});


const prefs = { field: 'finance' as const, fromField: null, goals: ['advice' as const], challenges: [], interests: ['Python'], skills: [] };

test('social listings stay out; professional ones stay in', () => {
  assert.ok(!isProfessional({ title: 'Thursday Trivia Night', description: 'Pub trivia and drinks' }));
  assert.ok(!isProfessional({ title: 'Sunrise Yoga in the Park', description: 'Bring a mat' }));
  assert.ok(isProfessional({ title: 'Founders & Developers Happy Hour', description: 'Relaxed evening for people building products.' }));
  assert.ok(isProfessional({ title: 'Fintech Careers Night', description: 'Talks and Q&A' }));
  assert.ok(isProfessional({ title: 'Tech Trivia for Engineers', description: 'trivia' }));
});

test('the pick fits your field and goals', () => {
  const base = { host: 'h', description: '', start: NOW + 864e5 };
  const evs = [
    { ...base, id: 'design', title: 'Design Portfolio Night', category: 'networking' as const, field: 'design' as const },
    { ...base, id: 'fin', title: 'Fintech Careers Night', category: 'career' as const, field: 'finance' as const },
    { ...base, id: 'party', title: 'Finance Bros Party', description: 'party', category: 'networking' as const, field: 'finance' as const },
  ];
  assert.equal(bestMatch(evs, prefs, NOW)?.event.id, 'fin');
  assert.ok(scoreEvent(evs[1], prefs, NOW, 'Finance').reasons.includes('In Finance'));
  assert.equal(bestMatch([evs[0]], prefs, NOW), null);
});
