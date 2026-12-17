#!/usr/bin/env bash
# run-r32.sh — دورة تشغيل دفعة R3.2 على النسخة المعزولة (repo-r3 @ 3cea8a4+ باتش R3/R3.1):
#   pg المضمّن 5433 → قاعدة اختبار فريدة معزولة فارغة (بند 3: بلا reset وبلا إعادة استخدام)
#   → db push على القاعدة الفارغة حصرًا → خادم 3100 → بذر المطور + شركة الأساس فقط → مرجع القبول.
set -e
cd /home/z/my-project/contrack-isolated/repo-r3

echo '=== 1) Postgres المضمّن ==='
bun scripts/dev-postgres.ts 2>&1 | tail -1

echo '=== 2) قاعدة اختبار فريدة معزولة فارغة (وقف عند الوجود/عدم العزل) ==='
bun scripts/create-test-db-r32.ts
DB=$(head -1 .test-db-r32)
echo "DATABASE_URL=postgresql://contrack@localhost:5433/${DB}" > .env
echo "DIRECT_URL=postgresql://contrack@localhost:5433/${DB}" >> .env

echo '=== 3) عميل Prisma + مخطط على القاعدة الفارغة حصرًا (بلا --force-reset وبلا هجرة على أي قاعدة أخرى) ==='
bunx prisma generate >/dev/null 2>&1
bunx prisma db push --skip-generate 2>&1 | tail -1
bun scripts/apply-partial-indexes.ts 2>&1 | tail -1
bun scripts/seed-r3-batch.ts 1 2>&1 | tail -1

echo '=== 4) إقلاع الخادم على 3100 ==='
pkill -f 'next dev -p 3100' 2>/dev/null || true
sleep 2
rm -rf .next
# REGISTER_MAX_PER_WINDOW: تجاوز معزول لحد معدل التسجيل (الافتراضي بالكود 5 — الإنتاج بلا المتغير)
(env -u DATABASE_URL REGISTER_MAX_PER_WINDOW=100000 ./node_modules/.bin/next dev -p 3100 > /tmp/next-dev-r32.log 2>&1 &)
for i in $(seq 1 90); do
  sleep 2
  code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3100/api/auth/login -X POST -H 'Content-Type: application/json' -d '{"username":"dev","password":"Pass@12345"}' 2>/dev/null || echo 000)
  if [ "$code" = "200" ]; then echo "SERVER READY (~$((i*2))s)"; break; fi
done

echo '=== 5) بذر شركة «الأساس فقط» من الصفر عبر مسار التسجيل الحقيقي ==='
bun scripts/seed-r3-batch.ts 2 2>&1 | tail -2

echo '=== 6) مرجع قبول R3.2 (البنود 1-4 + الثوابت) ==='
bun scripts/test-r32.ts
