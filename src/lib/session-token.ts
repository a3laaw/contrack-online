// ============================================================
// session-token.ts — رمز الجلسة الموقّع: userId.companyId.issuedAt.exp.tokenVersion.hmac
// (Task 85 — SaaS: الشركة داخل التوكن نفسه لقراءتها وقت الاستعلام)
// (إصلاح عطل M8-أ/ب — الأمان):
//  • لا سر احتياطي: الإنتاج (NODE_ENV=production) يفشل فورًا عند الإقلاع
//    إن غاب AUTH_SECRET أو كان أقصر من 32 حرفًا — التطوير يولد سرًا عشوائيًا لكل تشغيل.
//  • exp داخل التوقيع: التوكن له صلاحية 7 أيام على السيرفر (مطابق لكوكي الجلسة)
//    — التوقيع القديم لا يمر ولا بعد التجديد لأن السر يتغير في Vercel.
//  • tokenVersion داخل التوقيع: تغيير كلمة المرور يرفع نسخة المستخدم فتبطل كل
//    التوكنات القديمة له (الإبطال يُفحص في getSessionUser).
// ============================================================
import "server-only";
import crypto from "crypto";

export const SESSION_COOKIE = "ctrk_session";

/** صلاحية التوكن على السيرفر — مطابقة لماكس عمر الكوكي (7 أيام) */
export const SESSION_TTL_MS = 60 * 60 * 24 * 7 * 1000;

function resolveAuthSecret(): string {
  const secret = process.env.AUTH_SECRET || "";
  if (process.env.NODE_ENV === "production") {
    if (!secret) {
      throw new Error(
        "AUTH_SECRET غير مضبوط في الإنتاج — اضبطه في متغيرات البيئة قبل الإقلاع (32 حرفًا فأكثر)."
      );
    }
    if (secret.length < 32) {
      throw new Error(
        "AUTH_SECRET أقصر من 32 حرفًا — اضبط سرًا أقوى في متغيرات البيئة قبل الإقلاع."
      );
    }
    return secret;
  }
  // التطوير المحلي: سر عشوائي يتولد عند كل تشغيل للعملية — ومخزّن على globalThis
  // كي لا يتجدد عند إعادة تحميل موديولات Next dev وسط التشغيل (فيموت كل التوكنات)
  const g = globalThis as unknown as { __ctrkDevAuthSecret?: string };
  if (!g.__ctrkDevAuthSecret) g.__ctrkDevAuthSecret = crypto.randomBytes(32).toString("hex");
  return secret || g.__ctrkDevAuthSecret;
}

const AUTH_SECRET = resolveAuthSecret();

function sign(payload: string) {
  return crypto.createHmac("sha256", AUTH_SECRET).update(payload).digest("hex").slice(0, 32);
}

/** إصدار توكن موقّع بـ exp داخل التوقيع ونسخة جلسة المستخدم */
export function issueToken(userId: number, companyId: number, tokenVersion = 0) {
  const issuedAt = Date.now();
  const exp = issuedAt + SESSION_TTL_MS;
  const payload = `${userId}.${companyId}.${issuedAt}.${exp}.${tokenVersion}`;
  return `${payload}.${sign(payload)}`;
}

export interface ParsedToken {
  userId: number;
  companyId: number;
  /** لحظة انتهاء الصلاحية (epoch ms) — داخل التوقيع */
  exp: number;
  /** نسخة الجلسة عند الإصدار — تطابقها مع المستخدم شرط صلاحية التوكن */
  tokenVersion: number;
}

/**
 * التوكنات القديمة (4 أو 5 أجزاء بصيغة ما قبل M8) تُرفض — إعادة دخول إجبارية
 * مرة واحدة بعد النشر (السر نفسه يتغير فكل التوكنات القديمة ميتة أصلًا).
 */
export function parseToken(token: string): ParsedToken | null {
  const parts = token.split(".");
  if (parts.length !== 6) return null;
  const payload = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]}.${parts[4]}`;
  if (sign(payload) !== parts[5]) return null;
  const userId = parseInt(parts[0], 10);
  const companyId = parseInt(parts[1], 10);
  const exp = parseInt(parts[3], 10);
  const tokenVersion = parseInt(parts[4], 10);
  if (!Number.isFinite(userId) || !Number.isFinite(companyId)) return null;
  if (!Number.isFinite(exp) || !Number.isFinite(tokenVersion)) return null;
  // (M8-ب) الانتهاء على السيرفر — الحكم داخل parseToken نفسه لكل مستهلكي التوكن
  if (Date.now() >= exp) return null;
  return { userId, companyId, exp, tokenVersion };
}
