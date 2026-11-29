// Pure account-deletion logic for the delete-account function. No Deno or Supabase imports, so node tests can drive it
// with fakes. The rule: EVERY step must succeed or the account is kept; the user can simply retry (each step is safe to repeat).
// Order: collect all Stripe sessions -> redact each -> photos -> audit log -> delete the auth user (all tables cascade).
// Some steps may already have run when a later one fails (a Stripe redaction cannot be undone), so failures say "your
// account is still here" and never claim a failure left everything untouched.

export type StripeSessionInfo = {
  id: string;
  status: string;
  livemode: boolean;
  redaction?: { status?: string | null } | null;
  metadata?: { user_id?: string | null } | null;
  client_reference_id?: string | null;
};

export type StripeMode = 'live' | 'test' | 'unknown';

export type DeleteDeps = {
  stripe: {
    /** Which kind of key this function holds. 'unknown' stops the deletion: we cannot tell which Stripe mode we are talking to. */
    mode: StripeMode;
    /** status 0 = network error; session is null unless Stripe answered 2xx with a well-formed session (see parseSession). */
    get(id: string): Promise<{ status: number; session: StripeSessionInfo | null }>;
    redact(id: string): Promise<number>;
    /** One page of sessions. clientReferenceId filters server-side; startingAfter pages. status 0 = network error or malformed JSON (see parseList). */
    list(opts: { clientReferenceId?: string; startingAfter?: string }): Promise<{ status: number; data: StripeSessionInfo[]; hasMore: boolean }>;
  };
  db: {
    /** error=true means the read failed (not "no rows"). livemode is null when the row does not say. */
    currentSession(uid: string): Promise<{ error: boolean; sessionId: string | null; livemode: boolean | null }>;
    historySessions(uid: string): Promise<{ error: boolean; rows: { id: string; livemode: boolean }[] }>;
    removePhotos(uid: string): Promise<boolean>;
    deidentifyAudit(uid: string): Promise<boolean>;
    deleteUser(uid: string): Promise<boolean>;
  };
};

export type DeleteError = 'db_error' | 'stripe_incomplete' | 'stripe_failed' | 'stripe_context' | 'stripe_unredactable' | 'photos_failed' | 'audit_failed' | 'delete_failed';
export type DeleteResult = { status: number; body: { ok?: true; stripe?: 'redaction_requested' | 'none'; sessions?: number; error?: DeleteError } };

/** Pages scanned for older sessions that carry the user id in metadata only. Reaching the cap without finishing fails closed. */
export const LEGACY_SCAN_PAGES = 10;
export const LIST_PAGES = 10;

const ok2xx = (c: number) => c >= 200 && c < 300;
const retryable = (c: number) => c === 0 || c >= 500;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** A Stripe VerificationSession we can trust: anything malformed is null, never "an empty result". */
export function parseSession(x: unknown): StripeSessionInfo | null {
  if (!isObj(x) || typeof x.id !== 'string' || !x.id || typeof x.status !== 'string' || typeof x.livemode !== 'boolean') return null;
  if (x.redaction != null && (!isObj(x.redaction) || (x.redaction.status != null && typeof x.redaction.status !== 'string'))) return null;
  if (x.metadata != null && !isObj(x.metadata)) return null;
  if (x.client_reference_id != null && typeof x.client_reference_id !== 'string') return null;
  return x as unknown as StripeSessionInfo;
}

/** A Stripe list page we can trust: data must be an array of valid sessions and has_more a boolean. */
export function parseList(x: unknown): { data: StripeSessionInfo[]; hasMore: boolean } | null {
  if (!isObj(x) || !Array.isArray(x.data) || typeof x.has_more !== 'boolean') return null;
  const data: StripeSessionInfo[] = [];
  for (const item of x.data) {
    const s = parseSession(item);
    if (!s) return null;
    data.push(s);
  }
  return { data, hasMore: x.has_more };
}

/** Walk every page. Fails closed on a bad page, a page cap, or has_more=true with no items to continue from. */
async function scan(
  deps: DeleteDeps,
  opts: { clientReferenceId?: string },
  maxPages: number,
  each: (s: StripeSessionInfo) => void,
): Promise<boolean> {
  let after: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const r = await deps.stripe.list({ ...opts, startingAfter: after });
    if (!ok2xx(r.status)) return false;
    for (const s of r.data) each(s);
    if (!r.hasMore) return true;
    if (!r.data.length) return false; // more pages promised but nothing to continue from
    after = r.data[r.data.length - 1].id;
  }
  return false;
}

/** id -> the mode our own records say it was created in (null = not recorded, so unknown). */
export type SessionMap = Map<string, boolean | null>;

