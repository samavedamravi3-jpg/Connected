import assert from 'node:assert/strict';
import test from 'node:test';
import { LEGAL } from '../../legal/config';
import { authenticateWithConsent, canStartIdCheck, consentCurrent, isForeignConsent, makeConsent, saveAccountConsent, serverConsentState, type ConsentRecord, type ConsentSession } from '../consent';

test('accepting records the versions, a timestamp and the adult confirmation', () => {
  const c = makeConsent(new Date('2026-11-27T10:00:00Z'));
  assert.equal(c.termsVersion, LEGAL.versions.terms);
  assert.equal(c.privacyVersion, LEGAL.versions.privacy);
  assert.equal(c.acceptedAt, '2026-11-27T10:00:00.000Z');
  assert.equal(c.adult, true);
});

test('an older terms version is no longer current, so the user is asked again', () => {
  assert.equal(consentCurrent(makeConsent()), true);
  assert.equal(consentCurrent({ ...makeConsent(), termsVersion: '2020-01-01' }), false);
  assert.equal(consentCurrent(null), false);
});

test('the ID check opens only once THIS account has a current acceptance saved on the server', () => {
  assert.equal(canStartIdCheck('unknown'), false, 'could not check: retry, never assume yes');
  assert.equal(canStartIdCheck('no'), false);
  assert.equal(canStartIdCheck('yes'), true);
});

test('server consent row: adult AND the versions in force; older versions or a missing row mean ask again', () => {
  const row = { adult_confirmed: true, terms_version: LEGAL.versions.terms, privacy_version: LEGAL.versions.privacy };
  assert.equal(serverConsentState(row), 'yes');
  assert.equal(serverConsentState(null), 'no');
  assert.equal(serverConsentState(undefined), 'no');
  assert.equal(serverConsentState({ ...row, adult_confirmed: false }), 'no');
  assert.equal(serverConsentState({ ...row, adult_confirmed: null }), 'no');
  assert.equal(serverConsentState({ ...row, terms_version: '2020-01-01' }), 'no');
  assert.equal(serverConsentState({ ...row, privacy_version: null }), 'no');
});

test('a saved receipt belongs only to its recorded account', () => {
  const receipt = { ...makeConsent(), syncedFor: 'account-a' };
  assert.equal(isForeignConsent(receipt, 'account-b'), true);
  assert.equal(isForeignConsent(receipt, 'account-a'), false);
});

const authSession = (id: string): ConsentSession => ({ user: { id }, access_token: `test-token-for-${id}` });

test('REGRESSION: failed sign-in cannot leave an acceptance for a later different account', async () => {
  const writes: string[] = [];
  const save = async (_receipt: ConsentRecord, session: ConsentSession) => { writes.push(session.user.id); return true; };
  await assert.rejects(authenticateWithConsent(async () => { throw new Error('wrong password'); }, makeConsent(), save));
  await authenticateWithConsent(async () => ({ session: authSession('account-b') }), undefined, save);
  assert.deepEqual(writes, [], 'B must explicitly accept; the failed A attempt supplied no reusable pending record');
  await authenticateWithConsent(async () => ({ session: authSession('account-b') }), makeConsent(), save);
  assert.deepEqual(writes, ['account-b']);
});

test('a sign-up awaiting email confirmation cannot save consent without an authenticated session', async () => {
  let wrote = false;
  await authenticateWithConsent(async () => ({ session: null }), makeConsent(), async () => { wrote = true; return true; });
  assert.equal(wrote, false);
});

test('only the successful auth attempt saves its own captured acceptance', async () => {
  const saved: { receipt: ConsentRecord; token: string }[] = [];
  const original = makeConsent(new Date('2026-11-29T10:00:00Z'));
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => { finish = resolve; });
  const pending = authenticateWithConsent(async () => { await waiting; return { session: authSession('account-a') }; }, original, async (receipt, session) => {
    saved.push({ receipt, token: session.access_token });
    return true;
  });
  original.acceptedAt = 'changed-later';
  finish();
  await pending;
  assert.equal(saved[0].token, 'test-token-for-account-a');
  assert.equal(saved[0].receipt.acceptedAt, '2026-11-29T10:00:00.000Z', 'snapshot the acceptance when authentication started');
});

test('REGRESSION: a consent request uses its captured token and cannot overwrite the next account on completion', async () => {
  let active = 'account-a';
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => { finish = resolve; });
  const tokens: string[] = [];
  const cache: ConsentRecord[] = [];
  const pendingA = saveAccountConsent(makeConsent(), authSession('account-a'), {
    currentUserId: () => active,
    write: async (_receipt, token) => { tokens.push(token); await waiting; },
    apply: (receipt) => cache.push(receipt),
  });
  active = 'account-b';
  assert.equal(await saveAccountConsent(makeConsent(), authSession('account-b'), {
    currentUserId: () => active,
    write: async (_receipt, token) => { tokens.push(token); },
    apply: (receipt) => cache.push(receipt),
  }), true);
  finish();
  assert.equal(await pendingA, false);
  assert.deepEqual(tokens, ['test-token-for-account-a', 'test-token-for-account-b']);
  assert.deepEqual(cache.map((receipt) => receipt.syncedFor), ['account-b']);
});

test('account/token mismatches and outdated acceptance do not send a consent write', async () => {
  const deps = { currentUserId: () => 'account-b', write: async () => { throw new Error('must not write'); }, apply: () => assert.fail('must not apply') };
  assert.equal(await saveAccountConsent(makeConsent(), authSession('account-a'), deps), false);
  assert.equal(await saveAccountConsent(makeConsent(), { user: { id: 'account-b' }, access_token: '' }, deps), false);
  assert.equal(await saveAccountConsent({ ...makeConsent(), privacyVersion: 'old' }, authSession('account-b'), deps), false);
  assert.equal(await saveAccountConsent({ ...makeConsent(), syncedFor: 'account-a' }, authSession('account-b'), deps), false);
});

test('failed consent persistence does not produce a local success receipt', async () => {
  let applied = false;
  await assert.rejects(saveAccountConsent(makeConsent(), authSession('account-a'), {
    currentUserId: () => 'account-a',
    write: async () => { throw new Error('offline'); },
    apply: () => { applied = true; },
  }), /offline/);
  assert.equal(applied, false);
});
