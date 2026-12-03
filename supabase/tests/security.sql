-- Security regression checks: cross-account access, privilege escalation, hidden/blocked/non-discoverable users, anon access.
-- Throwaway database only (after local_stub.sql, schema.sql, migrations). One transaction, rolled back.
begin;
create function pg_temp.rows_or_err(q text) returns int language plpgsql as $$
declare n int; begin execute q; get diagnostics n = row_count; return n; exception when others then return -1; end $$;
create function pg_temp.as_user(u text) returns void language plpgsql as $$
begin reset role; perform set_config('request.jwt.claim.sub', u, true); set local role authenticated; end $$;

insert into auth.users (id, aud, role, email, created_at, updated_at)
select ('00000000-0000-4000-8000-0000000002' || lpad(i::text, 2, '0'))::uuid, 'authenticated', 'authenticated', 'sec' || i || '@example.invalid', now() - interval '3 days', now() from generate_series(1, 7) i;
-- 01 A, 02 B (A and B connected), 03 C (stranger), 04 D unverified, 05 E hidden, 06 F blocked by A, 07 G not discoverable, unconnected
insert into public.profiles (id, first_name, last_name, field, mode, meet_mode, availability, discoverable, share_mode, area_lat, area_lng, id_verified, hidden) values
  ('00000000-0000-4000-8000-000000000201', 'A', 'User', 'tech', 'seeking',  'either', '{week}', true,  'area', 35.23, -80.84, true,  false),
  ('00000000-0000-4000-8000-000000000202', 'B', 'User', 'tech', 'offering', 'either', '{week}', true,  'area', 35.24, -80.83, true,  false),
  ('00000000-0000-4000-8000-000000000203', 'C', 'User', 'tech', 'offering', 'either', '{week}', true,  'area', 35.25, -80.82, true,  false),
  ('00000000-0000-4000-8000-000000000204', 'D', 'User', 'tech', 'offering', 'either', '{week}', true,  'area', 35.26, -80.81, false, false),
  ('00000000-0000-4000-8000-000000000205', 'E', 'User', 'tech', 'offering', 'either', '{week}', true,  'area', 35.27, -80.80, true,  true),
  ('00000000-0000-4000-8000-000000000206', 'F', 'User', 'tech', 'offering', 'either', '{week}', true,  'area', 35.28, -80.79, true,  false),
  ('00000000-0000-4000-8000-000000000207', 'G', 'User', 'tech', 'offering', 'either', '{week}', false, 'area', 35.29, -80.78, true,  false);
insert into public.id_verifications (user_id, provider, session_id, status, livemode)
select p.id, 'stripe', 'vs_live_sec' || right(p.id::text, 3), 'verified', true from public.profiles p where p.id::text like '00000000-0000-4000-8000-000000000%' and p.id_verified;
insert into public.connection_requests (id, from_user, to_user, message, status) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000202', 'hi', 'accepted'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000203', '00000000-0000-4000-8000-000000000202', 'hello', 'requested');
insert into public.messages (request_id, sender, body) values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000201', 'private note');
insert into public.blocks (blocker, blocked) values ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000206');
insert into public.consents (user_id, terms_version, privacy_version, adult_confirmed) values ('00000000-0000-4000-8000-000000000202', 'v1', 'v1', true);
insert into public.mutes (muter, muted) values ('00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000203');
insert into public.reports (reporter, reported, reason) values ('00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000203', 'spam');

do $$
declare n int; names text; A text := '00000000-0000-4000-8000-000000000201'; B text := '00000000-0000-4000-8000-000000000202';
        C text := '00000000-0000-4000-8000-000000000203'; D text := '00000000-0000-4000-8000-000000000204';
