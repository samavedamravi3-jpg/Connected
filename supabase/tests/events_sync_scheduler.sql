-- Checks for 20261129200000_events_sync_scheduler. Throwaway database only.
begin;
insert into vault.decrypted_secrets values ('events_sync_secret', 'correct-horse');
do $$
begin
  if public.events_sync_authorized('correct-horse') is not true then raise exception 'sched: right secret refused'; end if;
  if public.events_sync_authorized('wrong') then raise exception 'sched: wrong secret accepted'; end if;
  if public.events_sync_authorized('') then raise exception 'sched: empty secret accepted'; end if;
  if (select count(*) from cron.job where jobname = 'events-sync' and command = 'select public.run_events_sync()') <> 1 then raise exception 'sched: cron job missing'; end if;
  if public.run_events_sync() is null then raise exception 'sched: run returned nothing'; end if;

  -- app roles cannot call either function
  set local role authenticated;
  begin perform public.events_sync_authorized('correct-horse'); raise exception 'sched: authenticated can probe the secret'; exception when insufficient_privilege then null; end;
  begin perform public.run_events_sync(); raise exception 'sched: authenticated can trigger a sync'; exception when insufficient_privilege then null; end;
  reset role; set local role anon;
  begin perform public.events_sync_authorized('x'); raise exception 'sched: anon can probe the secret'; exception when insufficient_privilege then null; end;
  reset role;
  raise notice 'all checks passed';
end $$;
rollback;
