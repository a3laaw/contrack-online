/**
 * create-test-db-r32.ts — قاعدة اختبار معزولة فارغة باسم فريد في كل تشغيل (بند 3):
 *   الاسم: contrack_t_<UTC yyyymmddhhmmss>_<6 عشوائي> — يولَّد ويُتحقق عدم وجوده قبل الإنشاء؛
 *   بعد الإنشاء يتم **الاتصال بالقاعدة الجديدة نفسها** (لا بقاعدة الصيانة postgres) والتحقق من:
 *     1) الهوية: current_database() = الاسم المطلوب حرفيًا (وليس postgres ولا أي قاعدة أخرى)؛
 *     2) الفراغ: صفر جداول مستخدم في كل المخططات غير النظامية؛
 *     3) العزل: الاتصال حصرًا بالقاعدة الجديدة وعدم وجود أي جداول/بيانات سابقة فيها.
 *   أي تعذر تأكيد الهوية أو العزل أو الفراغ ⇒ وقف فوري بلا متابعة (بلا مخطط وبلا بذر).
 *   ممنوع إعادة الضبط أو إعادة الاستخدام: كل قاعدة تُنشأ مرة واحدة وتُستخدم في هذا التشغيل حصرًا،
 *   واسمها يُكتب في .test-db-r32 (ملف تشغيل محلي — مستثنى من الباتش). لا مساس بأي قاعدة قائمة.
 *   bun scripts/create-test-db-r32.ts
 */
import { SQL } from "bun";
import * as fs from "node:fs";

const MAINT = "postgres://contrack@localhost:5433/postgres";
const PORT = 5433;
const maint = new SQL(MAINT);

const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14); // UTC yyyymmddhhmmss
const rnd = Math.random().toString(36).slice(2, 8);
const NAME = `contrack_t_${stamp}_${rnd}`;

function abort(msg: string) {
  console.error(`وقف (بند 3): ${msg}`);
  maint.end();
  process.exit(1);
}

// وقف عند الوجود: التصادم النظري يوقف التشغيل بلا أي تغيير
const exists = await maint`SELECT 1 FROM pg_database WHERE datname = ${NAME}`;
if (exists.length > 0) abort(`قاعدة باسم ${NAME} موجودة أصلًا — لا إنشاء ولا تغيير`);

await maint`CREATE DATABASE ${maint(NAME)}`;

// === التحقق بالاتصال بالقاعدة الجديدة نفسها (لا بقاعدة الصيانة) ===
const own = new SQL(`postgres://contrack@localhost:${PORT}/${NAME}`);

// 1) الهوية: قاعدة الاتصال هي الاسم الجديد حرفيًا
const idRows = await own`SELECT current_database() AS db`;
const identity = idRows[0]?.db;
if (identity !== NAME) {
  await own.end();
  abort(`فشل تأكيد الهوية: current_database=${identity} والمطلوب ${NAME}`);
}

// 2) العزل + 3) الفراغ: صفر جداول مستخدم في كل المخططات غير النظامية، وصفر صفوف في أي جدول بيانات وهمي
const tblRows = await own`
  SELECT count(*)::int AS n
  FROM information_schema.tables
  WHERE table_schema NOT IN ('pg_catalog', 'information_schema')`;
const tables = tblRows[0]?.n ?? -1;
if (tables !== 0) {
  await own.end();
  abort(`فشل تأكيد الفراغ/العزل: القاعدة ${NAME} بها ${tables} جدولًا مستخدمًا`);
}
const schemata = await own`
  SELECT count(*)::int AS n FROM information_schema.schemata
  WHERE schema_name NOT IN ('pg_catalog', 'pg_toast', 'information_schema', 'public')`;
const extraSchemas = schemata[0]?.n ?? -1;
if (extraSchemas !== 0) {
  await own.end();
  abort(`فشل تأكيد العزل: مخططات غير متوقعة في ${NAME} (${extraSchemas})`);
}

const others = await maint`
  SELECT datname FROM pg_database WHERE datname LIKE 'contrack_t_%' AND datname != ${NAME} ORDER BY datname DESC LIMIT 5`;
fs.writeFileSync(".test-db-r32", `${NAME}\n`);
console.log(`قاعدة الاختبار المعزولة: ${NAME}`);
console.log(`تأكيد بالاتصال بها نفسها: الهوية ✓ (${identity}) — الفراغ ✓ (0 جداول) — العزل ✓ (لا مخططات غريبة)`);
console.log(`قواعد اختبار سابقة (للعرض فقط — لا إعادة استخدام ولا حذف): ${others.map((o) => o.datname).join(", ") || "لا شيء"}`);
await own.end();
await maint.end();