begin
  ---------------- cross-account reads: C is a stranger to A and B's conversation
  perform pg_temp.as_user(C);
  select count(*) into n from public.messages;                         if n <> 0 then raise exception 'sec: C read % messages', n; end if;
  select count(*) into n from public.connection_requests where id = '00000000-0000-4000-8000-0000000000a1'; if n <> 0 then raise exception 'sec: C read A-B request'; end if;
  select count(*) into n from public.consents;                          if n <> 0 then raise exception 'sec: C read others'' consents'; end if;
  select count(*) into n from public.id_verifications where user_id <> C::uuid; if n <> 0 then raise exception 'sec: C read others'' id checks'; end if;
  select count(*) into n from public.blocks;                            if n <> 0 then raise exception 'sec: C read others'' blocks'; end if;
  select count(*) into n from public.mutes;                             if n <> 0 then raise exception 'sec: C read others'' mutes'; end if;
  if pg_temp.rows_or_err('select * from public.reports') <> -1 then raise exception 'sec: C could select reports'; end if;
  if pg_temp.rows_or_err('select * from public.id_verification_sessions') <> -1 then raise exception 'sec: C could select verification sessions'; end if;
  if pg_temp.rows_or_err('select * from public.profile_drafts where user_id <> ''' || C || '''') > 0 then raise exception 'sec: C read others'' drafts'; end if;
  -- C cannot write into A-B's chat, accept B's other request, or edit/delete anything of theirs
  if pg_temp.rows_or_err(format('insert into public.messages (request_id, sender, body) values (%L, %L, %L)', '00000000-0000-4000-8000-0000000000a1', C, 'intrude')) <> -1 then raise exception 'sec: C wrote into A-B chat'; end if;
  if pg_temp.rows_or_err(format('insert into public.messages (request_id, sender, body) values (%L, %L, %L)', '00000000-0000-4000-8000-0000000000a1', A, 'spoof')) <> -1 then raise exception 'sec: C spoofed A as sender'; end if;
  if pg_temp.rows_or_err('update public.connection_requests set status = ''declined'' where id = ''00000000-0000-4000-8000-0000000000a1''') > 0 then raise exception 'sec: C changed A-B request'; end if;
  if pg_temp.rows_or_err('delete from public.messages') > 0 then raise exception 'sec: C deleted messages'; end if;
  if pg_temp.rows_or_err(format('insert into public.connection_requests (from_user, to_user, message) values (%L, %L, %L)', A, B, 'spoof')) <> -1 then raise exception 'sec: C sent a request as A'; end if;
  if pg_temp.rows_or_err(format('insert into public.blocks (blocker, blocked) values (%L, %L)', B, A)) <> -1 and pg_temp.rows_or_err(format('select 1 from public.blocks where blocker = %L', B)) > 0 then raise exception 'sec: C created a block as B'; end if;

  ---------------- escalation: nobody can grant themselves verification, visibility, or admin data
  perform pg_temp.as_user(D);
  foreach names in array array['update public.profiles set id_verified = true where id = ''' || D || '''', 'update public.profiles set verified = true where id = ''' || D || '''',
    'update public.profiles set hidden = false where id = ''' || D || '''', 'delete from public.profiles where id = ''' || D || '''',
    format('insert into public.id_verifications (user_id, provider, session_id, status, livemode) values (%L, ''stripe'', ''vs_forged'', ''verified'', true)', D),
    'update public.id_verifications set status = ''verified'', livemode = true',
    format('insert into public.consents (user_id, terms_version, privacy_version, adult_confirmed) values (%L, ''v9'', ''v9'', true)', D),
    'select * from public.admin_review_queue', 'select * from public.id_verification_sessions', 'update public.event_sources set last_error = null'] loop
    if pg_temp.rows_or_err(names) > 0 then raise exception 'sec: escalation allowed: %', names; end if;
  end loop;
  select count(*) into n from public.profiles where id = D::uuid and (id_verified or verified); if n <> 0 then raise exception 'sec: D flags changed'; end if;
  -- unverified D cannot message or request (the ID gate)
  if pg_temp.rows_or_err(format('insert into public.connection_requests (from_user, to_user, message) values (%L, %L, %L)', D, B, 'let me in')) > 0 then raise exception 'sec: unverified D sent a request'; end if;
  -- a sender cannot accept their own request, a recipient cannot rewrite its text
  perform pg_temp.as_user(C);
  if pg_temp.rows_or_err('update public.connection_requests set status = ''accepted'' where id = ''00000000-0000-4000-8000-0000000000a2''') > 0 then raise exception 'sec: sender accepted own request'; end if;
  perform pg_temp.as_user(B);
  if pg_temp.rows_or_err('update public.connection_requests set message = ''edited'' where id = ''00000000-0000-4000-8000-0000000000a2''') > 0 then raise exception 'sec: request text rewritten'; end if;

  ---------------- the participants themselves still work (the denials above are not just a broken table)
  perform pg_temp.as_user(A);
  select count(*) into n from public.messages; if n <> 1 then raise exception 'sec: A cannot read own chat (%)', n; end if;
  perform pg_temp.as_user(B);
  select count(*) into n from public.consents; if n <> 1 then raise exception 'sec: B cannot read own consent'; end if;

  ---------------- hidden, blocked and non-discoverable people never surface
  perform pg_temp.as_user(A);
  select string_agg(first_name, ',' order by first_name) into names from public.nearby_profiles(35.25, -80.82, 25);
  if names is distinct from 'B,C' then raise exception 'sec: A sees % (want B,C: not D unverified, E hidden, F blocked, G non-discoverable)', names; end if;
  select count(*) into n from public.profiles where id in ('00000000-0000-4000-8000-000000000204', '00000000-0000-4000-8000-000000000205', '00000000-0000-4000-8000-000000000206', '00000000-0000-4000-8000-000000000207');
  if n <> 0 then raise exception 'sec: A can read % hidden/blocked/unverified/non-discoverable profiles directly', n; end if;
  -- the blocked person cannot see A either, nor send A anything
  perform pg_temp.as_user('00000000-0000-4000-8000-000000000206');
  select count(*) into n from public.profiles where id = A::uuid; if n <> 0 then raise exception 'sec: blocked F can read A'; end if;
  if pg_temp.rows_or_err(format('insert into public.connection_requests (from_user, to_user, message) values (%L, %L, %L)', '00000000-0000-4000-8000-000000000206', A, 'hi')) > 0 then raise exception 'sec: blocked F sent A a request'; end if;
  -- G (non-discoverable) becomes visible only once connected
  -- (B is connected to A and discoverable: visible; G is not connected: invisible, covered above)

  ---------------- signed-out callers get nothing
  reset role; set local role anon;
  foreach names in array array['select 1 from public.profiles', 'select 1 from public.messages', 'select 1 from public.connection_requests', 'select 1 from public.consents',
    'select * from public.nearby_profiles(35.2, -80.8, 25)', 'select * from public.nearby_external_events(35.2, -80.8, 25)', 'select public.record_consent(''v1'', ''v1'', true)'] loop
    if pg_temp.rows_or_err(names) > 0 then raise exception 'sec: anon got data from: %', names; end if;
  end loop;
  reset role;
  -- No function that anon or a client can call is a security-definer door that skips the checks: the allowlist is exact.
  select string_agg(p.proname, ',' order by p.proname) into names from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute');
  if names is not null then raise exception 'sec: anon can execute security-definer functions: %', names; end if;
  select string_agg(p.proname, ',' order by p.proname) into names from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')
      and p.proname not in ('alert_candidates','events_rate','has_connection','hidden_event_ids','is_blocked','is_participant','is_real_member','my_profile','nearby_profiles_rate','record_consent','set_my_area','set_nearby_alert_prefs');
  if names is not null then raise exception 'sec: unexpected client-callable security-definer functions: %', names; end if;
  ---------------- blocking stops contact, including in a chat that was already accepted
  insert into public.blocks (blocker, blocked) values (A::uuid, B::uuid);
  perform pg_temp.as_user(B);
  if pg_temp.rows_or_err(format('insert into public.messages (request_id, sender, body) values (%L, %L, %L)', '00000000-0000-4000-8000-0000000000a1', B, 'still there?')) <> -1 then raise exception 'sec: blocked B kept messaging A'; end if;
  perform pg_temp.as_user(A);
  if pg_temp.rows_or_err(format('insert into public.messages (request_id, sender, body) values (%L, %L, %L)', '00000000-0000-4000-8000-0000000000a1', A, 'one more')) <> -1 then raise exception 'sec: A messaged someone they blocked'; end if;
  reset role;
  delete from public.blocks where blocker = A::uuid and blocked = B::uuid;
  perform pg_temp.as_user(B);
  if pg_temp.rows_or_err(format('insert into public.messages (request_id, sender, body) values (%L, %L, %L)', '00000000-0000-4000-8000-0000000000a1', B, 'hello again')) <> 1 then raise exception 'sec: B cannot message after unblock'; end if;
  -- a pending request cannot be accepted across a block (C asked B, then C blocked B)
  reset role;
  insert into public.blocks (blocker, blocked) values (C::uuid, B::uuid);
  perform pg_temp.as_user(B);
  if pg_temp.rows_or_err('update public.connection_requests set status = ''accepted'' where id = ''00000000-0000-4000-8000-0000000000a2''') <> -1 then raise exception 'sec: B accepted a request across a block'; end if;
  if pg_temp.rows_or_err('update public.connection_requests set status = ''declined'' where id = ''00000000-0000-4000-8000-0000000000a2''') <> 1 then raise exception 'sec: B cannot decline across a block'; end if;
  reset role;

  raise notice 'security: all checks passed';
end $$;
rollback;
