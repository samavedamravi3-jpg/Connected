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
  /** The account the record was last saved to the server for, so a new sign-in re-syncs it. */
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

/**
 * A fresh acceptance (made on the sign-in/sign-up form) that has not been saved to an account yet. It belongs to the
 * first account that signs in from that form. Once saved (`syncedFor` set) it belongs to THAT account only.
 */
export const consentPending = (c: ConsentRecord | null | undefined): boolean => consentCurrent(c) && !c!.syncedFor;

/** Only a pending acceptance is ever saved to an account: a record already saved for one account is never re-used for another. */
export const needsConsentSync = (c: ConsentRecord | null | undefined, uid: string | null | undefined): boolean => !!c && !!uid && c.adult && !c.syncedFor;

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
