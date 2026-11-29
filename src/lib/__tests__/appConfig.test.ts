import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_ALLOWED } from '../appConfig';

test('demo fixtures are off unless the build says so (node has no __DEV__ and no env flag)', () => {
  assert.equal(DEMO_ALLOWED, false);
});
