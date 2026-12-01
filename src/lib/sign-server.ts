/**
 * sign-server.ts — أنبوب التحقق الموحد للمسارات العامة للتوقيع الإلكتروني (ر6-أ)
 * (docs/e-signature-design.md §1): **الترتيب الحرفي نفسه** لأنبوب البوابة ر5
 * (portal-server.verifyPortalRequest) — حارس الشكل → الهاش → حد فشل IP → حد
 * نجاح الرمز → الفهرسة على الهاش (sysDb) → الحكم → آخر استخدام — والرفض عام
 * موحد 404 بلا تمييز الأسباب (د4) مع noindex على كل الردود.
 *
 * فرق الحكم الموثق (§1): الرمز **الموجود بأي حالة** ينجح — الحالة المشتقة تُعرض
 * لا تُحجب: awaiting بطاقة القرار · signed/rejected شاشة تأكيد نهائي · expired
 * رسالة انتهاء واضحة (لا 404 صامت لمن انتهت صلاحيته — تجربة قرارية لا إخفاء).
 * الفشل الحقيقي = الرمز غير موجود أصلًا.
 *
 * للحدود نسخة المسار الخاصة بنفس ثوابت البوابة (د6 — فصل الوحدات: القرار POST
 * يستهلك ميزانيته فلا يغلق العرض GET ولا العكس).
 *
 * التركيب الخادمي حصرًا — النواة النقية e-sign-core.ts بالاختبارات.
 */

import { NextRequest, NextResponse } from "next/server";

import { forCompany, sysDb } from "@/lib/db";

import { PORTAL_TOKEN_LENGTH, RateWindowStore, hashPortalToken } from "./portal-core";
import {
  PORTAL_IP_FAIL_RATE_PER_HOUR,
  PORTAL_RATE_WINDOW_MS,
  PORTAL_TOKEN_RATE_PER_HOUR,
} from "./portal-constants";
import {
  portalClientIp,
  portalGenericReject,
  portalPublicHeaders,
  portalRateLimited,
} from "./portal-server";

/** نوافذ الفشل لكل IP — نسخة المسار الخاصة بنفس الثوابت (10/ساعة — د6) */
export function signatureIpFailsStore(): RateWindowStore {
  return new RateWindowStore(PORTAL_IP_FAIL_RATE_PER_HOUR, PORTAL_RATE_WINDOW_MS);
}

/** حد النجاح لكل رمز — نسخة المسار الخاصة بنفس الثوابت (60/ساعة — د6) */
export function signatureTokenHitsStore(): RateWindowStore {
  return new RateWindowStore(PORTAL_TOKEN_RATE_PER_HOUR, PORTAL_RATE_WINDOW_MS);
}

/** صف الرمز بعد التحقق — الشركة منه حصرًا (عزل §5 نمط البوابة) */
export interface VerifiedSignatureRow {
  id: number;
  contractId: number;
  companyId: number;
}

export type SignatureVerification =
  | { ok: true; row: VerifiedSignatureRow }
  | { ok: false; response: NextResponse };

/** إعادة تصدير الرموز الموحدة — استعمال موحد بالمسارات */
export { portalClientIp as signatureClientIp, portalGenericReject as signatureGenericReject, portalPublicHeaders as signaturePublicHeaders };

/**
 * أنبوب التحقق الكامل لمسار عام للتوقيع — الترتيب الحرفي لأنبوب البوابة:
 * حارس الشكل (بلا فهرسة قاعدة ولا عدّ فشل) → الهاش → حد IP → حد الرمز →
 * الفهرسة على الهاش (sysDb — لا سياق شركة قبل معرفته) → الحكم — الفشل يعدّل
 * ميزانية IP الموحدة؛ النجاح يحدّث lastUsedAt/Ip فقط — انتظر: جدول التوقيع
 * بلا حقلي lastUsed (§1 — القرار وحده الكتابة الحاكمية) فالنجاح بلا كتابة
 * ثانوية حصرًا (G9 — لا حالة زائدة).
 */
export async function verifySignatureRequest(
  req: NextRequest,
  rawToken: string,
  tokenHits: RateWindowStore,
  ipFails: RateWindowStore = signatureIpFailsStore(),
): Promise<SignatureVerification> {
  const now = Date.now();

  // حارس الشكل — أي رمز بغير الطول المعتمد رفض عام فورًا (بلا فهرسة قاعدة)
  if (!rawToken || rawToken.length !== PORTAL_TOKEN_LENGTH) {
    return { ok: false, response: portalGenericReject() };
  }
  const tokenHash = hashPortalToken(rawToken);
  const ip = portalClientIp(req);

  // د6 — حد المحاولات الفاشلة لكل IP قبل أي قارئة قاعدة (نسخة المسار)
  if (ipFails.exceeds(ip, now)) return { ok: false, response: portalRateLimited("ip") };

  // د6 — حد الطلبات الناجحة لكل رمز (لكل مسار نسخته الخاصة)
  if (tokenHits.exceeds(tokenHash, now)) return { ok: false, response: portalRateLimited("token") };

  // د1 — الفهرس على الهاش حصرًا: تسريب القاعدة لا يكشف الرموز
  const row = await sysDb.contractSignature.findUnique({
    where: { tokenHash },
    select: { id: true, contractId: true, companyId: true },
  });
  if (!row) {
    ipFails.push(ip, now); // د4 — الفشل يعدّل ميزانية IP لهذا المسار
    return { ok: false, response: portalGenericReject() };
  }

  // الرمز الموجود بأي حالة ينجح — الحالة المشتقة تُعرض لا تُحجب (§1 أعلاه)
  tokenHits.push(tokenHash, now);
  return { ok: true, row: { id: row.id, contractId: row.contractId, companyId: row.companyId } };
}
