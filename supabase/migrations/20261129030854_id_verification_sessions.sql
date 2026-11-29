-- PREPARED FOR REVIEW, NOT APPLIED. Every Stripe Identity session ever opened for an account.
-- id_verifications keeps one row per user (the latest session), so replaced sessions were no longer tracked and
-- account deletion could only redact the latest one. The identity function writes here (best effort) and delete-account
-- redacts every id listed. Service role only: the app never reads or writes it. Holds ids and a flag, no ID images.
create table if not exists public.id_verification_sessions (
  session_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  livemode boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists id_verification_sessions_user_idx on public.id_verification_sessions (user_id);
alter table public.id_verification_sessions enable row level security;
revoke all on public.id_verification_sessions from anon, authenticated;
