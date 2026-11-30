import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRIVATE_STORAGE_KEYS, shouldWipeLocal } from '../accountSwitch';

test('sign-out and account switch wipe local private data; first sign-in and token refresh do not', () => {
  assert.equal(shouldWipeLocal('a', null), true);
  assert.equal(shouldWipeLocal('a', undefined), true);
  assert.equal(shouldWipeLocal('a', 'b'), true);
  assert.equal(shouldWipeLocal(null, 'a'), false); // onboarding drafts survive the first sign-in
  assert.equal(shouldWipeLocal('a', 'a'), false);  // a refreshed token is the same account
  assert.equal(shouldWipeLocal(null, null), false);
});

test('every private storage key is registered once', () => {
  assert.equal(new Set(PRIVATE_STORAGE_KEYS).size, PRIVATE_STORAGE_KEYS.length);
  assert.ok(PRIVATE_STORAGE_KEYS.includes('opendoor.state.v1') && PRIVATE_STORAGE_KEYS.includes('connected.area.v1'));
});
