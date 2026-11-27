// Pure account-deletion logic for the delete-account function. No Deno or Supabase imports, so node tests can drive it
// with fakes. The rule: EVERY step must succeed or nothing is deleted; the user can simply retry (each step is safe to repeat).
// Order: collect all Stripe sessions -> redact each -> photos -> audit log -> delete the auth user (all tables cascade).

export type StripeSessionInfo = { id: string; status?: string; redaction?: { status?: string } | null; metadata?: { user_id?: string } | null };

export type DeleteDeps = {
  stripe: {
    /** status 0 = network error; session is null unless Stripe answered 2xx. */
    get(id: string): Promise<{ status: number; session: StripeSessionInfo | null }>;
    redact(id: string): Promise<number>;
    /** One page of sessions. clientReferenceId filters server-side; startingAfter pages. status 0 = network error. */
    list(opts: { clientReferenceId?: string; startingAfter?: string }): Promise<{ status: number; data: StripeSessionInfo[]; hasMore: boolean }>;
  };
  db: {
    /** error=true means the read failed (not "no rows"). */
    currentSession(uid: string): Promise<{ error: boolean; sessionId: string | null }>;
    historySessions(uid: string): Promise<{ error: boolean; ids: string[] }>;
    removePhotos(uid: string): Promise<boolean>;
    deidentifyAudit(uid: string): Promise<boolean>;
    deleteUser(uid: string): Promise<boolean>;
  };
};

export type DeleteResult = { status: number; body: { ok?: true; stripe?: 'redaction_requested' | 'none'; sessions?: number; error?: string } };

/** Pages scanned when an old account has no session history. Reaching the cap without finishing fails closed. */
export const LEGACY_SCAN_PAGES = 10;
export const LIST_PAGES = 10;

const ok2xx = (c: number) => c >= 200 && c < 300;
const retryable = (c: number) => c === 0 || c >= 500;

/** All Stripe session ids that can belong to this user, or an error code. */
export async function collectSessionIds(deps: DeleteDeps, uid: string): Promise<{ ids: string[] } | { error: 'db_error' | 'stripe_incomplete' }> {
  const cur = await deps.db.currentSession(uid);
  const hist = await deps.db.historySessions(uid);
  if (cur.error || hist.error) return { error: 'db_error' };
  const ids = new Set<string>(hist.ids);
  if (cur.sessionId) ids.add(cur.sessionId);

  // Sessions created after the client_reference_id change are found server-side; this also backs up the history table.
  let after: string | undefined;
  for (let page = 0; ; page++) {
    if (page >= LIST_PAGES) return { error: 'stripe_incomplete' };
    const r = await deps.stripe.list({ clientReferenceId: uid, startingAfter: after });
    if (!ok2xx(r.status)) return { error: 'stripe_incomplete' };
    for (const s of r.data) ids.add(s.id);
    if (!r.hasMore || !r.data.length) break;
    after = r.data[r.data.length - 1].id;
  }

  // An account that predates session history has only its latest session recorded: older ones carry the user id in
  // metadata only, which Stripe cannot filter on, so scan (bounded) and match.
  if (cur.sessionId && hist.ids.length === 0) {
    let a: string | undefined;
    for (let page = 0; ; page++) {
      if (page >= LEGACY_SCAN_PAGES) return { error: 'stripe_incomplete' };
      const r = await deps.stripe.list({ startingAfter: a });
      if (!ok2xx(r.status)) return { error: 'stripe_incomplete' };
      for (const s of r.data) if (s.metadata?.user_id === uid) ids.add(s.id);
      if (!r.hasMore || !r.data.length) break;
      a = r.data[r.data.length - 1].id;
    }
  }
  return { ids: [...ids] };
}

/** 'done' = redaction requested or already under way; 'skip' = nothing redactable; 'fail' = stop, retry later. */
export async function redactOne(deps: DeleteDeps, id: string): Promise<'done' | 'skip' | 'fail'> {
  let g = await deps.stripe.get(id);
  if (retryable(g.status)) g = await deps.stripe.get(id);
  if (g.status === 404) return 'skip'; // Stripe has no such session
  if (!ok2xx(g.status) || !g.session) return 'fail';
  const s = g.session;
  if (s.redaction?.status === 'processing' || s.redaction?.status === 'redacted') return 'done';
  if (s.status === 'canceled') return 'skip'; // Stripe only redacts requires_input or verified sessions
  if (s.status === 'processing') return 'fail'; // being reviewed right now: redaction is refused until it settles
  let code = await deps.stripe.redact(id);
  if (retryable(code)) code = await deps.stripe.redact(id);
  return ok2xx(code) || code === 404 ? 'done' : 'fail';
}

export async function deleteAccountCore(deps: DeleteDeps, uid: string): Promise<DeleteResult> {
  const found = await collectSessionIds(deps, uid);
  if ('error' in found) return { status: found.error === 'db_error' ? 500 : 502, body: { error: found.error } };

  // Try every session (so a retry has less left to do), then refuse to continue if any failed.
  let failed = false;
  let redacted = 0;
  for (const id of found.ids) {
    const r = await redactOne(deps, id);
    if (r === 'fail') failed = true;
    else if (r === 'done') redacted++;
  }
  if (failed) return { status: 502, body: { error: 'stripe_failed' } };

  if (!(await deps.db.removePhotos(uid))) return { status: 500, body: { error: 'photos_failed' } };
  if (!(await deps.db.deidentifyAudit(uid))) return { status: 500, body: { error: 'audit_failed' } };
  if (!(await deps.db.deleteUser(uid))) return { status: 500, body: { error: 'delete_failed' } };
  return { status: 200, body: { ok: true, stripe: redacted > 0 ? 'redaction_requested' : 'none', sessions: found.ids.length } };
}
