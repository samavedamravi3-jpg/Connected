#!/bin/bash
# LOCAL throwaway PostGIS only. Start it first:  docker run -d --name connected-sqltest -e POSTGRES_PASSWORD=pw postgis/postgis:16-3.4
# Never points at a real Supabase project. Exit status is that of psql itself (pipefail, no tail).
set -o pipefail
T=$(mktemp -d)
cd "$(dirname "$0")/.."
psqlf(){ docker exec -i connected-sqltest psql -U postgres -d "$1" -v ON_ERROR_STOP=1 -q -X; }
fail=0
setup(){
  docker exec connected-sqltest psql -U postgres -q -c "drop database if exists $1" -c "create database $1" || return 1
  psqlf $1 < supabase/tests/local_stub.sql >/dev/null 2>$T/err.txt || { echo "STUB FAIL"; head -3 $T/err.txt; return 1; }
  if [ "$2" = schema_then_migrations ]; then psqlf $1 < supabase/schema.sql >/dev/null 2>$T/err.txt || { echo "SCHEMA FAIL"; grep -v NOTICE $T/err.txt | head -3; return 1; }; fi
  # schema.sql is the current snapshot. Reconstruct the state before the one-time consent CREATE migration
  # only inside this freshly created throwaway database, then replay the exact recorded migration statements.
  psqlf "$1" <<< 'drop function if exists public.record_consent(text,text,boolean); drop table if exists public.consents;' >/dev/null 2>$T/err.txt || { echo "CONSENT BASELINE FAIL"; head -3 $T/err.txt; return 1; }
  for m in supabase/migrations/*.sql; do sed "/^create extension/d" $m | psqlf $1 >/dev/null 2>$T/err.txt || { echo "MIGRATION FAIL $m"; grep -v NOTICE $T/err.txt | head -3; return 1; }; done
}
echo "### A: stub -> schema.sql -> all migrations"
if setup ta schema_then_migrations; then echo "A setup OK"; else echo "A setup FAILED"; exit 1; fi
for t in id_gate consent moderation nearby review_fixes external_events events_sync_scheduler nationwide security; do
  psqlf ta < supabase/tests/$t.sql >$T/out_$t.txt 2>&1; rc=$?   # status of psql itself, not of a pipe
  if [ $rc -eq 0 ] && grep -q "all checks passed" $T/out_$t.txt; then echo "PASS $t (psql exit 0)"; else echo "FAIL $t (psql exit $rc)"; grep -v NOTICE $T/out_$t.txt | tail -4; fail=1; fi
done
exit $fail
