import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  deleteAccountCore, collectSessionIds, parseList, parseSession, LEGACY_SCAN_PAGES,
  type DeleteDeps, type StripeMode, type StripeSessionInfo,
} from '../../../supabase/functions/_shared/deleteCore.ts';
import { sessionParams } from '../../../supabase/functions/_shared/identityCore.ts';

const UID = 'u-1';
type Sess = StripeSessionInfo & { ref?: string };
/** Test-mode session owned by UID (metadata only, like every session created before client_reference_id). */
const S = (id: string, status: string, extra: Partial<Sess> = {}): Sess => ({ id, status, livemode: false, metadata: { user_id: UID }, ...extra });

/** Fake Stripe + database. Each knob makes one step fail; `log` records what was called, in order. */
function fake(o: {
  mode?: StripeMode; current?: string | null; currentLive?: boolean | null; history?: string[]; historyLive?: Record<string, boolean>;
  sessions?: Sess[]; dbReadFail?: 'current' | 'history';
  redactCode?: Record<string, number | number[]>; getCode?: Record<string, number>; getBody?: Record<string, Sess | null>;
  listFail?: boolean; listPageSize?: number; listHasMoreEmpty?: boolean; listMalformed?: boolean;
  photosFail?: boolean; auditFail?: boolean; deleteFail?: boolean; unrelated?: Sess[];
} = {}) {
  const log: string[] = [];
  const all = [...(o.sessions ?? []), ...(o.unrelated ?? [])];
  const redactSeq = new Map<string, number[]>();
  const deps: DeleteDeps = {
    stripe: {
      mode: o.mode ?? 'test',
      get: async (id) => {
        log.push(`get:${id}`);
        if (o.getCode?.[id]) return { status: o.getCode[id], session: null };
        if (o.getBody && id in o.getBody) return { status: 200, session: o.getBody[id] };
        const s = all.find((x) => x.id === id);
        return s ? { status: 200, session: s } : { status: 404, session: null };
      },
      redact: async (id) => {
        log.push(`redact:${id}`);
        const plan = o.redactCode?.[id];
        if (plan === undefined) return 200;
        if (typeof plan === 'number') return plan;
        const q = redactSeq.get(id) ?? [...plan];
        redactSeq.set(id, q);
        return q.length > 1 ? q.shift()! : q[0];
      },
      list: async ({ clientReferenceId, startingAfter }) => {
        log.push(`list:${clientReferenceId ? 'ref' : 'scan'}:${startingAfter ?? ''}`);
        if (o.listFail || o.listMalformed) return { status: o.listFail ? 500 : 0, data: [], hasMore: false };
        if (o.listHasMoreEmpty) return { status: 200, data: [], hasMore: true };
        const pool = clientReferenceId ? all.filter((s) => s.ref === clientReferenceId) : all;
        const size = o.listPageSize ?? 100;
        const start = startingAfter ? pool.findIndex((s) => s.id === startingAfter) + 1 : 0;
        const data = pool.slice(start, start + size);
        return { status: 200, data, hasMore: start + size < pool.length };
      },
    },
    db: {
      currentSession: async () => (o.dbReadFail === 'current' ? { error: true, sessionId: null, livemode: null } : { error: false, sessionId: o.current ?? null, livemode: o.currentLive ?? null }),
      historySessions: async () => (o.dbReadFail === 'history' ? { error: true, rows: [] } : { error: false, rows: (o.history ?? []).map((id) => ({ id, livemode: o.historyLive?.[id] ?? false })) }),
      removePhotos: async () => { log.push('photos'); return !o.photosFail; },
      deidentifyAudit: async () => { log.push('audit'); return !o.auditFail; },
      deleteUser: async () => { log.push('deleteUser'); return !o.deleteFail; },
    },
  };
  return { deps, log };
}

const neverDeleted = (log: string[]) => assert.ok(!log.includes('deleteUser'), 'account must not be deleted');
const redactions = (log: string[]) => log.filter((l) => l.startsWith('redact:'));

