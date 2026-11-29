/**
 * ID verification (client side). The app never sees ID images or numbers and cannot set the result:
 * the `identity` edge function starts or resumes a hosted Stripe Identity check, and only the signed
 * `identity-webhook` updates the status. See supabase/functions/identity* and docs/id-verification.md.
 */
import { Alert, Linking } from 'react-native';
import { router } from 'expo-router';
import { interpretServiceStatus, startFailure, toIdStatus, type ConsentGate, type IdService, type IdStatus } from './idStatus';
import { supabase } from './supabase';

export type { IdStatus };

/** Your own status, read from the server: the public flag AND your live verified row (same rule as is_real_member). */
export async function fetchIdStatus(userId: string, publicVerified: boolean): Promise<IdStatus> {
  if (!supabase) return 'unverified';
  const { data, error } = await supabase.from('id_verifications').select('status, livemode').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return toIdStatus(data, publicVerified);
}

/** Your last attempt's failure code (Stripe last_error.code, never the reason text) and the time of the last Stripe event. */
export async function fetchIdAttempt(userId: string): Promise<{ lastError: string | null; eventAt: string | null }> {
  if (!supabase) return { lastError: null, eventAt: null };
  const { data, error } = await supabase.from('id_verifications').select('last_error, event_at').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return { lastError: data?.last_error ?? null, eventAt: data?.event_at ?? null };
}

/**
 * What the server says about the ID service for this account, and about this account's saved Terms/18+ acceptance.
 * A failed call is a `network` state to retry, never "not set up". Only a `ready` result with test=false (live mode) can unlock Connected.
 */
export async function idServiceStatus(): Promise<{ service: IdService; consent: ConsentGate | 'unknown' }> {
  if (!supabase) return { service: { kind: 'not_configured' }, consent: 'unknown' };
  try {
    const { data, error } = await supabase.functions.invoke('identity', { body: { action: 'status' } });
    const status = (error as { context?: { status?: number } } | null)?.context?.status;
    return interpretServiceStatus(error ? { status } : null, data as never);
  } catch {
    return { service: { kind: 'network' }, consent: 'unknown' };
  }
}

/** An error from starting a check that carries the server's code, so the screen can react to it. */
export class IdStartError extends Error {
  constructor(message: string, readonly code: string | null) { super(message); }
}

/**
 * Resumes your open check or starts one, then opens Stripe's hosted page in the browser.
 * Returns 'processing' when Stripe already has your submission (nothing to open). Throws a friendly Error.
 */
export async function startIdVerification(expectedUserId: string, stillActive: () => boolean): Promise<'opened' | 'processing'> {
  if (!supabase) throw new Error('Accounts aren’t set up in this build.');
  const changedAccount = () => new Error('Your account changed. Open verification again from your current account.');
  if (!stillActive()) throw changedAccount();
  const { data: auth, error: authError } = await supabase.auth.getSession();
  if (authError || !auth.session || auth.session.user.id !== expectedUserId || !stillActive()) throw changedAccount();
  const { data, error } = await supabase.functions.invoke('identity', {
    body: { action: 'session' },
    headers: { Authorization: `Bearer ${auth.session.access_token}` },
  });
  // A late reply from a screen that has closed or changed accounts must never open that account's Stripe page.
  if (!stillActive()) throw changedAccount();
  if (error) {
    let code: string | null = null;
    try {
      const body = await (error as { context?: Response }).context?.json();
      code = typeof body?.error === 'string' ? body.error : null;
    } catch {
      /* no readable body: a network or gateway failure */
    }
    throw new IdStartError(startFailure(code).message || 'Couldn’t start verification. Try again.', code);
  }
  const d = data as { url?: string; state?: string } | null;
  if (d?.state === 'processing') return 'processing';
  const url = d?.url;
  if (!url || !/^https:\/\/([a-z0-9-]+\.)*stripe\.com\//.test(url)) throw new Error('Couldn’t start verification. Try again later.');
  // External browser (Safari / Chrome): camera access works there, and no redirect back into the app is needed.
  try {
    await Linking.openURL(url);
  } catch {
    throw new Error('Couldn’t open the browser. Check that a browser is installed, then try again.');
  }
  return 'opened';
}

/**
 * Call before a real-member action. Returns true when the action is blocked (and the prompt is showing).
 * Real membership is mandatory and always on; the database enforces it, this explains it before the attempt.
 */
export function idBlocks(status: IdStatus, action: string): boolean {
  if (status === 'verified') return false;
  Alert.alert(
    status === 'test_verified' ? 'Test result — does not unlock Connected' : 'Verify your ID first',
    `To ${action}, verify your identity with a government photo ID and a selfie. Stripe runs the check; Connected doesn’t keep your ID images.`,
    [
      { text: 'Not now', style: 'cancel' },
      { text: 'Verify', onPress: () => router.push('/verify-id') },
    ],
  );
  return true;
}

/** The identity function couldn't find your profile row yet ("Finish setting up your profile first"). */
export const isProfileNotReadyError = (e: unknown) => /setting up your profile/i.test(String((e as { message?: string } | null)?.message ?? ''));

/** The database refused because you (id_required) or the other person (recipient_unavailable) isn't a real member. */
export const isIdRequiredError = (e: unknown) => /id_required|recipient_unavailable/.test(String((e as { message?: string } | null)?.message ?? ''));
