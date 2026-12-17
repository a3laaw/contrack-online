/**
 * apply-partial-indexes.ts — بيئة الاختبار المعزولة حصرًا:
 * مخطط Prisma لا يعبّر عن الفهارس الجزئية (WHERE) — فـdb push ينشئ الفهارس الفريدة المطلقة
 * على أعمدة canonical في جدول الطلبات، وهنا تُستبدل بالجزئية بشرط status = 'pending'
 * تطابقًا للتصميم النهائي (قرار المالك: الطلب المعلق فقط يحجز معرّفاته — الرفض يحرّر الحجز
 * بقاءً لسجل الطلب، وبعد الاعتماد تنتقل الحماية لفهارس الشركات والمستخدمين).
 * عبارات الفهارس الجزئية هي نفسها محتوى ملف الهجرة المولّد للنشر (بلا تطبيق على أي قاعدة حقيقية).
 */
import { PrismaClient } from "@prisma/client";

const pdb = new PrismaClient();

/** إسقاط الفهارس المطلقة التي أنشأها db push من @unique (جدول الطلبات فقط) */
const DROPS = [
  `DROP INDEX IF EXISTS "registration_requests_requested_username_canonical_key"`,
  `DROP INDEX IF EXISTS "registration_requests_email_canonical_key"`,
  `DROP INDEX IF EXISTS "registration_requests_phone_canonical_key"`,
];

const INDEXES: { name: string; sql: string }[] = [
  {
    name: "users_username_canonical_key",
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS users_username_canonical_key ON "users"("username_canonical") WHERE "username_canonical" IS NOT NULL AND "username_canonical" <> ''`,
  },
  {
    name: "companies_email_canonical_key",
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS companies_email_canonical_key ON "companies"("email_canonical") WHERE "email_canonical" IS NOT NULL AND "email_canonical" <> ''`,
  },
  {
    name: "companies_phone_canonical_key",
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS companies_phone_canonical_key ON "companies"("phone_canonical") WHERE "phone_canonical" IS NOT NULL AND "phone_canonical" <> ''`,
  },
  {
    name: "registration_requests_requested_username_canonical_key (جزئية: pending)",
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS registration_requests_requested_username_canonical_key ON "registration_requests"("requested_username_canonical") WHERE status = 'pending'`,
  },
  {
    name: "registration_requests_email_canonical_key (جزئية: pending)",
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS registration_requests_email_canonical_key ON "registration_requests"("email_canonical") WHERE status = 'pending'`,
  },
  {
    name: "registration_requests_phone_canonical_key (جزئية: pending)",
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS registration_requests_phone_canonical_key ON "registration_requests"("phone_canonical") WHERE status = 'pending'`,
  },
];

for (const sql of DROPS) {
  await pdb.$executeRawUnsafe(sql);
}
console.log("الفهارس المطلقة على جدول الطلبات أُسقطت (أنشأها db push من @unique)");

for (const { name, sql } of INDEXES) {
  await pdb.$executeRawUnsafe(sql);
  console.log(`index ${name}: جاهز`);
}
await pdb.$disconnect();
console.log("الفهارس الجزئية مطبقة على البيئة المعزولة فقط — مطابقة لملف الهجرة المولّد");
