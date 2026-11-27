import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { deleteAccountCore, collectSessionIds, LEGACY_SCAN_PAGES, type DeleteDeps, type StripeSessionInfo } from '../../../supabase/functions/_shared/deleteCore.ts';
import { sessionParams } from '../../../supabase/functions/_shared/identityCore.ts';

const UID = 'u-1';
type Sess = StripeSessionInfo;
const S = (id: string, status: string, extra: Partial<Sess> = {}): Sess => ({ id, status, metadata: { user_id: UID }, ...extra });

/** Fake Stripe + database. Each knob makes one step fail; `log` records what was called, in order. */
function fake(o: {
  current?: string | null; history?: string[]; sessions?: Sess[]; dbReadFail?: 'current' | 'history';
  redactCode?: Record<string, number | number[]>; getCode?: Record<string, number>; listFail?: boolean; listPageSize?: number;
  photosFail?: boolean; auditFail?: boolean; deleteFail?: boolean; unrelated?: Sess[];
} = {}) {
  const log: string[] = [];
  const all = [...(o.sessions ?? []), ...(o.unrelated ?? [])];
  const redactSeq = new Map<string, number[]>();
  const deps: DeleteDeps = {
    stripe: {
      get: async (id) => {
        log.push(`get:${id}`);
        if (o.getCode?.[id]) return { status: o.getCode[id], session: null };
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
        if (o.listFail) return { status: 500, data: [], hasMore: false };
        const pool = clientReferenceId ? all.filter((s) => (s as Sess & { ref?: string }).ref === clientReferenceId) : all;
        const size = o.listPageSize ?? 100;
        const start = startingAfter ? pool.findIndex((s) => s.id === startingAfter) + 1 : 0;
        const data = pool.slice(start, start + size);
        return { status: 200, data, hasMore: start + size < pool.length };
      },
    },
    db: {
      currentSession: async () => (o.dbReadFail === 'current' ? { error: true, sessionId: null } : { error: false, sessionId: o.current ?? null }),
      historySessions: async () => (o.dbReadFail === 'history' ? { error: true, ids: [] } : { error: false, ids: o.history ?? [] }),
      removePhotos: async () => { log.push('photos'); return !o.photosFail; },
      deidentifyAudit: async () => { log.push('audit'); return !o.auditFail; },
      deleteUser: async () => { log.push('deleteUser'); return !o.deleteFail; },
    },
  };
  return { deps, log };
}

const neverDeleted = (log: string[]) => assert.ok(!log.includes('deleteUser'), 'account must not be deleted');

test('happy path: every tracked session is redacted, then photos, audit, user, in that order', async () => {
  const f = fake({ current: 'vs_2', history: ['vs_1', 'vs_2'], sessions: [S('vs_1', 'canceled'), S('vs_2', 'verified')] });
  const r = await deleteAccountCore(f.deps, UID);
  assert.deepEqual(r, { status: 200, body: { ok: true, stripe: 'redaction_requested', sessions: 2 } });
  assert.deepEqual(f.log.filter((l) => /^(redact|photos|audit|deleteUser)/.test(l)), ['redact:vs_2', 'photos', 'audit', 'deleteUser']);
});

test('older replaced sessions (history) are redacted too, not just the latest row', async () => {
  const f = fake({ current: 'vs_3', history: ['vs_1', 'vs_2', 'vs_3'], sessions: [S('vs_1', 'requires_input'), S('vs_2', 'verified'), S('vs_3', 'requires_input')] });
  const r = await deleteAccountCore(f.deps, UID);
  assert.equal(r.status, 200);
  assert.deepEqual(f.log.filter((l) => l.startsWith('redact:')).sort(), ['redact:vs_1', 'redact:vs_2', 'redact:vs_3']);
});

test('sessions found only through client_reference_id are redacted', async () => {
  const f = fake({ current: 'vs_2', history: [], sessions: [{ ...S('vs_1', 'verified'), ref: UID } as Sess, S('vs_2', 'requires_input')] });
  await deleteAccountCore(f.deps, UID);
  assert.ok(f.log.includes('redact:vs_1'));
});

