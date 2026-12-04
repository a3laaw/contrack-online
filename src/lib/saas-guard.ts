import "server-only";
import { sysDb } from "@/lib/db";
import { effectiveSubscriptionStatus, type SaasEffectiveStatus } from "@/lib/saas-core";

/**
 * saas-guard.ts — بوابة انتهاء الاشتراك (إصلاح عطل M7):
 *  • login وauthGuard يرفضان الوصول لشركة اشتراكها منتهي/مجمّد/ملغى برسالة عربية
 *    واضحة وكود 402 — والمطور (بلا شركة) و«none» (شركات ما قبل الاشتراكات) غير متأثرين.
 *  • فترة سماح اختيارية للمنتهي عبر متغير البيئة SUBSCRIPTION_GRACE_DAYS (أيام، الافتراضي 0).
 *  • تخزين مؤقت 60 ثانية لكل شركة — بوابة كل طلب بلا استعلام إضافي غالبًا
 *    (التجديد/الإبطال يصل خلال ثانية واحدة في أسوأ الحالات — مقبول لواجهة تجديد).
 */

/** فترة السماح بالأيام — SUBSCRIPTION_GRACE_DAYS، الافتراضي 0 */
export const SUBSCRIPTION_GRACE_DAYS: number = Math.max(
  0,
  Number(process.env.SUBSCRIPTION_GRACE_DAYS ?? 0) || 0
);

export interface SubscriptionGateResult {
  blocked: boolean;
  status: SaasEffectiveStatus;
  message: string;
}

const ALLOWED: ReadonlySet<string> = new Set(["active", "trial", "none"]);

const MESSAGES: Record<string, string> = {
  expired: "انتهت الفترة التجريبية لشركتكم — يرجى التواصل معنا لتجديد الاشتراك ومتابعة العمل.",
  frozen: "اشتراك شركتكم مجمّد حاليًا — يرجى التواصل معنا لإعادة التفعيل.",
  cancelled: "اشتراك شركتكم ملغى — يرجى التواصل معنا لإعادة الاشتراك.",
};

/** كاش 60 ثانية لكل شركة (ذاكرة النسخة — التطبيق على مستوى النسخة الواحدة كافٍ للبوابة) */
const CACHE_TTL_MS = 60_000;
// كاش على globalThis — نسخ الوحدات في Next قد تتباين لكل مسار فالذاكرة المشتركة
// على globalThis فقط تضمن فعالية الكاش عبر المسارات داخل نفس العملية
const gStore = globalThis as unknown as {
  __ctrkSubGateCache?: Map<number, { at: number; result: SubscriptionGateResult }>;
};
const cache = (gStore.__ctrkSubGateCache ??= new Map());

export function invalidateSubscriptionGate(companyId?: number): void {
  if (companyId == null) cache.clear();
  else cache.delete(companyId);
}

/**
 * بوابة الاشتراك لشركة — blocked=true تعني رفض الوصول برسالة عربية واضحة.
 * fresh=true (مسار الدخول): قراءة طازجة بلا كاش — التمديد من لوحة المطور يفتح
 * الدخول فورًا بلا انتظار الـTTL (وفي serverless تتباين نسخ الوحدات فالكاش
 * عبر المسارات غير مضمون — والدخول قليل التكرار فالتكلفة صفرية).
 */
export async function subscriptionGate(
  companyId: number,
  opts: { fresh?: boolean } = {}
): Promise<SubscriptionGateResult> {
  const hit = opts.fresh ? undefined : cache.get(companyId);
  const now = Date.now();
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.result;

  const sub = await sysDb.subscription.findUnique({
    where: { companyId },
    select: { status: true, endsAt: true },
  });
  const status = effectiveSubscriptionStatus(sub);
  let result: SubscriptionGateResult;
  if (ALLOWED.has(status)) {
    result = { blocked: false, status, message: "" };
  } else if (status === "expired" && SUBSCRIPTION_GRACE_DAYS > 0) {
    // فترة السماح: تنتهي بعد endsAt بـ SUBSCRIPTION_GRACE_DAYS أيام — بعدها الرفض حصرًا
    const end = sub?.endsAt ? new Date(sub.endsAt) : null;
    const graceEnd = end ? new Date(end.getTime() + SUBSCRIPTION_GRACE_DAYS * 86_400_000) : null;
    if (graceEnd && graceEnd.getTime() > now) {
      result = { blocked: false, status, message: "" };
    } else {
      result = { blocked: true, status, message: MESSAGES[status]! };
    }
  } else {
    result = { blocked: true, status, message: MESSAGES[status] || "اشتراك شركتكم غير فعّال — يرجى التواصل معنا." };
  }
  cache.set(companyId, { at: now, result });
  return result;
}
