set -euo pipefail
cd "$RUNNER_TEMP/r51-candidate"
test "$(git rev-parse HEAD)" = "$CANDIDATE"
pg_bin=$(find /usr/lib/postgresql -name initdb -type f | sort -V | tail -1)
test -x "$pg_bin"
pg_bin=${pg_bin%/initdb}
chrome=$(command -v google-chrome || command -v chromium)
test -x "$chrome"
fixture=$(mktemp -d "$RUNNER_TEMP/r51-db.XXXXXX")
webpid=''
clean(){
  if [ -n "$webpid" ]; then kill "$webpid" || true; wait "$webpid" || true; fi
  if [ -f "$fixture/data/postmaster.pid" ]; then "$pg_bin/pg_ctl" -D "$fixture/data" -m fast -w stop || true; fi
  rm -rf "$fixture"
}
trap clean EXIT
"$pg_bin/initdb" -D "$fixture/data" -A trust -U fixture --locale=C --encoding=UTF8 > "$fixture/init.log"
"$pg_bin/pg_ctl" -D "$fixture/data" -l "$fixture/postgres.log" -o "-h 127.0.0.1 -k $fixture -p 5707" -w start
"$pg_bin/createdb" -h 127.0.0.1 -p 5707 -U fixture ct_sources_dummy
export DATABASE_URL='postgresql://fixture@127.0.0.1:5707/ct_sources_dummy'
export DIRECT_URL="$DATABASE_URL"
export LOCAL_ADMIN_USERNAME=sourcesadmin LOCAL_ADMIN_PASSWORD=dummy-local-sources
node_modules/.bin/prisma db push --skip-generate
bun scripts/seed-local-verify.ts
npm install --prefix "$fixture/browser" --ignore-scripts --no-audit --no-fund playwright-core@1.66.1
# Standalone output does not automatically copy these assets on a generic runner.
test -f .next/standalone/server.js
mkdir -p .next/standalone/.next
cp -a .next/static .next/standalone/.next/static
if [ -d public ]; then cp -a public .next/standalone/public; fi
HOSTNAME=127.0.0.1 PORT=3187 NODE_ENV=production node .next/standalone/server.js > "$fixture/next.log" 2>&1 &
webpid=$!
ready=0
for i in $(seq 1 25); do
  if curl -fsS --max-time 3 http://127.0.0.1:3187/ -o "$fixture/entry.html"; then ready=1; break; fi
  sleep 1
done
if [ "$ready" -ne 1 ]; then tail -30 "$fixture/next.log"; exit 1; fi
mkdir -p "$fixture/visuals"
# Run candidate's exact full-navigation assertions. Only redirect screenshot output to local scratch.
sed 's|/downloads/|./visuals/|g' local-fixtures/permission-sources/check.cjs > "$fixture/check.cjs"
export NODE_PATH="$PWD/node_modules:$fixture/browser/node_modules" LOCAL_CHROME="$chrome"
unset MOUNTED_VIEW WITHOUT_BROWSER
cd "$fixture"
node ./check.cjs
test -s visuals/ct-permission-sources-desktop.png
test -s visuals/ct-permission-sources-mobile.png
test -s visuals/ct-permission-sources-mobile-scrolled.png
sha256sum visuals/*.png
