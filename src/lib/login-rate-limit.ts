import "server-only";
import { db } from "@/lib/db";
import {
  applyFailedAttempt,
  attemptKey,
  clientIp,
  evaluateLock,
  MAX_ATTEMPTS,
  type AttemptRecordLike,
} from "@/lib/login-rate-limit-core";

/**
 * حدّ محاولات تسجيل الدخول — طبقة الخادم على جدول login_attempts — M8-ج.
 * (إصلاح عطل M8-ج — الأمان): التخزين انتقل من Map في الذاكرة (لا يُشترك بين
 * نسخ Vercel serverless فكان الحد قابلًا للالتفاف بمجرد توزيع الطلبات على النسخ)
 * إلى جدول في قاعدة البيانات — القفل فعّال عبر كل النسخ.
 * المنطق الخالص في login-rate-limit-core (مُختبَر بزمن اصطناعي).
 */

export { MAX_ATTEMPTS, attemptKey, clientIp } from "@/lib/login-rate-limit-core";

/** مدة القفل المؤقت بالمللي ثانية (للعرض) */
export const LOCK_MS = 15 * 60 * 1000;

export interface LockState {
  locked: boolean;
  /** الثواني المتبقية للقفل إن كان مفعّلًا */
  retryAfterSec: number;
}

/** هل هذا المفتاح مقفول الآن؟ (قراءة من جدول القاعدة — فعّالة عبر كل النسخ) */
export async function lockState(key: string): Promise<LockState> {
  const rec = await db.loginAttempt.findUnique({ where: { attemptKey: key } });
  return evaluateLock(
    rec ? { count: rec.count, firstAt: rec.firstAt.getTime(), lockedUntil: rec.lockedUntil?.getTime() ?? null } : null,
    Date.now()
  );
}

/** تسجيل محاولة فاشلة — يُرجع عدد المحاولات المتبقية قبل القفل */
export async function registerFailedAttempt(
  key: string
): Promise<{ remaining: number; lockedNow: boolean }> {
  const now = Date.now();
  const rec = await db.loginAttempt.findUnique({ where: { attemptKey: key } });
  const record: AttemptRecordLike | null = rec
    ? { count: rec.count, firstAt: rec.firstAt.getTime(), lockedUntil: rec.lockedUntil?.getTime() ?? null }
    : null;
  const outcome = applyFailedAttempt(record, now);

  // upsert دائمًا — يتحمل سباق تسجيل متزامن على نفس المفتاح
  await db.loginAttempt.upsert({
    where: { attemptKey: key },
    create: { attemptKey: key, count: outcome.next.count, firstAt: new Date(outcome.next.firstAt), lockedUntil: outcome.next.lockedUntil ? new Date(outcome.next.lockedUntil) : null },
    update: {
      count: outcome.next.count,
      firstAt: new Date(outcome.next.firstAt),
      lockedUntil: outcome.next.lockedUntil ? new Date(outcome.next.lockedUntil) : null,
    },
  });
  purgeStale();
  return { remaining: outcome.remaining, lockedNow: outcome.lockedNow };
}

/** مسح المحاولات بعد نجاح الدخول */
export async function clearAttempts(key: string): Promise<void> {
  await db.loginAttempt.deleteMany({ where: { attemptKey: key } });
}

/** تنظيف دوري رخيص للسجلات الميتة (نافذة منتهية بلا قفل) — على مسار الفشل حصرًا */
function purgeStale(): void {
  const cutoff = new Date(Date.now() - LOCK_MS);
  db.loginAttempt
    .deleteMany({ where: { lockedUntil: null, firstAt: { lt: cutoff } } })
    .catch(() => {
      /* التنظيف الأفضل-جهد */
    });
}
