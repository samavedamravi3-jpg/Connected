import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import test from 'node:test';

// SDK contract: a consent write must keep the authenticated attempt's JWT even after the shared client changes users.
test('per-request authorization stays pinned when the shared client uses another account', async () => {
  let received: Headers | undefined;
  const client = createClient('https://example.invalid', 'public-test-key', {
    accessToken: async () => 'new-account-token',
    global: {
      fetch: async (_input, init) => {
        received = new Headers(init?.headers);
        return new Response(null, { status: 204 });
      },
    },
  });
  const { error } = await client.rpc('record_consent', {
    p_terms: 'current', p_privacy: 'current', p_adult: true,
  }).setHeader('Authorization', 'Bearer accepting-account-token');
  assert.equal(error, null);
  assert.equal(received?.get('Authorization'), 'Bearer accepting-account-token');
});