/** All Stripe sessions that can belong to this user, or an error code. */
export async function collectSessionIds(deps: DeleteDeps, uid: string): Promise<{ sessions: SessionMap } | { error: 'db_error' | 'stripe_incomplete' }> {
  const cur = await deps.db.currentSession(uid);
  const hist = await deps.db.historySessions(uid);
  if (cur.error || hist.error) return { error: 'db_error' };
  const sessions: SessionMap = new Map();
  for (const h of hist.rows) sessions.set(h.id, h.livemode);
  if (cur.sessionId && !sessions.has(cur.sessionId)) sessions.set(cur.sessionId, cur.livemode);

  // Sessions created since client_reference_id was set are found server-side; this also backs up the history table.
  const byRef = await scan(deps, { clientReferenceId: uid }, LIST_PAGES, (s) => {
    if (!sessions.has(s.id)) sessions.set(s.id, s.livemode);
  });
  if (!byRef) return { error: 'stripe_incomplete' };

  // Older sessions carry the user id in metadata only, which Stripe cannot filter on. A non-empty history proves nothing
  // about them (an old account that opens one new session gets a history row too), so ALWAYS scan, bounded, and match.
  const legacy = await scan(deps, {}, LEGACY_SCAN_PAGES, (s) => {
    if (s.metadata?.user_id === uid && !sessions.has(s.id)) sessions.set(s.id, s.livemode);
  });
  if (!legacy) return { error: 'stripe_incomplete' };
  return { sessions };
}

/**
 * done        = redaction requested, under way, or finished
 * fail        = transient problem: stop, retry later
 * context     = we cannot prove which Stripe account/mode this session lives in (wrong key, other mode, 404): stop
 * unredactable = Stripe will not redact it (canceled and not already redacted): we cannot confirm its data is gone, so stop
 */
export async function redactOne(deps: DeleteDeps, id: string, recordedLive: boolean | null): Promise<'done' | 'fail' | 'context' | 'unredactable'> {
  const keyLive = deps.stripe.mode === 'live';
  if (deps.stripe.mode === 'unknown') return 'context';
  if (recordedLive !== null && recordedLive !== keyLive) return 'context'; // e.g. a live session but only a test key is configured

  let g = await deps.stripe.get(id);
  if (retryable(g.status)) g = await deps.stripe.get(id);
  // A 404 is NOT proof the session is gone: Stripe objects are isolated by account and mode, so it can also mean "wrong key".
  if (g.status === 404) return 'context';
  if (!ok2xx(g.status) || !g.session) return 'fail';
  const s = g.session;
  if (s.id !== id || s.livemode !== keyLive) return 'context';
  if (s.redaction?.status === 'processing' || s.redaction?.status === 'redacted') return 'done';
  // Stripe documents redaction only for requires_input and verified sessions, and cancel only promises no further
  // submissions: a canceled session may still hold submitted images. Do not treat it as erased.
  if (s.status === 'canceled') return 'unredactable';
  if (s.status === 'processing') return 'fail'; // being reviewed right now: redaction is refused until it settles
  let code = await deps.stripe.redact(id);
  if (retryable(code)) code = await deps.stripe.redact(id);
  if (code === 404) return 'context';
  return ok2xx(code) ? 'done' : 'fail';
}

export async function deleteAccountCore(deps: DeleteDeps, uid: string): Promise<DeleteResult> {
  if (deps.stripe.mode === 'unknown') return { status: 409, body: { error: 'stripe_context' } };
  const found = await collectSessionIds(deps, uid);
  if ('error' in found) return { status: found.error === 'db_error' ? 500 : 502, body: { error: found.error } };

  // Try every session (so a retry has less left to do), then refuse to continue if any did not finish.
  const outcomes: string[] = [];
  let redacted = 0;
  for (const [id, live] of found.sessions) {
    const r = await redactOne(deps, id, live);
    outcomes.push(r);
    if (r === 'done') redacted++;
  }
  if (outcomes.includes('context')) return { status: 409, body: { error: 'stripe_context' } };
  if (outcomes.includes('fail')) return { status: 502, body: { error: 'stripe_failed' } };
  if (outcomes.includes('unredactable')) return { status: 409, body: { error: 'stripe_unredactable' } };

  if (!(await deps.db.removePhotos(uid))) return { status: 500, body: { error: 'photos_failed' } };
  if (!(await deps.db.deidentifyAudit(uid))) return { status: 500, body: { error: 'audit_failed' } };
  if (!(await deps.db.deleteUser(uid))) return { status: 500, body: { error: 'delete_failed' } };
  return { status: 200, body: { ok: true, stripe: redacted > 0 ? 'redaction_requested' : 'none', sessions: found.sessions.size } };
}
