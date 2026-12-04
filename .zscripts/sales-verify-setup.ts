/**
 * sales-verify setup — إنشاء مستخدم مطوّر للتحقق الحي (قاعدة فارغة) — بنفس hashPassword (auth.ts).
 * لا يمس أي شركة — مطوّر فقط لتمرير بوابة إنشاء الشركات.
 */
import { PrismaClient } from "@prisma/client";
import { randomBytes, pbkdf2Sync } from "node:crypto";

const sys = new PrismaClient();

function hashPassword(password: string, salt?: string) {
  const s = salt || randomBytes(16).toString("hex");
  const hash = pbkdf2Sync(password, Buffer.from(s, "hex"), 200000, 32, "sha256").toString("hex");
  return { salt: s, hash };
}

async function main() {
  const existing = await sys.user.findUnique({ where: { username: "devcheck" }, select: { id: true } });
  if (existing) {
    console.log("devcheck exists");
    return;
  }
  // (M8-و) كلمة مرور من متغير البيئة حصرًا — لا سر مكتوب في السكربت
  const pw = process.env.VERIFY_DEV_PASSWORD || "";
  if (pw.length < 8) {
    console.error("اضبط VERIFY_DEV_PASSWORD (8 أحرف فأكثر) قبل التشغيل.");
    process.exit(1);
  }
  const h = hashPassword(pw);
  const dev = await sys.user.create({
    data: {
      username: "devcheck",
      passwordHash: h.hash,
      salt: h.salt,
      role: "developer",
      fullName: "متحقق المبيعات",
    },
  });
  console.log("created developer", dev.id);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => sys.$disconnect());