test('happy path: every tracked session is redacted, then photos, audit, user, in that order', async () => {
  const f = fake({ current: 'vs_2', history: ['vs_1', 'vs_2'], sessions: [S('vs_1', 'requires_input'), S('vs_2', 'verified')] });
  const r = await deleteAccountCore(f.deps, UID);
  assert.deepEqual(r, { status: 200, body: { ok: true, stripe: 'redaction_requested', sessions: 2 } });
  assert.deepEqual(f.log.filter((l) => /^(redact|photos|audit|deleteUser)/.test(l)), ['redact:vs_1', 'redact:vs_2', 'photos', 'audit', 'deleteUser']);
});

test('older replaced sessions (history) are redacted too, not just the latest row', async () => {
  const f = fake({ current: 'vs_3', history: ['vs_1', 'vs_2', 'vs_3'], sessions: [S('vs_1', 'requires_input'), S('vs_2', 'verified'), S('vs_3', 'requires_input')] });
  assert.equal((await deleteAccountCore(f.deps, UID)).status, 200);
  assert.deepEqual(redactions(f.log).sort(), ['redact:vs_1', 'redact:vs_2', 'redact:vs_3']);
});

test('sessions found only through client_reference_id are redacted', async () => {
  const f = fake({ current: 'vs_2', history: [], sessions: [S('vs_1', 'verified', { ref: UID }), S('vs_2', 'requires_input')] });
  await deleteAccountCore(f.deps, UID);
  assert.ok(f.log.includes('redact:vs_1'));
});

test('REGRESSION: non-empty history does not skip the legacy scan (metadata-only old session + one new tracked session)', async () => {
  const f = fake({ current: 'vs_new', history: ['vs_new'], sessions: [S('vs_old', 'verified'), S('vs_new', 'requires_input', { ref: UID })] });
  const r = await deleteAccountCore(f.deps, UID);
  assert.equal(r.status, 200);
  assert.deepEqual(redactions(f.log).sort(), ['redact:vs_new', 'redact:vs_old'], 'both sessions redacted before the account goes');
  assert.ok(f.log.indexOf('redact:vs_old') < f.log.indexOf('deleteUser'));
});

test('legacy scan ignores other users and pages through results', async () => {
  const f = fake({ current: 'vs_9', history: [], sessions: [S('vs_old', 'verified'), S('vs_9', 'requires_input')], unrelated: [S('vs_other', 'verified', { metadata: { user_id: 'someone-else' } })], listPageSize: 1 });
  assert.equal((await deleteAccountCore(f.deps, UID)).status, 200);
  const red = redactions(f.log);
  assert.ok(red.includes('redact:vs_old') && red.includes('redact:vs_9'));
  assert.ok(!red.includes('redact:vs_other'), 'never touches another user’s session');
});

test('legacy scan that cannot finish fails closed', async () => {
  const many = Array.from({ length: LEGACY_SCAN_PAGES + 2 }, (_, i) => S(`vs_x${i}`, 'verified', { metadata: { user_id: 'other' } }));
  const f = fake({ current: 'vs_9', history: ['vs_9'], sessions: [S('vs_9', 'verified')], unrelated: many, listPageSize: 1 });
  assert.deepEqual(await deleteAccountCore(f.deps, UID), { status: 502, body: { error: 'stripe_incomplete' } });
  assert.deepEqual(redactions(f.log), [], 'nothing is redacted until the full picture is known');
  neverDeleted(f.log);
});

test('has_more=true with an empty page is incomplete, never "done"', async () => {
  const f = fake({ listHasMoreEmpty: true });
  assert.deepEqual(await deleteAccountCore(f.deps, UID), { status: 502, body: { error: 'stripe_incomplete' } });
  neverDeleted(f.log);
});

