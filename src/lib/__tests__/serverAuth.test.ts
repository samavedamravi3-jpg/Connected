// Assistant server authorization: verified Supabase users only, per-user budgets (server/src/auth.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeLimiter, makeVerifier } from '../../../server/src/auth';

const TOKEN = 'a'.repeat(24) + '.' + 'b'.repeat(24);
const ok = (id: string, extra = {}) => async () => new Response(JSON.stringify({ id, ...extra }), { status: 200 });

test('a valid session token resolves to its user; the key and token go to Supabase Auth only', async () => {
  let seen: { url: string; h: Record<string, string> } | null = null;
  const v = makeVerifier('https://x.supabase.co/', 'pub-key', (async (u: string, init: RequestInit) => { seen = { url: u, h: init.headers as Record<string, string> }; return new Response(JSON.stringify({ id: 'u1' })); }) as unknown as typeof fetch);
  assert.equal(await v(`Bearer ${TOKEN}`), 'u1');
  assert.equal(seen!.url, 'https://x.supabase.co/auth/v1/user');
  assert.equal(seen!.h.Authorization, `Bearer ${TOKEN}`);
});

test('missing, malformed, shared-style and rejected tokens are refused', async () => {
  const v = makeVerifier('https://x.supabase.co', 'k', (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch);
  for (const bad of [undefined, '', 'Bearer', 'Bearer short', TOKEN, `Basic ${TOKEN}`, ['Bearer ' + TOKEN]]) assert.equal(await v(bad as string), null);
  assert.equal(await v(`Bearer ${TOKEN}`), null); // Supabase said 401
});

test('anonymous sessions, a missing id, an unreachable auth service and an unset config all fail closed', async () => {
  assert.equal(await makeVerifier('https://x', 'k', ok('u', { is_anonymous: true }) as unknown as typeof fetch)(`Bearer ${TOKEN}`), null);
  assert.equal(await makeVerifier('https://x', 'k', (async () => new Response('{}')) as unknown as typeof fetch)(`Bearer ${TOKEN}`), null);
  assert.equal(await makeVerifier('https://x', 'k', (async () => { throw new Error('down'); }) as unknown as typeof fetch)(`Bearer ${TOKEN}`), null);
  assert.equal(await makeVerifier('', '', ok('u') as unknown as typeof fetch)(`Bearer ${TOKEN}`), null);
});

test('a verified token is cached for a minute, then re-checked (a revoked session stops working)', async () => {
  let calls = 0, t = 0, status = 200;
  const v = makeVerifier('https://x', 'k', (async () => { calls++; return new Response(JSON.stringify({ id: 'u1' }), { status }); }) as unknown as typeof fetch, () => t);
  assert.equal(await v(`Bearer ${TOKEN}`), 'u1'); assert.equal(await v(`Bearer ${TOKEN}`), 'u1'); assert.equal(calls, 1);
  t = 61_000; status = 401;
  assert.equal(await v(`Bearer ${TOKEN}`), null); assert.equal(calls, 2);
});

test('per-user limits: short window, daily budget, costs, and users are independent', () => {
  let t = 0;
  const lim = makeLimiter([[3, 600_000], [5, 86_400_000]], () => t);
  assert.ok(lim('a') && lim('a') && lim('a')); assert.equal(lim('a'), false);
  assert.ok(lim('b')); // another user is unaffected
  t = 700_000; assert.ok(lim('a') && lim('a')); // window slid, daily budget (5) now spent
  assert.equal(lim('a'), false);
  assert.equal(makeLimiter([[5, 1000]])('c', 6), false); // an expensive call can exceed the budget alone
});
