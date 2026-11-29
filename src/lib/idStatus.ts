/**
 * Your ID-check state as the app shows it, derived only from server data (never set by the app).
 * `verified` = real member: the public flag AND a live-mode verified row, the same rule as SQL public.is_real_member().
 * `test_verified` is a passed Stripe test-mode check: shown as "Test result — does not unlock Connected", never `verified`.
 * Email verification is separate (src/lib/verification.ts).
 */
export type IdStatus = 'unverified' | 'started' | 'pending' | 'verified' | 'test_verified' | 'rejected' | 'canceled';

export function toIdStatus(row: { status?: string | null; livemode?: boolean | null } | null, publicVerified: boolean): IdStatus {
  const s = row?.status;
  if (s === 'verified') {
    if (row?.livemode !== true) return 'test_verified';
    // A live "verified" row without the public flag means the webhook is still finishing.
    return publicVerified === true ? 'verified' : 'pending';
  }
  // A flag without a live verified row (stale or forged) counts for nothing.
  return s === 'started' || s === 'pending' || s === 'rejected' || s === 'canceled' ? s : 'unverified';
}

/** Stripe's session last_error.code values (docs.stripe.com/api/identity/verification_sessions/object) for our document + selfie check. */
const REASONS: Record<string, string> = {
  abandoned: 'You left Stripe’s page before submitting.',
  consent_declined: 'You declined Stripe’s consent step. The check can’t run without it.',
  device_not_supported: 'Stripe couldn’t use your camera. Allow camera access for your browser in your phone’s Settings, then try again.',
  document_expired: 'Your ID has expired. Use an unexpired one.',
  document_type_not_supported: 'That document isn’t accepted. Use a driver’s license, passport or national ID card.',
  document_unverified_other: 'Stripe couldn’t verify your ID. Use an unexpired driver’s license, passport or national ID card, flat, in good light, with no glare.',
  selfie_document_missing_photo: 'Your ID has no photo of your face. Use a government photo ID.',
  selfie_face_mismatch: 'Your selfie didn’t match the photo on your ID. Face the camera in good light, without a hat or sunglasses.',
  selfie_manipulated: 'Stripe couldn’t accept that selfie. Take a fresh live selfie.',
  selfie_unverified_other: 'Stripe couldn’t verify your selfie. Face the camera in good light.',
  under_supported_age: 'Stripe doesn’t verify people under the age of majority.',
  country_not_supported: 'Stripe can’t verify IDs from that country.',
};
const NO_RETRY = new Set(['under_supported_age', 'country_not_supported']);

/** Why the last attempt failed, and what to do. Test mode says so: Stripe doesn't check real IDs there (it offers test cases). */
export function idErrorMessage(code: string | null | undefined, test: boolean): string {
  const reason = (code && REASONS[code]) || 'That attempt didn’t go through.';
  if (test) return `Stripe test mode: this test attempt didn’t pass. ${reason} Test mode doesn’t check real IDs or selfies, so tap Try again and pick one of Stripe’s test cases. A test result never unlocks Connected.`;
  return code && NO_RETRY.has(code) ? reason : `${reason} Tap Try again.`;
}

/**
 * Is the browser trip still open? `openedAt` = the row's event_at when you opened Stripe's page. A newer webhook event
 * (processing or a result) ends it; a new session (event_at reset to null) doesn't. Covers retrying from rejected, where status alone doesn't change.
 */
export const stillCapturing = (openedAt: string | null | undefined, status: IdStatus, eventAt: string | null) =>
  openedAt !== undefined && status !== 'pending' && status !== 'verified' && (eventAt === null || eventAt === openedAt);

// ---------------------------------------------------------------------------
// Why the ID check can't start right now (so the screen never shows an unexplained disabled button)
// ---------------------------------------------------------------------------

/** What the identity function says about the service for THIS account. `unavailable` = an older server that gave no reason. */
export type IdService =
  | { kind: 'ready'; test: boolean }
  | { kind: 'not_configured' | 'live_disabled' | 'pilot_restricted' | 'unavailable' | 'sign_in' | 'network' };
/** This account's saved Terms/18+ acceptance as the server sees it. `unknown` = the server could not check (retry, don't re-ask). */
export type ConsentGate = 'ok' | 'consent_required' | 'consent_unavailable';

const REASON_KINDS = new Set(['not_configured', 'live_disabled', 'pilot_restricted']);

/** Turns the raw `identity` status reply (or the failure to get one) into a state. A failed call is NOT "service not set up". */
export function interpretServiceStatus(
  error: { status?: number } | null,
  data: { available?: unknown; test?: unknown; reason?: unknown; consent?: unknown } | null,
): { service: IdService; consent: ConsentGate | 'unknown' } {
  if (error || !data || typeof data !== 'object') return { service: { kind: error?.status === 401 ? 'sign_in' : 'network' }, consent: 'unknown' };
  const consent = data.consent === 'ok' || data.consent === 'consent_required' || data.consent === 'consent_unavailable' ? data.consent : 'unknown';
  if (data.available === true) return { service: { kind: 'ready', test: data.test === true }, consent };
  const reason = typeof data.reason === 'string' && REASON_KINDS.has(data.reason) ? (data.reason as 'not_configured' | 'live_disabled' | 'pilot_restricted') : 'unavailable';
  return { service: { kind: reason }, consent };
}

/** The user-facing sentence for a service state that blocks the check. `contact` is the support address. */
export function serviceMessage(kind: Exclude<IdService['kind'], 'ready'>, contact: string): string {
  switch (kind) {
    case 'not_configured': return 'Real ID verification isn’t set up on Connected’s server yet. Real people, requests, chats and events stay locked until it is. You can still explore demo mode.';
    case 'live_disabled': return 'Real ID checks are switched off on Connected’s server right now. Nothing is wrong with your account. Real people stay locked until they are switched on.';
    case 'pilot_restricted': return `Real ID checks are limited to a small pilot group, and your account isn’t in it yet. Nothing is wrong with your profile. Email ${contact} to ask to be added, then tap Check again.`;
    case 'unavailable': return `Real ID verification isn’t available for this account right now. It may not be set up yet, or live checks may be limited to a pilot group. Email ${contact} if this doesn’t change, then tap Check again.`;
    case 'sign_in': return 'Your sign-in has expired. Sign in again to continue.';
    case 'network': return 'Couldn’t reach the server to check the verification service. Check your connection, then tap Check again.';
  }
}

/** A start attempt failed with this server error code: what to tell the user, and what state it implies. */
export function startFailure(code: unknown): { message: string; service?: IdService; consent?: ConsentGate } {
  switch (code) {
    case 'not_configured': case 'live_disabled': case 'pilot_restricted': return { message: '', service: { kind: code } };
    case 'unavailable': return { message: '', service: { kind: 'unavailable' } };
    case 'consent_required': return { message: 'Confirm that you’re 18 or older and accept the Terms and Privacy Policy first.', consent: 'consent_required' };
    case 'consent_unavailable': return { message: 'We couldn’t check your Terms acceptance on the server just now. Tap Try again.', consent: 'consent_unavailable' };
    default: return { message: typeof code === 'string' && code && !/^[a-z_]+$/.test(code) ? code : 'Couldn’t start verification. Try again.' };
  }
}