test('malformed Stripe list/get payloads are rejected, not read as empty or valid', () => {
  assert.equal(parseList({ data: 'nope', has_more: false }), null);
  assert.equal(parseList({ data: [], has_more: 'false' }), null);
  assert.equal(parseList({ has_more: false }), null);
  assert.equal(parseList(null), null);
  assert.equal(parseList({ data: [{ id: 'vs_1' }], has_more: false }), null, 'an item without status/livemode is malformed');
  assert.deepEqual(parseList({ data: [], has_more: false }), { data: [], hasMore: false });
  assert.equal(parseSession({ id: 'vs_1', status: 'verified' }), null, 'livemode is required');
  assert.equal(parseSession({ id: '', status: 'verified', livemode: false }), null);
  assert.equal(parseSession({ id: 'vs_1', status: 'verified', livemode: false, redaction: 'x' }), null);
  assert.equal(parseSession({ id: 'vs_1', status: 'verified', livemode: false, metadata: [] }), null);
  assert.ok(parseSession({ id: 'vs_1', status: 'verified', livemode: true, redaction: null, metadata: { user_id: 'u' } }));
});

test('a get that returned 2xx but an unusable session blocks', async () => {
  const f = fake({ current: 'vs_1', history: ['vs_1'], getBody: { vs_1: null } });
  assert.equal((await deleteAccountCore(f.deps, UID)).status, 502);
  neverDeleted(f.log);
});

