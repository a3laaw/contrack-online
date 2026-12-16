// ============================================================
// POST /api/register — التقديم الذاتي لانضمام شركة جديدة (Task 115)
// نقطة نهاية عامة (بلا جلسة): تُنشئ «طلب انضمام معلق» فقط — لا شركة ولا مستخدم.
// الاعتماد يدوي من المطور في لوحته (طلبات الانضمام) وفق قرار التصميم.
// الحماية: تحقق كامل + حد معدل في الذاكرة (5 طلبات/IP/ساعة) + هش كلمة المرور PBKDF2
// منذ لحظة الطلب (لا نص صريح يُخزَّن أبدًا).
// ============================================================
import { NextRequest } from "next/server";
import { db, sysDb } from "@/lib/db";
import { jsonError, ok } from "@/lib/api-utils";
import { hashPassword } from "@/lib/auth";
import { validateRegistrationInput } from "@/lib/saas-core";
import { validateModuleSelection, moduleSelectionLabel, BASE_ONLY_CODE } from "@/lib/modules-catalog";
import { validateActivityType } from "@/lib/activity-types";
import { canonicalEmail, canonicalPhone, canonicalUsername, pendingRequestConflictMessage, uniquenessConflictMessage } from "@/lib/identity";

// حد معدل بسيط في الذاكرة — يكفي لبوابة تقديم الطلبات (الإعادة عند النشر المتعدد مقبولة)
// REGISTER_MAX_PER_WINDOW: تجاوز لبيئة الاختبار المعزولة فقط — الإنتاج بلا المتغير = 5/IP/ساعة
const hits = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = Number(process.env.REGISTER_MAX_PER_WINDOW || 5);

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || rec.resetAt < now) {
    hits.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  rec.count += 1;
  return rec.count > MAX_PER_WINDOW;
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (rateLimited(ip)) {
    return jsonError("عدد كبير من الطلبات من هذا الجهاز — يرجى المحاولة بعد ساعة", 429);
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const input = {
    companyName: String(body.companyName || "").trim(),
    shortName: String(body.shortName || "").trim(),
    contactName: String(body.contactName || "").trim(),
    phone: String(body.phone || "").trim(),
    email: String(body.email || "").trim(),
    activity: String(body.activity || "").trim(),
    adminFullName: String(body.adminFullName || "").trim(),
    requestedUsername: String(body.requestedUsername || "").trim(),
    password: String(body.password || ""),
  };

  const invalid = validateRegistrationInput(input);
  if (invalid) return jsonError(invalid);

  // نوع النشاط (الخطوة الأولى في البوابة المقسّمة): يُحقق ضد الكتالوج النقي — مطلوب بلا تراجع
  const activityTypeSel = validateActivityType(body.activityType);
  if (!activityTypeSel.ok) return jsonError(activityTypeSel.error);

  // خطة الأنشطة: الأنشطة المختارة من بوابة الانضمام — تُنظف وتُتحقق ضد الكتالوج
  // (activity النص الحر صار مشتقًا من الاختيار للعرض والتوافق)
  const modulesSel = validateModuleSelection(body.modules);
  if (!modulesSel.ok) return jsonError(modulesSel.error);
  // (تصحيح جولة التطابق) الاختيار الصريح «الأساس فقط» — modules مصفوفة بلا أنشطة اختيارية —
  // يُخزَّن بالرمز المحجوز "base_only" مميزًا عن افتراضي الطلبات القديمة "[]"،
  // فالقديم الفارغ يعود للتوافق بموديول المقاولات كما كان، والصريح يبقى أساسًا فقط.
  const explicitBaseOnly = Array.isArray(body.modules) && modulesSel.codes.length === 0;
  const modulesJson = JSON.stringify(explicitBaseOnly ? [BASE_ONLY_CODE] : modulesSel.codes);
  const activityLabel = moduleSelectionLabel(modulesSel.codes);

  const companyExists = await db.company.findFirst({
    where: { name: input.companyName },
    select: { id: true },
  });
  if (companyExists) return jsonError("يوجد شركة بهذا الاسم في النظام مسبقًا");

  const pending = await sysDb.registrationRequest.findFirst({
    where: { companyName: input.companyName, status: "pending" },
    select: { id: true },
  });
  if (pending) return jsonError("يوجد طلب قيد المراجعة بهذا الاسم بالفعل — سيتم التواصل معكم قريبًا");

  // جولة الهوية (قرار المالك 16-12): المقارنة على الصيغة الموحدة لكل حقل —
  // اسم المستخدم غير حساس لحالة الحروف، والإيميل/التليفون ضد المعتمد (شركات) والمعلق (طلبات).
  const cUsername = canonicalUsername(input.requestedUsername);
  const cEmail = canonicalEmail(input.email);
  const cPhone = canonicalPhone(input.phone);

  // // والصفوف القديمة بلا موحد مخزن (canonical NULL) تُكشف بمطابقة غير حساسة لحالة الحروف — بلا تعبئة رجعية
  const usernameTaken = await sysDb.user.findFirst({
    where: { OR: [{ usernameCanonical: cUsername }, { username: { equals: cUsername, mode: "insensitive" } }] },
    select: { id: true },
  });
  if (usernameTaken) return jsonError("اسم المستخدم محجوز — يرجى اختيار اسم آخر");

  const pendingUsername = await sysDb.registrationRequest.findFirst({
    where: { requestedUsernameCanonical: cUsername, status: "pending" },
    select: { id: true },
  });
  if (pendingUsername) return jsonError("اسم المستخدم محجوز لطلب قيد المراجعة — اختر اسمًا آخر");

  const emailTaken = await db.company.findFirst({
    where: { OR: [{ emailCanonical: cEmail }, { email: { equals: cEmail, mode: "insensitive" } }] },
    select: { id: true },
  });
  if (emailTaken) return jsonError("البريد الإلكتروني مستخدم مسبقًا في النظام");

  const pendingEmail = await sysDb.registrationRequest.findFirst({
    where: { emailCanonical: cEmail, status: "pending" },
    select: { id: true },
  });
  if (pendingEmail) return jsonError("البريد الإلكتروني محجوز لطلب قيد المراجعة");

  const phoneTaken = await db.company.findFirst({
    where: { OR: [{ phoneCanonical: cPhone }, { phone: { equals: cPhone, mode: "insensitive" } }] },
    select: { id: true },
  });
  if (phoneTaken) return jsonError("رقم الهاتف مستخدم مسبقًا في النظام");

  const pendingPhone = await sysDb.registrationRequest.findFirst({
    where: { phoneCanonical: cPhone, status: "pending" },
    select: { id: true },
  });
  if (pendingPhone) return jsonError("رقم الهاتف محجوز لطلب قيد المراجعة");

  const h = hashPassword(input.password);
  let row;
  try {
    row = await sysDb.registrationRequest.create({
      data: {
        companyName: input.companyName,
        shortName: input.shortName,
        contactName: input.contactName,
        phone: input.phone,
        email: input.email,
        activity: activityLabel,
        activityType: activityTypeSel.code,
        modules: modulesJson,
        requestedUsername: input.requestedUsername,
        // الصيغ الموحدة — تُحسب قبل التخزين (المقارنة عليها والفهارس الفريدة تحمي التزامن)
        requestedUsernameCanonical: cUsername,
        emailCanonical: cEmail,
        phoneCanonical: cPhone,
        passwordHash: h.hash,
        salt: h.salt,
        adminFullName: input.adminFullName || input.contactName,
      },
    });
  } catch (e) {
    // تصحيح المالك: أي تعارض هنا على فهارس المعلق الجزئية حصرًا — الرسالة «محجوز لطلب قيد المراجعة»
    const conflict = pendingRequestConflictMessage(e) ?? uniquenessConflictMessage(e);
    if (conflict) return jsonError(conflict); // تعارض تزامن (فهرس فريد) — رسالة مفهومة لا 500
    throw e;
  }

  return ok(
    {
      id: row.id,
      message: "تم استلام طلب الانضمام بنجاح — سيتم التواصل معكم بعد مراجعة الطلب",
    },
    201
  );
}
