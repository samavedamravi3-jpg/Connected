# Security review: nationwide branch (2026-11-29)

Scope: Supabase RLS/functions, the assistant proxy, the mobile bundle, on-device data, events ingestion. Reference: Supabase RLS/function guidance and OWASP MASVS (storage, auth, network, platform). Not a certification and not a penetration test.

## Fixed in this branch
| Finding | Fix |
|---|---|
| `EXPO_PUBLIC_ASSISTANT_TOKEN` was bundled in the app and was the only gate to paid AI (`/assistant`, `/resume`, `/moderate`), limited per IP only. Anyone could extract it and spend the Anthropic/Groq budget. | Proxy now requires a **signed-in Supabase user** (`Authorization: Bearer <session token>`, verified with Supabase Auth, anonymous sessions refused, 60 s positive cache). Per-user budget: 30 requests / 10 min and 200 cost units / day (resume = 5). Per-IP limit kept (also bounds failed sign-in checks). No shared secret ships in the app. The profile-write function keeps its separate server-to-server token. |
| Previous account's profile, preferences, chosen city, requests and people cache stayed on the phone after sign-out or account switch. | `applySession` wipes `opendoor.state.v1`, `connected.area.v1`, `connected.nearby.v1`, in-memory state and the people cache when a known account signs out or is replaced (`src/lib/accountSwitch.ts`). |
| Unreviewed campus calendars were seeded live. | `event_sources.enabled` (default false); only UNC Charlotte on. Sync fetches enabled sources only; the events RPC hides disabled ones. |
| Server logs could contain AI error messages that quote user text. | Logs carry error kinds/status only. |

## Verified by tests (supabase/tests/security.sql, mutation-checked)
- A stranger cannot read other people's messages, requests, consents, ID checks, blocks, mutes, reports, drafts, or verification sessions, nor write into or spoof a chat, nor change another's request.
- A client cannot set `id_verified`, `verified`, `hidden`, forge `id_verifications` or `consents`, read the admin review queue, or write `event_sources`.
- Unverified users cannot send requests; a sender cannot accept their own request; request text cannot be rewritten.
- Hidden, blocked, unverified and non-discoverable people never appear in nearby results or direct profile reads (blocked users cannot see the blocker).
- `anon` cannot execute any security-definer function or read data; the list of client-callable security-definer functions is an exact allowlist (a new door fails the suite).
- Geographic queries: radius/page clamps, invalid coordinates, rate limit, six cities incl. AK/HI (nationwide.sql, nearby.sql, review_fixes.sql).
- Proxy auth (token shapes, anonymous, cache expiry, limits) and sign-out wipe: `serverAuth.test.ts`, `accountSwitch.test.ts`.

## Not verified / open
- Photo storage policies are covered by the existing schema policies and the older suites, not by a new cross-account upload test against real Supabase Storage (the local stub has no storage API).
- No device or phone testing yet (list in docs/nationwide.md / handoff).
- Stripe: webhook signature, replay and test/live separation are covered by earlier suites (id_gate) and the function code; not re-tested against live Stripe here.
- Crash/error monitoring: none by design. `legal.test.ts` forbids third-party analytics SDKs and the Privacy Policy says none is used. Logs go to Supabase/host logs, kind-only. Adding Sentry or similar is a policy decision for the founders.
- The proxy keeps its counters in memory: run one instance, or move them to a shared store before scaling out. Supabase Auth is asked once per token per minute.
- Existing installed builds that still send `x-app-token` will get 401 from the new proxy (AI assistant/resume/chat-check unavailable; the app falls back to built-in assistant, and chat AI-check fails closed). Ship the new build before or together with the proxy change, then rotate.