test('database read failures stop everything (they must not skip Stripe)', async () => {
  for (const dbReadFail of ['current', 'history'] as const) {
    const f = fake({ dbReadFail, current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified')] });
    assert.deepEqual(await deleteAccountCore(f.deps, UID), { status: 500, body: { error: 'db_error' } });
    assert.deepEqual(f.log, [], 'nothing touched');
  }
});

test('Stripe list failure fails closed', async () => {
  const f = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified')], listFail: true });
  assert.equal((await deleteAccountCore(f.deps, UID)).status, 502);
  neverDeleted(f.log);
});

test('a failed redaction of ANY session (even unverified) blocks deletion; the others are still attempted', async () => {
  const f = fake({ current: 'vs_2', history: ['vs_1', 'vs_2'], sessions: [S('vs_1', 'requires_input'), S('vs_2', 'verified')], redactCode: { vs_1: 400 } });
  assert.deepEqual(await deleteAccountCore(f.deps, UID), { status: 502, body: { error: 'stripe_failed' } });
  assert.ok(f.log.includes('redact:vs_2'), 'the healthy session is redacted so a retry has less to do');
  assert.ok(!f.log.includes('photos') && !f.log.includes('audit'));
  neverDeleted(f.log);
});

test('transient Stripe errors are retried once; a persistent one blocks', async () => {
  const ok = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified')], redactCode: { vs_1: [503, 200] } });
  assert.equal((await deleteAccountCore(ok.deps, UID)).status, 200);
  const bad = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified')], redactCode: { vs_1: 503 } });
  assert.equal((await deleteAccountCore(bad.deps, UID)).status, 502);
  const net = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified')], redactCode: { vs_1: 0 } });
  assert.equal((await deleteAccountCore(net.deps, UID)).status, 502);
});

test('lookup failure blocks', async () => {
  const f = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified')], getCode: { vs_1: 500 } });
  assert.deepEqual(await deleteAccountCore(f.deps, UID), { status: 502, body: { error: 'stripe_failed' } });
});

test('REGRESSION: a 404 is not proof of absence; it stops with stripe_context (wrong key/account/mode looks the same)', async () => {
  const gone = fake({ current: 'vs_gone', history: ['vs_gone'], sessions: [] });
  assert.deepEqual(await deleteAccountCore(gone.deps, UID), { status: 409, body: { error: 'stripe_context' } });
  neverDeleted(gone.log);
  const lateGone = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified')], redactCode: { vs_1: 404 } });
  assert.equal((await deleteAccountCore(lateGone.deps, UID)).status, 409);
  neverDeleted(lateGone.log);
});

test('REGRESSION: live session with only a test key (and the reverse) is refused before any Stripe call on it', async () => {
  const liveWithTestKey = fake({ mode: 'test', current: 'vs_live', history: ['vs_live'], historyLive: { vs_live: true }, sessions: [S('vs_live', 'verified', { livemode: true })] });
  assert.deepEqual(await deleteAccountCore(liveWithTestKey.deps, UID), { status: 409, body: { error: 'stripe_context' } });
  assert.ok(!liveWithTestKey.log.includes('get:vs_live') && !liveWithTestKey.log.includes('redact:vs_live'));
  neverDeleted(liveWithTestKey.log);
  const testWithLiveKey = fake({ mode: 'live', current: 'vs_t', history: ['vs_t'], historyLive: { vs_t: false }, sessions: [S('vs_t', 'verified')] });
  assert.equal((await deleteAccountCore(testWithLiveKey.deps, UID)).status, 409);
  const currentRowOnly = fake({ mode: 'test', current: 'vs_l', currentLive: true, sessions: [S('vs_l', 'verified', { livemode: true })] });
  assert.equal((await deleteAccountCore(currentRowOnly.deps, UID)).status, 409);
});

test('mixed history: one session in the other mode blocks the whole deletion; the matching one is not skipped silently', async () => {
  const f = fake({ mode: 'live', current: 'vs_b', history: ['vs_a', 'vs_b'], historyLive: { vs_a: false, vs_b: true }, sessions: [S('vs_a', 'verified'), S('vs_b', 'verified', { livemode: true })] });
  assert.equal((await deleteAccountCore(f.deps, UID)).status, 409);
  neverDeleted(f.log);
});

test('Stripe reporting a different mode than the key/records claims blocks', async () => {
  const f = fake({ mode: 'test', current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified', { livemode: true })] });
  assert.equal((await deleteAccountCore(f.deps, UID)).status, 409);
  neverDeleted(f.log);
  const wrongId = fake({ current: 'vs_1', history: ['vs_1'], getBody: { vs_1: S('vs_other', 'verified') } });
  assert.equal((await deleteAccountCore(wrongId.deps, UID)).status, 409);
});

test('unknown key type stops before touching Stripe or the account', async () => {
  const f = fake({ mode: 'unknown', current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified')] });
  assert.deepEqual(await deleteAccountCore(f.deps, UID), { status: 409, body: { error: 'stripe_context' } });
  assert.deepEqual(f.log, []);
});

test('REGRESSION: a canceled, unredacted session is NOT treated as erased; it blocks with stripe_unredactable (support route)', async () => {
  const f = fake({ current: 'vs_2', history: ['vs_1', 'vs_2'], sessions: [S('vs_1', 'canceled'), S('vs_2', 'verified')] });
  assert.deepEqual(await deleteAccountCore(f.deps, UID), { status: 409, body: { error: 'stripe_unredactable' } });
  assert.ok(f.log.includes('redact:vs_2'), 'the redactable one is still handled');
  assert.ok(!f.log.includes('redact:vs_1'), 'Stripe documents redaction only for requires_input and verified');
  neverDeleted(f.log);
});

test('a canceled session that Stripe already redacted is fine; processing sessions block as retryable', async () => {
  const redacted = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'canceled', { redaction: { status: 'redacted' } })] });
  assert.equal((await deleteAccountCore(redacted.deps, UID)).status, 200);
  assert.deepEqual(redactions(redacted.log), []);
  const proc = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'processing')] });
  assert.deepEqual(await deleteAccountCore(proc.deps, UID), { status: 502, body: { error: 'stripe_failed' } });
  const underway = fake({ current: 'vs_2', history: ['vs_2'], sessions: [S('vs_2', 'verified', { redaction: { status: 'processing' } })] });
  assert.equal((await deleteAccountCore(underway.deps, UID)).status, 200);
});

test('error precedence: context beats transient failure beats unredactable', async () => {
  const f = fake({ current: 'vs_3', history: ['vs_1', 'vs_2', 'vs_3'], sessions: [S('vs_1', 'canceled'), S('vs_2', 'verified'), S('vs_3', 'verified')], redactCode: { vs_2: 500 }, getBody: {} });
  assert.equal((await deleteAccountCore(f.deps, UID)).body.error, 'stripe_failed');
  const g = fake({ current: 'vs_3', history: ['vs_1', 'vs_3'], sessions: [S('vs_1', 'canceled')] }); // vs_3 is a 404
  assert.equal((await deleteAccountCore(g.deps, UID)).body.error, 'stripe_context');
});

test('account without any ID check deletes normally with stripe: none', async () => {
  const f = fake();
  assert.deepEqual(await deleteAccountCore(f.deps, UID), { status: 200, body: { ok: true, stripe: 'none', sessions: 0 } });
});

