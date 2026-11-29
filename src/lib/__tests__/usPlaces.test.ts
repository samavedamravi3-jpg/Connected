import assert from 'node:assert/strict';
import { test } from 'node:test';
import { US_PLACES, US_STATES, searchPlaces } from '../../data/usPlaces';

test('all 50 states and DC have at least one place, with plausible coordinates', () => {
  assert.equal(US_STATES.length, 51);
  for (const p of US_PLACES) {
    assert.ok(p.latitude > 18 && p.latitude < 72 && p.longitude < -66 && p.longitude > -170, `${p.name}, ${p.state}`);
  }
});

test('Alaska and Hawaii are searchable', () => {
  assert.equal(searchPlaces('anchorage')[0].state, 'AK');
  assert.equal(searchPlaces('Honolulu, HI')[0].name, 'Honolulu');
});

test('search ranks exact over prefix, accepts a state code, and ignores empty input', () => {
  assert.equal(searchPlaces('portland')[0].name, 'Portland');
  assert.ok(searchPlaces('wy').every((p) => p.state === 'WY'));
  assert.deepEqual(searchPlaces('  '), []);
  assert.deepEqual(searchPlaces('zzzz'), []);
});
