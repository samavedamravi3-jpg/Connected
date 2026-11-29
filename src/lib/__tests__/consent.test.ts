import assert from 'node:assert/strict';
import test from 'node:test';
import { LEGAL } from '../../legal/config';
import { canStartIdCheck, consentCurrent, consentPending, isForeignConsent, makeConsent, needsConsentSync, serverConsentState } from '../consent';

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

test('REGRESSION: consent is never carried from one account to another on the same phone', () => {
  const fresh = makeConsent();
  assert.equal(needsConsentSync(fresh, null), false, 'nobody signed in yet');
  assert.equal(needsConsentSync(fresh, 'u1'), true, 'a fresh acceptance goes to the account that signs in');
  const savedForU1 = { ...fresh, syncedFor: 'u1' };
  assert.equal(needsConsentSync(savedForU1, 'u1'), false, 'saved once');
  assert.equal(needsConsentSync(savedForU1, 'u2'), false, 'never re-saved for a different account');
  assert.equal(isForeignConsent(savedForU1, 'u2'), true, 'and dropped when another account signs in');
  assert.equal(isForeignConsent(savedForU1, 'u1'), false);
  assert.equal(isForeignConsent(fresh, 'u2'), false);
  assert.equal(isForeignConsent(savedForU1, null), false);
});

test('the sign-in form asks again unless a fresh acceptance is waiting for an account', () => {
  assert.equal(consentPending(makeConsent()), true);
  assert.equal(consentPending({ ...makeConsent(), syncedFor: 'u1' }), false, 'belongs to u1: whoever signs in next must agree themselves');
  assert.equal(consentPending({ ...makeConsent(), termsVersion: '2020-01-01' }), false);
  assert.equal(consentPending(null), false);
});
