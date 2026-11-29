/**
 * Consent records. Pure logic (no React Native), so node tests cover it.
 *  - Accepting the Terms and Privacy Policy always records the version and the time, and the adult (18+) confirmation.
 *  - Optional things (AI suggestions) are a separate flag and are never implied by accepting the Terms.
 *  - The ID check cannot open until the adult confirmation exists.
 */
import { LEGAL } from '../legal/config';

export type ConsentRecord = {
  termsVersion: string;
  privacyVersion: string;
  /** ISO timestamp of the tap that accepted. */
  acceptedAt: string;
  /** The person confirmed they are at least LEGAL.minAge. We store the yes, never a date of birth. */
  adult: boolean;
  /** The account whose saved acceptance this receipt confirms. Never reassign it to another account. */
  syncedFor?: string | null;
};

export const makeConsent = (now: Date = new Date()): ConsentRecord => ({
  termsVersion: LEGAL.versions.terms,
  privacyVersion: LEGAL.versions.privacy,
  acceptedAt: now.toISOString(),
  adult: true,
  syncedFor: null,
});

/** True while the stored acceptance matches the Terms and Privacy versions in force. */
export const consentCurrent = (c: ConsentRecord | null | undefined): boolean =>
  !!c && c.adult && c.termsVersion === LEGAL.versions.terms && c.privacyVersion === LEGAL.versions.privacy;

export type ConsentSession = { user: { id: string }; access_token: string };

/** The checkbox belongs to this auth attempt, not to a device-level pending record. Failed auth saves nothing. */
export async function authenticateWithConsent<T extends { session: ConsentSession | null }>(
  authenticate: () => Promise<T>,
  acceptance: ConsentRecord | undefined,
  save: (receipt: ConsentRecord, session: ConsentSession) => Promise<boolean>,
): Promise<T> {
  const receipt = acceptance ? { ...acceptance } : undefined;
  const result = await authenticate();
  if (receipt && result.session) await save(receipt, result.session);
  return result;
}

/** Pin the request to the authenticated account's token; discard stale completions when the account changes. */
export async function saveAccountConsent(receipt: ConsentRecord, session: ConsentSession, deps: {
  currentUserId: () => string | null;
  write: (receipt: ConsentRecord, accessToken: string) => Promise<void>;
  apply: (receipt: ConsentRecord) => void;
}): Promise<boolean> {
  const uid = session.user.id;
  if (!uid || !session.access_token || !consentCurrent(receipt) || deps.currentUserId() !== uid
    || (receipt.syncedFor && receipt.syncedFor !== uid)) return false;
  await deps.write(receipt, session.access_token);
  if (deps.currentUserId() !== uid) return false;
  deps.apply({ ...receipt, syncedFor: uid });
  return true;
}

/** A saved record that belongs to a different account than the signed-in one must be dropped, never applied. */
export const isForeignConsent = (c: ConsentRecord | null | undefined, uid: string | null | undefined): boolean => !!c && !!uid && !!c.syncedFor && c.syncedFor !== uid;

/** What the server holds for the signed-in account (public.consents, read-only for the app). */
export type ServerConsentRow = { adult_confirmed?: boolean | null; terms_version?: string | null; privacy_version?: string | null };
export type ServerConsent = 'unknown' | 'yes' | 'no';

/** Current = adult confirmed AND the Terms/Privacy versions in force. An older version means asking again. */
export const serverConsentState = (row: ServerConsentRow | null | undefined): ServerConsent =>
  row?.adult_confirmed === true && row.terms_version === LEGAL.versions.terms && row.privacy_version === LEGAL.versions.privacy ? 'yes' : 'no';

/** The Stripe ID check is adults only: it must not open until THIS account's acceptance is saved on the server. */
export const canStartIdCheck = (server: ServerConsent): boolean => server === 'yes';
