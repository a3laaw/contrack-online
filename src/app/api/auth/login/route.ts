import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  verifyPassword,
  issueToken,
  sessionCookieOptionsFor,
  SESSION_COOKIE,
} from "@/lib/auth";
import { subscriptionGate } from "@/lib/saas-guard";
import {
  MAX_ATTEMPTS,
  attemptKey,
  clearAttempts,
  clientIp,
  lockState,
  registerFailedAttempt,
} from "@/lib/login-rate-limit";
import { audit, jsonError, ok } from "@/lib/api-utils";
import { ensureSeedData } from "@/lib/seed-defaults";
import { forCompany } from "@/lib/db";
import { permsForUser } from "@/lib/auth";
import { enabledModuleCodes, hasContractingArchive } from "@/lib/modules-server";
import { seedCompanyModules } from "@/lib/modules-server";
import { MODULE_CATALOG } from "@/lib/modules-catalog";
import { ensurePostingRules } from "@/lib/posting-rules-server";
import { canonicalUsername } from "@/lib/identity";
import { CRM_PILOT_ROLE, crmPilotEnvironment } from "@/lib/permissions-v4-pilot-config";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { username?: string; password?: string };
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  if (!username || !password) return jsonError("أدخل اسم المستخدم وكلمة المرور");

  // المرحلة 2/أ — حدّ المحاولات من جهة الخادم (المستخدم + عنوان IP) بقفل مؤقت
  // (M8-ج) التخزين في جدول قاعدة البيانات — القفل فعّال عبر كل نسخ Vercel
  const ip = clientIp(req);
  const key = attemptKey(username, ip);
  const lock = await lockState(key);
  if (lock.locked) {
    const mins = Math.max(1, Math.ceil(lock.retryAfterSec / 60));
    await audit(db, {
      username,
      action: "دخول مرفوض — قفل مؤقت",
      entityType: "auth",
      entityName: `${username} · ${ip}`,
    });
    return jsonError(
      `تم تجاوز عدد المحاولات المسموح بها (${MAX_ATTEMPTS}). الحساب مقفول مؤقتًا — حاول بعد ${mins} دقيقة.`,
      429
    );
  }

  // (إصلاح عطل M8-د — الأمان) حذف البذر التلقائي لمستخدمي النظام الافتراضيين —
  // قاعدة إنتاج فاضية لا تولد مستخدمين تلقائيًا إطلاقًا.
  // أول مدير يُنشأ بسكربت يدوي لمرة واحدة من متغيرات البيئة:
  //   CREATE_ADMIN_USERNAME=… CREATE_ADMIN_PASSWORD=… bun scripts/create-first-admin.ts

  // تهيئة أول تشغيل: قاعدة بلا شركة تعني توكن بسياق 0 (المطوّر حصرًا) فتتحول كل
  // الطلبات المتبقية إلى 401 دائمًا — لذا عند خلو جدول الشركات ننشئ «الشركة الرئيسية»،
  // نربط بها كل مستخدم بلا شركة (غير المطور)، ونزر كل الأنشطة المتاحة بالكتالوج.
  // idempotent: بمجرد وجود أي شركة لا يُلمس شيء (تأثير صفر على الأنظمة العاملة).
  const companiesCount = await db.company.count();
  if (companiesCount === 0) {
    try {
      const bootstrap = await db.company.create({
        data: { name: "الشركة الرئيسية", shortName: "الرئيسية" },
      });
      // (إصلاح عطل M1) بذر الشركة الرئيسية كاملًا عند الإقلاع الأول — الدليل الكويتي
      // وأنواع العقود وقواعد الترحيل — فلا تبدأ الشركة الأولى بدليل فارغ (idempotent).
      await ensureSeedData(forCompany(bootstrap.id));
      await seedCompanyModules(
        bootstrap.id,
        MODULE_CATALOG.filter((m) => m.available && !m.core).map((m) => m.code),
        "بذر أول تشغيل"
      );
      await db.user.updateMany({
        where: { companyId: null, role: { not: "developer" } },
        data: { companyId: bootstrap.id },
      });
    } catch (e) {
      console.error("bootstrap company error", e);
    }
  }

  // جولة الهوية: الدخول على الصيغة الموحدة — ينجح بأي حالة حروف، مع ترجيع المطابقة
  // الحرفية للصفوف القديمة بلا موحد مخزن (canonical NULL — بلا تعبئة رجعية)
  const user =
    (await db.user.findUnique({ where: { usernameCanonical: canonicalUsername(username) } })) ??
    (await db.user.findUnique({ where: { username } }));
  if (!user || !user.active || !verifyPassword(password, user.salt, user.passwordHash)) {
    // رسالة الفشل حرفية من المكتبي ui/login.py مع عدد المحاولات المتبقية
    const res = await registerFailedAttempt(key);
    await audit(db, {
      username,
      action: "دخول فاشل",
      entityType: "auth",
      entityName: `${username} · ${ip}`,
    });
    if (res.lockedNow) {
      return jsonError(
        `تم تجاوز عدد المحاولات المسموح بها (${MAX_ATTEMPTS}). الحساب مقفول مؤقتًا — حاول بعد 15 دقيقة.`,
        429
      );
    }
    return jsonError(
      `اسم المستخدم أو كلمة المرور غير صحيحة. (متبقي ${res.remaining} محاولة)`,
      401
    );
  }

  await clearAttempts(key);
  if (user.role === CRM_PILOT_ROLE && !crmPilotEnvironment(process.env)) return jsonError("حساب التجربة المحلية غير متاح", 403);

  // (إصلاح عطل M7) بوابة انتهاء الاشتراك: شركة منتهية/مجمّدة/ملغاة لا تدخل —
  // رسالة عربية واضحة وكود 402، والمطور (بلا شركة) و«none» غير متأثرين.
  if (user.companyId != null) {
    const gate = await subscriptionGate(user.companyId, { fresh: true });
    if (gate.blocked) {
      await audit(db, {
        username: user.username,
        action: "دخول مرفوض — اشتراك غير فعّال",
        entityType: "auth",
        entityName: `${user.username} · ${gate.status}`,
      });
      return NextResponse.json(
        { error: gate.message, code: "SUBSCRIPTION_EXPIRED", subscriptionStatus: gate.status },
        { status: 402 }
      );
    }
  }

  // بذر البيانات المرجعية الافتراضية لشركة المستخدم (أساليب دفع/حسابات/مراحل/أنواع) — عديم التكرار
  // (Task 100) المطور بلا شركة — لا بذر له ولا توكن بشركة
  if (user.companyId != null) {
    try {
      await ensureSeedData(forCompany(user.companyId));
    } catch (e) {
      console.error("seed error", e);
    }
  }

  // Task 100: المطور غير مربوط بأي شركة — توكنه بسياق 0 (بلا شركة) يفتح لوحة المطور فقط
  const token = issueToken(user.id, user.role === "developer" ? 0 : user.companyId ?? 0, user.tokenVersion ?? 0);
  const homeCompany =
    user.companyId != null
      ? await db.company.findUnique({ where: { id: user.companyId }, select: { name: true } })
      : null;
  // بند 5 (مواءمة PAGE_PERMS): الصلاحيات تعاد مع الدخول فتُصيَّر الشل مفلترة من أول لحظة
  const perms = await permsForUser(user.id, user.role);
  // خطة الأنشطة: موديولات الشركة الفعّالة (المطور null = الكل) — تصفية تبويبات الشل من أول لحظة
  const modules = await enabledModuleCodes(user.role === "developer" ? null : user.companyId ?? null);
  const contractingArchive = await hasContractingArchive(user.companyId ?? 0, modules);
  const res = ok({
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      fullName: user.fullName || user.username,
      jobTitle: user.jobTitle || "",
      companyId: user.companyId ?? 0,
      companyName: homeCompany?.name || "",
      homeCompanyId: user.companyId,
      modules,
      contractingArchive,
    },
    token,
    perms,
  });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptionsFor(req));
  await audit(db, {
    username: user.username,
    action: "دخول",
    entityType: "auth",
    entityId: user.id,
    entityName: user.username,
  });
  return res;
}
