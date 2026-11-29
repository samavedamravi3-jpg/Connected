import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { interpretServiceStatus, serviceMessage, startFailure } from '../idStatus';

const contact = 'help@example.test';

test('a failed status call is a network or sign-in problem, never "server not set up"', () => {
  assert.deepEqual(interpretServiceStatus({}, null).service, { kind: 'network' });
  assert.deepEqual(interpretServiceStatus({ status: 500 }, null).service, { kind: 'network' });
  assert.deepEqual(interpretServiceStatus({ status: 401 }, null).service, { kind: 'sign_in' });
  assert.deepEqual(interpretServiceStatus(null, null).service, { kind: 'network' });
  assert.deepEqual(interpretServiceStatus({}, null).consent, 'unknown');
});

test('status reasons stay distinct: ready, pilot restricted, live off, not configured, legacy server with no reason', () => {
  assert.deepEqual(interpretServiceStatus(null, { available: true, test: false, reason: 'ok', consent: 'ok' }), { service: { kind: 'ready', test: false }, consent: 'ok' });
  assert.deepEqual(interpretServiceStatus(null, { available: true, test: true, reason: 'ok' }).service, { kind: 'ready', test: true });
  assert.deepEqual(interpretServiceStatus(null, { available: false, test: false, reason: 'pilot_restricted', consent: 'consent_required' }), { service: { kind: 'pilot_restricted' }, consent: 'consent_required' });
  assert.deepEqual(interpretServiceStatus(null, { available: false, reason: 'live_disabled' }).service, { kind: 'live_disabled' });
  assert.deepEqual(interpretServiceStatus(null, { available: false, reason: 'not_configured' }).service, { kind: 'not_configured' });
  assert.deepEqual(interpretServiceStatus(null, { available: false, test: false }).service, { kind: 'unavailable' }, 'older server: no reason, so no false claim about why');
  assert.deepEqual(interpretServiceStatus(null, { available: false, reason: 'made_up' }).service, { kind: 'unavailable' });
  assert.equal(interpretServiceStatus(null, { available: 'true' }).service.kind, 'unavailable', 'available must be exactly true');
});

test('every blocking state has its own message, and only the pilot ones name the support address', () => {
  const kinds = ['not_configured', 'live_disabled', 'pilot_restricted', 'unavailable', 'sign_in', 'network'] as const;
  const msgs = kinds.map((k) => serviceMessage(k, contact));
  assert.equal(new Set(msgs).size, kinds.length);
  assert.match(serviceMessage('pilot_restricted', contact), /pilot group/);
  assert.match(serviceMessage('pilot_restricted', contact), new RegExp(contact));
  assert.doesNotMatch(serviceMessage('pilot_restricted', contact), /isn’t set up/);
  assert.doesNotMatch(serviceMessage('network', contact), /set up|pilot/);
  assert.match(serviceMessage('not_configured', contact), /isn’t set up/);
});

test('start failures map server codes to states and messages', () => {
  assert.deepEqual(startFailure('pilot_restricted').service, { kind: 'pilot_restricted' });
  assert.deepEqual(startFailure('live_disabled').service, { kind: 'live_disabled' });
  assert.deepEqual(startFailure('not_configured').service, { kind: 'not_configured' });
  assert.deepEqual(startFailure('unavailable').service, { kind: 'unavailable' });
  assert.equal(startFailure('consent_required').consent, 'consent_required');
  assert.match(startFailure('consent_required').message, /18 or older/);
  assert.equal(startFailure('consent_unavailable').consent, 'consent_unavailable');
  assert.match(startFailure(null).message, /Try again/);
  assert.equal(startFailure('Finish setting up your profile first, then try again.').message, 'Finish setting up your profile first, then try again.', 'server sentences still reach the user (profile-not-ready detection relies on it)');
  assert.doesNotMatch(startFailure('some_internal_code').message, /some_internal_code/);
});

test('the panel never ties the start button to local consent, and explains every blocked state', () => {
  const panel = readFileSync('src/components/IdVerifyPanel.tsx', 'utf8');
  assert.doesNotMatch(panel, /canStartIdCheck\(app\.consent\)/);
  assert.doesNotMatch(panel, /isn’t set up on Connected’s server\./, 'no hard-coded "not set up" claim: the reason comes from the server');
  assert.match(panel, /serviceMessage\(service\.kind/);
  assert.match(panel, /ConsentCard/);
});

test('the identity function checks this account’s consent before any session and keeps live restricted', () => {
  const fn = readFileSync('supabase/functions/identity/index.ts', 'utf8');
  assert.ok(fn.indexOf("if (!available) return json(503") < fn.indexOf('const gate = await readConsent()'), 'availability then consent');
  assert.ok(fn.indexOf('const gate = await readConsent()') < fn.indexOf("from('profiles')"), 'consent is checked before anything is created or resumed');
  assert.match(fn, /idAvailability\(env, uid\)/);
  assert.doesNotMatch(fn, /uid === pilotUserId/, 'single-user comparison replaced by the pilot list');
  assert.match(fn, /\.from\('consents'\)\.select\([^)]*\)\.eq\('user_id', uid\)/, 'reads only the caller’s own row, id taken from the verified token');
});
