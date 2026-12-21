set -euo pipefail
cd "$RUNNER_TEMP/r3-candidate"
pg_bin=$(find /usr/lib/postgresql -name initdb -type f | sort -V | tail -1)
test -x "$pg_bin"
pg_bin=${pg_bin%/initdb}
chrome=$(command -v google-chrome || command -v chromium)
test -x "$chrome"
fixture=$(mktemp -d "$RUNNER_TEMP/r3-db.XXXXXX")
webpid=''
clean(){
  if [ -n "$webpid" ]; then kill "$webpid" || true; wait "$webpid" || true; fi
  if [ -f "$fixture/data/postmaster.pid" ]; then "$pg_bin/pg_ctl" -D "$fixture/data" -m fast -w stop || true; fi
  rm -rf "$fixture"
}
trap clean EXIT
"$pg_bin/initdb" -D "$fixture/data" -A trust -U fixture --locale=C --encoding=UTF8 > "$fixture/init.log"
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" -o "-h 127.0.0.1 -k $fixture -p 5697" -w start
"$pg_bin/createdb" -h 127.0.0.1 -p 5697 -U fixture r3_dummy
export DATABASE_URL='postgresql://fixture@127.0.0.1:5697/r3_dummy'
export DIRECT_URL="$DATABASE_URL"
export LOCAL_ADMIN_USERNAME=r3fixture LOCAL_ADMIN_PASSWORD=dummy-local-profile
node_modules/.bin/prisma db push --skip-generate
bun scripts/seed-local-verify.ts
npm install --prefix "$fixture/browser" --ignore-scripts --no-audit --no-fund playwright-core@1.66.1
HOSTNAME=127.0.0.1 PORT=3178 NODE_ENV=production node .next/standalone/server.js > "$fixture/next.log" 2>&1 &
webpid=$!
started=0
for i in $(seq 1 25); do
  if curl -fsS --max-time 3 http://127.0.0.1:3178/ -o "$fixture/entry.html"; then started=1; break; fi
  sleep 1
done
if [ "$started" -ne 1 ]; then tail -30 "$fixture/next.log"; exit 1; fi
export NODE_PATH="$fixture/browser/node_modules" CHROME_PATH="$chrome" SMOKE_DIR="$fixture"
node "$GITHUB_WORKSPACE/.github/scripts/r3-optimized-browser.cjs"
