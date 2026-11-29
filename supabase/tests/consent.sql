-- Checks for the 20261129041406_create_account_consents and 20261129041422_record_account_consent migrations.
-- NOT run against production. Run after local_stub.sql,
-- schema.sql and the migration, as the postgres role, in a throwaway database:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/consent.sql
-- One transaction, rolled back. Covers: adult confirmation, caller-only writes, isolation between users, no direct writes.
begin;
insert into auth.users (id, aud, role, email) values
  ('00000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'consent-d1@example.invalid'),
  ('00000000-0000-4000-8000-0000000000d2', 'authenticated', 'authenticated', 'consent-d2@example.invalid');

do $$
declare n int; v text;
begin
  -- the function must run with an empty search_path
  if not exists (select 1 from pg_proc where oid = 'public.record_consent(text,text,boolean)'::regprocedure and proconfig @> array['search_path=""']) then
    raise exception 'consent: search_path is not pinned to empty';
  end if;

  -- signed out: refused
  perform set_config('request.jwt.claim.sub', '', true);
  set local role authenticated;
  begin perform public.record_consent('v1', 'v1', true); raise exception 'consent: signed-out call was allowed';
  exception when others then if sqlerrm not like '%not signed in%' then raise; end if; end;

  -- user D1: adult false / null refused; bad versions refused
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000d1', true);
  begin perform public.record_consent('v1', 'v1', false); raise exception 'consent: adult=false was accepted';
  exception when others then if sqlerrm not like '%adult confirmation required%' then raise; end if; end;
  begin perform public.record_consent('v1', 'v1', null); raise exception 'consent: adult=null was accepted';
  exception when others then if sqlerrm not like '%adult confirmation required%' then raise; end if; end;
  begin perform public.record_consent('', 'v1', true); raise exception 'consent: empty terms version accepted';
  exception when others then if sqlerrm not like '%bad version%' then raise; end if; end;
  begin perform public.record_consent('v1', repeat('x', 33), true); raise exception 'consent: oversized version accepted';
  exception when others then if sqlerrm not like '%bad version%' then raise; end if; end;
  select count(*) into n from public.consents; if n <> 0 then raise exception 'consent: a refused call left a row'; end if;

  -- D1 accepts; D2 accepts a different version
  perform public.record_consent('2026-11-27', '2026-11-27', true);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000d2', true);
  perform public.record_consent('2027-01-01', '2027-01-01', true);

  -- each user sees only their own row
  select count(*), min(terms_version) into n, v from public.consents;
  if n <> 1 or v <> '2027-01-01' then raise exception 'consent: user D2 sees % rows / %', n, v; end if;

  -- no direct writes at all
  begin insert into public.consents (user_id, terms_version, privacy_version, adult_confirmed) values ('00000000-0000-4000-8000-0000000000d2', 'x', 'x', true);
    raise exception 'consent: direct insert was allowed'; exception when insufficient_privilege then null; end;
  begin update public.consents set terms_version = 'hacked'; raise exception 'consent: direct update was allowed';
  exception when insufficient_privilege then null; end;
  begin delete from public.consents; raise exception 'consent: direct delete was allowed';
  exception when insufficient_privilege then null; end;

  -- anon cannot call it or read the table
  set local role anon;
  begin perform public.record_consent('v1', 'v1', true); raise exception 'consent: anon could call record_consent';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.consents; raise exception 'consent: anon could read consents';
  exception when insufficient_privilege then null; end;
  reset role;

  -- re-accepting updates the same row (one row per user, time restamped by the server)
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000d1', true);
  set local role authenticated;
  perform public.record_consent('2027-02-02', '2027-02-02', true);
  reset role;
  select count(*) into n from public.consents where user_id = '00000000-0000-4000-8000-0000000000d1' and terms_version = '2027-02-02'; 
  if n <> 1 then raise exception 'consent: re-accept did not update the row'; end if;

  -- deleting the user removes the consent record
  delete from auth.users where id = '00000000-0000-4000-8000-0000000000d1';
  select count(*) into n from public.consents where user_id = '00000000-0000-4000-8000-0000000000d1';
  if n <> 0 then raise exception 'consent: row survived account deletion'; end if;
end $$;
rollback;
select 'consent: all checks passed' as result;