test('photo, audit-log and user-delete failures are reported and stop before the next step', async () => {
  const p = fake({ photosFail: true });
  assert.deepEqual(await deleteAccountCore(p.deps, UID), { status: 500, body: { error: 'photos_failed' } });
  assert.ok(!p.log.includes('audit')); neverDeleted(p.log);
  const a = fake({ auditFail: true });
  assert.deepEqual(await deleteAccountCore(a.deps, UID), { status: 500, body: { error: 'audit_failed' } });
  neverDeleted(a.log);
  const d = fake({ deleteFail: true });
  assert.deepEqual(await deleteAccountCore(d.deps, UID), { status: 500, body: { error: 'delete_failed' } });
});

test('retry after a partial failure succeeds (steps are repeatable)', async () => {
  const first = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified')], photosFail: true });
  assert.equal((await deleteAccountCore(first.deps, UID)).status, 500);
  const retry = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified', { redaction: { status: 'processing' } })] });
  assert.equal((await deleteAccountCore(retry.deps, UID)).status, 200);
});

test('collectSessionIds de-duplicates across the row, history and Stripe', async () => {
  const f = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified', { ref: UID })] });
  const r = await collectSessionIds(f.deps, UID);
  assert.ok('sessions' in r && [...r.sessions.keys()].join() === 'vs_1');
});

test('wording: no failure message or comment claims nothing was deleted, and no unsupported Stripe deadline is promised', () => {
  for (const file of ['src/app/delete-account.tsx', 'src/legal/documents.ts', 'supabase/functions/_shared/deleteCore.ts']) {
    const t = readFileSync(file, 'utf8');
    assert.doesNotMatch(t, /nothing was deleted|nothing was changed|Nothing was changed/i, file);
    assert.doesNotMatch(t, /(up to|within) (4|four|7|seven) days|can take up to 4/i, file);
  }
});

test('new Stripe sessions carry client_reference_id = user id', () => {
  assert.equal(sessionParams(UID).get('client_reference_id'), UID);
  assert.equal(sessionParams(UID).get('metadata[user_id]'), UID);
});

test('delete-account has an explicit gateway JWT check in config.toml', () => {
  const toml = readFileSync('supabase/config.toml', 'utf8');
  assert.match(toml, /\[functions\.delete-account\]\s*\nverify_jwt = true/);
  assert.match(toml, /\[functions\.identity-webhook\]\s*\nverify_jwt = false/, 'webhook stays unauthenticated (signed instead)');
});

test('record_consent is hardened and isolated (static check of the migration and schema)', () => {
  const migrations = ['supabase/migrations/20261129041406_create_account_consents.sql', 'supabase/migrations/20261129041422_record_account_consent.sql'];
  for (const file of ['applied consent migrations', 'supabase/schema.sql']) {
    const sql = file === 'applied consent migrations' ? migrations.map((path) => readFileSync(path, 'utf8')).join('\n') : readFileSync(file, 'utf8');
    const fn = sql.slice(sql.indexOf('function public.record_consent'), sql.indexOf('grant execute on function public.record_consent'));
    assert.match(fn, /security definer set search_path = ''/, file);
    assert.doesNotMatch(fn, /search_path = public/, file);
    assert.match(fn, /auth\.uid\(\) is null/, file);
    assert.match(fn, /p_adult is not true/, file);
    assert.match(fn, /values \(auth\.uid\(\)/, 'only ever writes the caller’s own row');
    assert.doesNotMatch(fn, /\binto consents\b|\bfrom consents\b|[^.]\bnow\(\)/, 'every object is schema-qualified');
    assert.match(sql, /revoke all on function public\.record_consent\(text, text, boolean\) from public, anon/, file);
    assert.match(sql, /alter table public\.consents enable row level security/, file);
    assert.match(sql, /revoke all on public\.consents from anon, authenticated;\s*\n(?:drop policy if exists consents_read_own on public\.consents;\s*\n)?create policy consents_read_own[^\n]*for select to authenticated using \(user_id = auth\.uid\(\)\)/, file);
  }
});
