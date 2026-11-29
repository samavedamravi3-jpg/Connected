import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inviteMessage, PRODUCT_LINE } from '../invite';

test('uses the published https link when there is one', () => {
  assert.match(inviteMessage('https://example.com/join'), /https:\/\/example\.com\/join/);
});
test('no link configured: says so instead of inventing one; rejects non-https', () => {
  for (const u of [undefined, '', 'http://x.example', 'javascript:alert(1)']) {
    const m = inviteMessage(u);
    assert.ok(m.includes(PRODUCT_LINE));
    assert.doesNotMatch(m, /https?:\/\/|javascript/);
  }
});