test('legacy account (no history): bounded metadata scan finds older sessions and ignores other users', async () => {
  const f = fake({ current: 'vs_9', history: [], sessions: [S('vs_old', 'verified'), S('vs_9', 'requires_input')], unrelated: [S('vs_other', 'verified', { metadata: { user_id: 'someone-else' } })], listPageSize: 1 });
  const r = await deleteAccountCore(f.deps, UID);
  assert.equal(r.status, 200);
  const red = f.log.filter((l) => l.startsWith('redact:'));
  assert.ok(red.includes('redact:vs_old') && red.includes('redact:vs_9'));
  assert.ok(!red.includes('redact:vs_other'), 'never touches another user’s session');
});

test('legacy scan that cannot finish fails closed', async () => {
  const many = Array.from({ length: LEGACY_SCAN_PAGES + 2 }, (_, i) => S(`vs_x${i}`, 'verified', { metadata: { user_id: 'other' } }));
  const f = fake({ current: 'vs_9', history: [], sessions: [S('vs_9', 'verified')], unrelated: many, listPageSize: 1 });
  const r = await deleteAccountCore(f.deps, UID);
  assert.deepEqual(r, { status: 502, body: { error: 'stripe_incomplete' } });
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
  const r = await deleteAccountCore(f.deps, UID);
  assert.deepEqual(r, { status: 502, body: { error: 'stripe_failed' } });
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

test('lookup failure for a session blocks; a 404 (Stripe has no such session) does not', async () => {
  const blocked = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'verified')], getCode: { vs_1: 500 } });
  assert.equal((await deleteAccountCore(blocked.deps, UID)).status, 502);
  const gone = fake({ current: 'vs_gone', history: ['vs_gone'], sessions: [] });
  const r = await deleteAccountCore(gone.deps, UID);
  assert.deepEqual(r, { status: 200, body: { ok: true, stripe: 'none', sessions: 1 } });
});

test('processing sessions block (Stripe refuses to redact them); canceled and already-redacted ones do not', async () => {
  const proc = fake({ current: 'vs_1', history: ['vs_1'], sessions: [S('vs_1', 'processing')] });
  assert.equal((await deleteAccountCore(proc.deps, UID)).status, 502);
  neverDeleted(proc.log);
  const done = fake({ current: 'vs_2', history: ['vs_1', 'vs_2'], sessions: [S('vs_1', 'canceled'), S('vs_2', 'verified', { redaction: { status: 'processing' } })] });
  const r = await deleteAccountCore(done.deps, UID);
  assert.equal(r.status, 200);
  assert.ok(!done.log.some((l) => l.startsWith('redact:')), 'nothing to redact again');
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
  const f = fake({ current: 'vs_1', history: ['vs_1'], sessions: [{ ...S('vs_1', 'verified'), ref: UID } as Sess] });
  assert.deepEqual(await collectSessionIds(f.deps, UID), { ids: ['vs_1'] });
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
  for (const file of ['supabase/migrations/20261127120000_consent_records.sql', 'supabase/schema.sql']) {
    const sql = readFileSync(file, 'utf8');
    const fn = sql.slice(sql.indexOf('function public.record_consent'), sql.indexOf('grant execute on function public.record_consent'));
    assert.match(fn, /security definer set search_path = ''/, file);
    assert.doesNotMatch(fn, /search_path = public/, file);
    assert.match(fn, /auth\.uid\(\) is null/, file);
    assert.match(fn, /p_adult is not true/, file);
    assert.match(fn, /values \(auth\.uid\(\)/, 'only ever writes the caller’s own row');
    assert.doesNotMatch(fn, /\binto consents\b|\bfrom consents\b|[^.]\bnow\(\)/, 'every object is schema-qualified');
    assert.match(sql, /revoke all on function public\.record_consent\(text, text, boolean\) from public, anon/, file);
    assert.match(sql, /revoke all on public\.consents from anon, authenticated;\s*\ncreate policy consents_read_own[^\n]*using \(user_id = auth\.uid\(\)\)/, file);
  }
});
