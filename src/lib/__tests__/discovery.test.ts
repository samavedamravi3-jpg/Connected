import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { nameTerms, noPeople, peopleAccess, visibility } from '../discovery';

test('search terms cannot reshape the database filter', () => {
  assert.deepEqual(nameTerms('Kartik Shinde'), ['Kartik', 'Shinde']);
  assert.deepEqual(nameTerms("O'Brien, id.eq.(1)%_*"), ["O'Brien", 'id', 'eq']);
  assert.deepEqual(nameTerms('a , %'), []);
  assert.equal(nameTerms('aa bb cc dd ee ff').length, 4);
});

test('an empty list says why: failure, signed out, unverified, setup, or truly nobody', () => {
  const ok = peopleAccess({ signedIn: true, onboarded: true, verified: true });
  assert.equal(noPeople(ok, true).title, 'Couldn’t load people');
  assert.equal(noPeople(ok, false).title, 'No matching members');
  assert.match(noPeople(peopleAccess({ signedIn: false, onboarded: true, verified: false }), false).title, /Sign in/);
  assert.match(noPeople(peopleAccess({ signedIn: true, onboarded: true, verified: false }), false).title, /Verify your ID/);
  assert.match(noPeople(peopleAccess({ signedIn: true, onboarded: false, verified: true }), false).title, /Finish setting up/);
});

test('you are only called visible when members can really find you', () => {
  const all = { backend: true, signedIn: true, restricted: false, verified: true, profileSaved: true, discoverable: true, sharingArea: true, hasArea: true };
  assert.equal(visibility(all).onMap, true);
  for (const k of Object.keys(all) as (keyof typeof all)[]) assert.equal(visibility({ ...all, [k]: k === 'restricted' }).onMap, false, k);
  assert.equal(visibility({ ...all, verified: false }).label, 'Not visible: ID check needed');
});

test('local, unsaved, unverified and discoverable profiles are told apart', () => {
  const all = { backend: true, signedIn: true, restricted: false, verified: true, profileSaved: true, discoverable: true, sharingArea: true, hasArea: true };
  // Local profiles never read as visible, whatever the switches say.
  for (const local of [{ ...all, backend: false }, { ...all, signedIn: false }]) assert.equal(visibility(local).label, 'On this phone only');
  assert.match(visibility({ ...all, backend: false }).why, /can’t create accounts/);
  assert.equal(visibility({ ...all, profileSaved: false, verified: false }).label, 'Profile not saved yet');
  assert.equal(visibility(all).label, 'Visible nearby');
});

test('profile and map show the same visibility answer, never the raw switch', () => {
  const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');
  for (const f of ['src/app/(tabs)/profile.tsx', 'src/app/(tabs)/index.tsx']) assert.match(read(f), /app\.visibility/, f);
  assert.doesNotMatch(read('src/app/(tabs)/profile.tsx'), /'Visible nearby'/);
});
