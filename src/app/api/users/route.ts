import { NextRequest } from "next/server";
import { db, sysDb } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { adminGuard, audit, jsonError, ok } from "@/lib/api-utils";
import { canonicalUsername } from "@/lib/identity";

/** تمييز تصادم المفتاح الأساسي (users_pkey — تخلف تسلسل id بعد استرجاع/ترحيل بيانات) عن تعارض اسم المستخدم */
function isPkeyViolation(e: unknown): boolean {
  const err = e as { code?: string; message?: string; meta?: unknown };
  if (err?.code !== "P2002") return false;
  const msg = String(err.message ?? "");
  const meta = JSON.stringify(err.meta ?? {});
  return msg.includes("users_pkey") || msg.includes("(`id`)") || meta.includes('"id"') || meta.includes("users_pkey");
}

function isUsernameViolation(e: unknown): boolean {
  const err = e as { code?: string; message?: string; meta?: unknown };
  if (err?.code !== "P2002") return false;
  const meta = JSON.stringify(err.meta ?? {});
  return meta.includes("username") || String(err.message ?? "").includes("username");
}

/** مزامنة تسلسل المفتاح الأساسي مع MAX(id) — الإصابة الموثقة للـ500 (سكربت التحقق المؤقت حُذف وفق البروتوكول) */
async function syncUsersIdSequence(): Promise<void> {
  await sysDb.$executeRawUnsafe(
    `SELECT setval(pg_get_serial_sequence('users','id'), COALESCE((SELECT MAX(id) FROM users), 1), (SELECT MAX(id) FROM users) IS NOT NULL)`
  );
}

/** قائمة المستخدمين — للمدير */
export async function GET(req: NextRequest) {
  const guard = await adminGuard(req);
  if ("response" in guard) return guard.response;

  const users = await db.user.findMany({
    where: { companyId: guard.user.companyId },
    select: {
      id: true,
      username: true,
      companyId: true,
      role: true,
      fullName: true,
      jobTitle: true,
      active: true,
      createdAt: true,
    },
    orderBy: { id: "asc" },
  });
  return ok({ users });
}

/** إنشاء مستخدم: {username, password, role: admin|secretary, fullName, jobTitle} */
export async function POST(req: NextRequest) {
  const guard = await adminGuard(req);
  if ("response" in guard) return guard.response;

  const body = (await req.json().catch(() => ({}))) as {
    username?: string;
    password?: string;
    role?: string;
    fullName?: string;
    jobTitle?: string;
  };
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  const role = String(body.role || "secretary");

  if (!username) return jsonError("اسم المستخدم مطلوب");
  if (password.length < 6) return jsonError("كلمة المرور يجب أن تكون 6 أحرف على الأقل");
  if (role !== "admin" && role !== "secretary") return jsonError("الدور غير صحيح (admin أو secretary)");

  // جولة الهوية (قرار المالك 16-12): المقارنة على الصيغة الموحدة — لا تكرار حتى باختلاف حالة الحروف
  // // والصفوف القديمة بلا موحد مخزن (canonical NULL) تُكشف بمطابقة غير حساسة لحالة الحروف — بلا تعبئة رجعية
  const cUsername = canonicalUsername(username);
  const exists = await db.user.findFirst({
    where: { OR: [{ usernameCanonical: cUsername }, { username: { equals: cUsername, mode: "insensitive" } }] },
    select: { id: true },
  });
  if (exists) return jsonError("اسم المستخدم موجود مسبقًا");

  const h = hashPassword(password);
  const doCreate = () =>
    db.user.create({
      data: {
        username,
        usernameCanonical: cUsername, // الصيغة الموحدة المخزنة — العرض يبقى النص الأصلي
        passwordHash: h.hash,
        salt: h.salt,
        role,
        fullName: String(body.fullName || ""),
        jobTitle: String(body.jobTitle || ""),
        companyId: guard.user.companyId, // SaaS: المستخدم الجديد داخل شركة السياق
      },
      select: { id: true, username: true, role: true, fullName: true, jobTitle: true, active: true },
    });

  let user;
  try {
    user = await doCreate();
  } catch (e) {
    if (isPkeyViolation(e)) {
      // الشفاء الذاتي للـ500 الموثق (تخلف users_id_seq): مزامنة التسلسل ثم إعادة المحاولة مرة واحدة
      await syncUsersIdSequence();
      try {
        user = await doCreate();
      } catch (e2) {
        if (isUsernameViolation(e2)) return jsonError("اسم المستخدم موجود مسبقًا");
        throw e2;
      }
    } else if (isUsernameViolation(e)) {
      // سباق نادر: findUnique مرّ ثم تعارض الاسم عند الإدراج — رسالة 400 واضحة لا 500
      return jsonError("اسم المستخدم موجود مسبقًا");
    } else {
      throw e;
    }
  }
  await audit(db, {
    username: guard.user.username,
    action: "إنشاء",
    entityType: "user",
    entityId: user.id,
    entityName: username,
  });
  return ok({ user }, 201);
}
