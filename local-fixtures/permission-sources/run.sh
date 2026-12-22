#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
cd "$here/../.."
pack=${LOCAL_PG_PACK:?Provide a local PostgreSQL 17 installation prefix}
B=$pack/usr/lib/postgresql/17/bin
export LD_LIBRARY_PATH="$pack/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
Q=$(mktemp -d /tmp/ct-sources-db.XXXXXX); started=0; webpid=''; fixture_route=''
clean() {
  if [ -n "$webpid" ]; then kill -TERM -- -"$webpid" 2>/tmp/ct-sources-kill.log || true; wait "$webpid" || true; fi
  tail -12 "$Q/app.log" || true
  if [ "$started" = 1 ]; then "$B/pg_ctl" -D "$Q/data" -m fast -w stop; fi
  if [ -n "$fixture_route" ]; then rm -rf "$fixture_route"; fi
  rm -rf "$Q"
}
trap clean EXIT
"$B/initdb" -L "$pack/usr/share/postgresql/17" -D "$Q/data" -A trust -U fixture --locale=C --encoding=UTF8 > "$Q/init.log"
"$B/pg_ctl" -D "$Q/data" -l "$Q/log" -o "-h 127.0.0.1 -k $Q -p 5707" -w start; started=1
"$B/psql" -Xqw -h 127.0.0.1 -p 5707 -U fixture -d postgres -v ON_ERROR_STOP=1 -c 'CREATE DATABASE ct_sources_dummy'
export DATABASE_URL='postgresql://fixture@127.0.0.1:5707/ct_sources_dummy' DIRECT_URL='postgresql://fixture@127.0.0.1:5707/ct_sources_dummy'
export AUTH_SECRET='synthetic-permission-sources-key-not-for-production' LOCAL_ADMIN_USERNAME=sourcesadmin LOCAL_ADMIN_PASSWORD=dummy-local-sources
./node_modules/.bin/prisma db push --skip-generate
bun scripts/seed-local-verify.ts
if [ "${MOUNTED_VIEW:-0}" = 1 ]; then
  mkdir src/app/permission-sources-local-fixture
  fixture_route=src/app/permission-sources-local-fixture
  cp "$here/mounted.tsx" "$fixture_route/page.tsx"
fi
setsid env NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=1250 node ./node_modules/next/dist/bin/next dev ${NEXT_DEV_BUNDLER:---webpack} --hostname 127.0.0.1 --port 3187 > "$Q/app.log" 2>&1 &
webpid=$!
for n in $(seq 1 20); do grep -q 'Ready in' "$Q/app.log" && break; sleep 1; done
node "$here/check.cjs"
