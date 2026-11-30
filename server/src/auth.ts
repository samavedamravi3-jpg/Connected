// Verified-user authorization for the assistant server (pure + injectable fetch, so node:test covers it).
// The phone sends its Supabase session token; we ask Supabase Auth who it is. Nothing shared ships in the app.
import { createHash } from 'node:crypto';

export type Verify = (authorization: string | string[] | undefined) => Promise<string | null>;

/** Returns the user id for a valid Supabase access token, else null. Positive results are cached for 60 s. */
export function makeVerifier(supabaseUrl: string, publishableKey: string, fetchImpl: typeof fetch = fetch, now: () => number = Date.now): Verify {
  const cache = new Map<string, { id: string; until: number }>();
  return async (authorization) => {
    if (!supabaseUrl || !publishableKey || typeof authorization !== 'string') return null;
    const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(authorization);
    if (!m) return null;
    const key = createHash('sha256').update(m[1]).digest('hex');
    const hit = cache.get(key);
    if (hit && hit.until > now()) return hit.id;
    try {
      const res = await fetchImpl(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
        headers: { apikey: publishableKey, Authorization: `Bearer ${m[1]}` },
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return null;
      const u = (await res.json()) as { id?: unknown; is_anonymous?: unknown };
      if (typeof u.id !== 'string' || !u.id || u.is_anonymous === true) return null;
      if (cache.size > 5000) cache.clear();
      cache.set(key, { id: u.id, until: now() + 60_000 });
      return u.id;
    } catch {
      return null; // Auth unreachable: fail closed.
    }
  };
}

/** Sliding-window limiter with a cost per call: `windows` are [maxCost, windowMs] pairs, all must have room. */
export function makeLimiter(windows: [number, number][], now: () => number = Date.now) {
  const log = new Map<string, { t: number; cost: number }[]>();
  return (who: string, cost = 1): boolean => {
    const t = now();
    const longest = Math.max(...windows.map((w) => w[1]));
    const recent = (log.get(who) ?? []).filter((e) => t - e.t < longest);
    const ok = windows.every(([max, ms]) => recent.filter((e) => t - e.t < ms).reduce((s, e) => s + e.cost, 0) + cost <= max);
    if (ok) recent.push({ t, cost });
    log.set(who, recent);
    if (log.size > 10_000) for (const [k, v] of log) if (!v.length || t - v[v.length - 1].t > longest) log.delete(k);
    return ok;
  };
}
