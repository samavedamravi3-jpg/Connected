// Edge function: delete the signed-in account. POST { password, confirm: 'DELETE' }  -> { ok: true, stripe, sessions }
//
// (1) verify the token, (2) re-authenticate with the password, (3) hand off to deleteCore: redact EVERY Stripe session
// tied to the account, remove photos, de-identify the audit log, delete the auth user (every table cascades from it).
// Any failed step stops BEFORE the account is removed so the user can retry; see _shared/deleteCore.ts.
// Nothing here logs the email, password or Stripe ids.
// Deploy (after review):  supabase functions deploy delete-account --project-ref <ref>   (config.toml sets verify_jwt = true)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { deleteAccountCore, parseList, parseSession, type DeleteDeps, type StripeMode } from '../_shared/deleteCore.ts';

const json = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const STRIPE = 'https://api.stripe.com/v1/identity/verification_sessions';
const auth = () => ({ Authorization: `Bearer ${Deno.env.get('STRIPE_SECRET_KEY')}` });

const keyMode = (): StripeMode => {
  const k = Deno.env.get('STRIPE_SECRET_KEY') ?? '';
  return /^(sk|rk)_live_/.test(k) ? 'live' : /^(sk|rk)_test_/.test(k) ? 'test' : 'unknown';
};

async function call(url: string, method: 'GET' | 'POST'): Promise<{ status: number; body: unknown }> {
  try {
    const res = await fetch(url, { method, headers: auth() });
    return { status: res.status, body: res.ok ? await res.json() : null }; // never keep Stripe's error body: it can echo the session
  } catch {
    return { status: 0, body: null };
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  let body: { password?: unknown; confirm?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'bad_request' });
  }
  if (body.confirm !== 'DELETE') return json(400, { error: 'confirm' });
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password || password.length > 256) return json(400, { error: 'wrong_password' });

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /i, '');
  const { data: me } = token ? await admin.auth.getUser(token) : { data: { user: null } };
  if (!me.user?.email) return json(401, { error: 'sign_in' });
  const uid = me.user.id;

  // Re-authentication with a throwaway client, so the real session is untouched.
  const probe = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: authErr } = await probe.auth.signInWithPassword({ email: me.user.email, password });
  if (authErr) return json(authErr.status === 429 ? 429 : 403, { error: authErr.status === 429 ? 'rate_limited' : 'wrong_password' });

  const deps: DeleteDeps = {
    stripe: {
      mode: keyMode(),
      get: async (id) => {
        const r = await call(`${STRIPE}/${encodeURIComponent(id)}`, 'GET');
        return { status: r.status, session: parseSession(r.body) }; // malformed 2xx -> null -> the core stops
      },
      redact: async (id) => (await call(`${STRIPE}/${encodeURIComponent(id)}/redact`, 'POST')).status,
      list: async ({ clientReferenceId, startingAfter }) => {
        const q = new URLSearchParams({ limit: '100' });
        if (clientReferenceId) q.set('client_reference_id', clientReferenceId);
        if (startingAfter) q.set('starting_after', startingAfter);
        const r = await call(`${STRIPE}?${q}`, 'GET');
        const b = r.status >= 200 && r.status < 300 ? parseList(r.body) : null;
        if (!b) return { status: r.status >= 200 && r.status < 300 ? 0 : r.status, data: [], hasMore: false }; // malformed 2xx counts as a failed page
        return { status: r.status, data: b.data, hasMore: b.hasMore };
      },
    },
    db: {
      currentSession: async (u) => {
        const { data, error } = await admin.from('id_verifications').select('session_id, livemode').eq('user_id', u).maybeSingle();
        return { error: !!error, sessionId: data?.session_id ?? null, livemode: typeof data?.livemode === 'boolean' ? data.livemode : null };
      },
      historySessions: async (u) => {
        const { data, error } = await admin.from('id_verification_sessions').select('session_id, livemode').eq('user_id', u);
        return { error: !!error, rows: (data ?? []).map((r: { session_id: string; livemode: boolean }) => ({ id: r.session_id, livemode: r.livemode === true })) };
      },
      removePhotos: async (u) => !(await admin.storage.from('profile-photos').remove([`${u}/avatar.jpg`, `${u}/thumb.jpg`])).error, // missing files are not an error
      deidentifyAudit: async (u) => {
        // The audit log has no foreign key: remove the person's id and keep the action itself.
        const a = await admin.from('audit_log').update({ actor: null }).eq('actor', u);
        const s = await admin.from('audit_log').update({ subject: 'deleted-user' }).like('subject', `%${u}%`);
        return !a.error && !s.error;
      },
      deleteUser: async (u) => !(await admin.auth.admin.deleteUser(u)).error,
    },
  };
  const r = await deleteAccountCore(deps, uid);
  return json(r.status, r.body);
});
