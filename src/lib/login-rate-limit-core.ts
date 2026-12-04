/**
 * login-rate-limit-core.ts — نواة حدّ المحاولات النقية (بلا DB ولا server-only) — M8-ج.
 * منطق نافذة العدّ والقفل المؤقت كدوال خالصة على سجل مجرد — يُختبر آليًا بزمن اصطناعي،
 * وطبقة الخادم (login-rate-limit.ts) تربطه بجدول login_attempts في قاعدة البيانات.
 */

/** عدد المحاولات المسموح بها — مطابق للمكتبي حرفيًا (ui/login.py:19) */
export const MAX_ATTEMPTS = 3;
/** مدة القفل المؤقت بالمللي ثانية */
export const LOCK_MS = 15 * 60 * 1000;

/** سجل محاولات مجرد كما يعيش في الجدول (تواريخ epoch ms للنقاء الزمني) */
export interface AttemptRecordLike {
  count: number;
  /** epoch ms — لحظة أول محاولة في النافذة الحالية */
  firstAt: number;
  /** epoch ms — لحظة انتهاء القفل، أو null إن لم يكن مقفولًا */
  lockedUntil: number | null;
}

export interface LockState {
  locked: boolean;
  /** الثواني المتبقية للقفل إن كان مفعّلًا */
  retryAfterSec: number;
}

/** مفتاح السجل: اسم المستخدم + عنوان IP (كما في البرومبت) */
export function attemptKey(username: string, ip: string): string {
  return `${(username || "").trim().toLowerCase()}|${ip || "unknown"}`;
}

/** استخراج عنوان IP من الترويسات (خلف وكيل: Vercel/Caddy) */
export function clientIp(req: { headers: { get(name: string): string | null } }): string {
  const xff = req.headers.get("x-forwarded-for") || "";
  const first = xff.split(",")[0]?.trim();
  return first || req.headers.get("x-real-ip") || "unknown";
}

/** هل السجل مقفول الآن؟ + الثواني المتبقية */
export function evaluateLock(rec: AttemptRecordLike | null, nowMs: number): LockState {
  if (!rec?.lockedUntil) return { locked: false, retryAfterSec: 0 };
  const remainingMs = rec.lockedUntil - nowMs;
  if (remainingMs > 0) return { locked: true, retryAfterSec: Math.ceil(remainingMs / 1000) };
  return { locked: false, retryAfterSec: 0 };
}

export interface AttemptOutcome {
  remaining: number;
  lockedNow: boolean;
  /** السجل بعد المحاولة — تكتبه طبقة الخادم في الجدول */
  next: AttemptRecordLike;
  /** نافذة جديدة = السجل القديم ميت (انتهت النافذة بلا قفل) فتُستبدل */
  reset: boolean;
}

/**
 * تسجيل محاولة فاشلة — المنطق الخالص (مرآة السلوك القائم حرفيًا):
 *  • لا سجل، أو نافذة العدّ انتهت (منزّة LOCK_MS من أول محاولة) بلا قفل فعّال
 *    ⇒ نافذة جديدة من هذه المحاولة.
 *  • مقفول فعليًا (lockedUntil > الآن) ⇒ لا تغيير في الحالة (القفل يمتد من lockedUntil).
 *  • بلوغ MAX_ATTEMPTS داخل النافذة ⇒ قفل من الآن بمدة LOCK_MS.
 */
export function applyFailedAttempt(
  rec: AttemptRecordLike | null,
  nowMs: number
): AttemptOutcome {
  const currentlyLocked = rec != null && rec.lockedUntil != null && rec.lockedUntil > nowMs;
  const stale = !rec || (!currentlyLocked && rec.firstAt + LOCK_MS <= nowMs);

  if (stale) {
    return { remaining: MAX_ATTEMPTS - 1, lockedNow: false, next: { count: 1, firstAt: nowMs, lockedUntil: null }, reset: true };
  }

  if (currentlyLocked) {
    return { remaining: 0, lockedNow: false, next: rec, reset: false };
  }

  const nextCount = rec.count + 1;
  if (nextCount >= MAX_ATTEMPTS) {
    return {
      remaining: 0,
      lockedNow: true,
      next: { count: nextCount, firstAt: rec.firstAt, lockedUntil: nowMs + LOCK_MS },
      reset: false,
    };
  }
  return { remaining: MAX_ATTEMPTS - nextCount, lockedNow: false, next: { count: nextCount, firstAt: rec.firstAt, lockedUntil: null }, reset: false };
}
