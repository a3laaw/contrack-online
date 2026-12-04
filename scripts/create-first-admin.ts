/**
 * create-first-admin.ts — سكربت يدوي لمرة واحدة (M8-د):
 * إنشاء أول مستخدم (مدير النظام developer) من متغيرات البيئة حصرًا —
 * لا يُزرع أي مستخدم تلقائيًا في الإنتاج بعد إزالة البذر الذاتي من login.
 *
 * التشغيل (على الإنتاج أو محليًا):
 *   CREATE_ADMIN_USERNAME=<اسم المستخدم> CREATE_ADMIN_PASSWORD=<كلمة السر> bun scripts/create-first-admin.ts
 *
 * القواعد:
 *  • اسم المستخدم 3 أحرف فأكثر بلا فراغات.
 *  • كلمة السر 8 أحرف فأكثر (أقوى من قاعدة 6 لأن هذا حساب النظام).
 *  • يرفض إن كان الاسم محجوزًا — لا يعدّل مستخدمًا قائمًا ولا يكشف وجوده.
 *  • لا يطبع ولا يسجل كلمة السر في أي مكان.
 */
import crypto from "crypto";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

function hashPassword(password: string, salt?: string) {
  const s = salt || crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(password, Buffer.from(s, "hex"), 200000, 32, "sha256").toString("hex");
  return { salt: s, hash };
}

async function main(): Promise<void> {
  const username = (process.env.CREATE_ADMIN_USERNAME || "").trim();
  const password = process.env.CREATE_ADMIN_PASSWORD || "";
  const fullName = (process.env.CREATE_ADMIN_FULLNAME || "مدير النظام").trim();

  if (!username || /\s/.test(username) || username.length < 3) {
    console.error("خطأ: اضبط CREATE_ADMIN_USERNAME (3 أحرف فأكثر وبلا فراغات).");
    process.exit(1);
  }
  if (password.length < 8) {
    console.error("خطأ: اضبط CREATE_ADMIN_PASSWORD (8 أحرف فأكثر على الأقل لحساب النظام).");
    process.exit(1);
  }

  const exists = await db.user.findUnique({ where: { username }, select: { id: true } });
  if (exists) {
    console.error(`الاسم «${username}» محجوز مسبقًا — لا إنشاء ولا تعديل. اختر اسمًا آخر.`);
    process.exit(1);
  }

  const h = hashPassword(password);
  const created = await db.user.create({
    data: {
      username,
      passwordHash: h.hash,
      salt: h.salt,
      role: "developer",
      fullName,
      jobTitle: "مدير النظام",
    },
    select: { id: true, username: true, role: true },
  });
  console.log(`تم إنشاء مستخدم النظام #${created.id} «${created.username}» بدور ${created.role}.`);
  console.log("احرص على مسح متغيرات البيئة المستخدمة بعد الانتهاء.");
}

main()
  .catch((e) => {
    console.error("فشل الإنشاء:", e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
