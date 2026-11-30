/**
 * portal-server.ts — أنبوب التحقق الموحد للمسارات العامة لبوابة العميل (ر5)
 * (docs/customer-portal-design.md §9.1-5 — المرحلة ب):
 * كل خطوات المسار العام بالترتيب نفسه — حارس الشكل → الهاش → حد فشل IP → حد
 * نجاح الرمز → الفهرسة على الهاش → الحكم الخادمي → آخر استخدام — والرفض عام
 * موحد 404 بلا تمييز الأسباب (د4) مع noindex على كل الردود.
 *
 * حد النجاح وحد الفشل **لكل مسار نسخته الخاصة بنفس الثوابت** (60 نجاحًا و10
 * فشلات في الساعة): فيرصل وحدات كل مسار يجعل مشاركة الحالة غير مضمونة —
 * فتح الصفحة لا يستهلك من حدود الكشف والعكس.
 * المنطق النقي كله في portal-core.ts بالاختبارات — هنا التركيب الخادمي حصرًا.
 */

import { NextRequest, NextResponse } from "next/server";

import { forCompany, sysDb } from "@/lib/db";

import {
  PORTAL_GENERIC_REJECT,
  PORTAL_IP_FAIL_RATE_PER_HOUR,
  PORTAL_RATE_WINDOW_MS,
  PORTAL_TOKEN_RATE_PER_HOUR,
} from "./portal-constants";
import {
  PORTAL_TOKEN_LENGTH,
  RateWindowStore,
  hashPortalToken,
  validatePortalToken,
} from "./portal-core";

/**
 * د6 — نوافذ الفشل لكل IP — **لكل مسار نسخته الخاصة بنفس الثوابت** (10/ساعة):
 * فيرصل وحدات كل مسار (bundles) يجعل مشاركة حالة الوحدة غير مضمونة — والدفاع
 * الفعلي إنتروبيا الرمز 256-bit كما هو موثق بالمرحلة أ (تشتيت لا جدار).
 */
export function portalIpFailsStore(): RateWindowStore {
  return new RateWindowStore(PORTAL_IP_FAIL_RATE_PER_HOUR, PORTAL_RATE_WINDOW_MS);
}

/** حد النجاح لكل مسار بنسخته الخاصة — الثوابت نفسها (د6) */
export function portalTokenHitsStore(): RateWindowStore {
  return new RateWindowStore(PORTAL_TOKEN_RATE_PER_HOUR, PORTAL_RATE_WINDOW_MS);
}

/** عنوان العميل من الترويسات — نفس منطق المسار القائم حرفًا */
export function portalClientIp(req: NextRequest): string {
  const xf = req.headers.get("x-forwarded-for");
  return (xf ? xf.split(",")[0] : "") || req.headers.get("x-real-ip") || "غير معروف";
}

/** ترويسات المسار العام الموحدة — noindex على كل ردود المسارين (د4 — الملاحظة الأمنية) */
export function portalPublicHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { "X-Robots-Tag": "noindex, nofollow", ...extra };
}

/** الرفض العام الموحد 404 (د4) — بلا تمييز الأسباب ولا تسريب وجود/انتهاء الرمز */
export function portalGenericReject(): NextResponse {
  return NextResponse.json({ error: PORTAL_GENERIC_REJECT }, { status: 404, headers: portalPublicHeaders() });
}

/** حد الطلبات 429 — رسالة حسب نوع الحد (IP فاشل أو نجاح رمز) */
export function portalRateLimited(kind: "ip" | "token"): NextResponse {
  const msg =
    kind === "ip"
      ? "تجاوزت عدد المحاولات المسموح — حاول بعد ساعة."
      : "تجاوز الرابط حد الطلبات في الساعة — حاول بعد قليل.";
  return NextResponse.json({ error: msg }, { status: 429, headers: portalPublicHeaders() });
}

/** صف الرمز بعد التحقق — الشركة منه حصرًا (§5 العزل) */
export interface VerifiedPortalRow {
  id: number;
  customerId: number;
  companyId: number;
}

export type PortalVerification =
  | { ok: true; row: VerifiedPortalRow }
  | { ok: false; response: NextResponse };

/**
 * أنبوب التحقق الكامل لمسار عام — بالترتيب نفسه للمسار القائم حرفًا:
 * حارس الشكل (بلا فهرسة قاعدة ولا عدّ فشل) → الهاش → حد IP → حد الرمز →
 * الفهرسة على الهاش (sysDb — لا سياق شركة قبل معرفته) → الحكم الخادمي —
 * الفشل يعدّل ميزانية IP الموحدة؛ النجاح يحدّث lastUsedAt/Ip فقط (د7 — G9).
 */
export async function verifyPortalRequest(
  req: NextRequest,
  rawToken: string,
  tokenHits: RateWindowStore,
  ipFails: RateWindowStore = portalIpFailsStore()
): Promise<PortalVerification> {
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
  const row = await sysDb.customerPortalToken.findUnique({
    where: { tokenHash },
    select: { id: true, customerId: true, companyId: true, expiresAt: true, revokedAt: true },
  });
  const verdict = validatePortalToken(row, new Date(now));
  if (!row || !verdict.ok) {
    ipFails.push(ip, now); // د4 — الفشل يعدّل ميزانية IP لهذا المسار
    return { ok: false, response: portalGenericReject() };
  }

  // د7 — آخر استخدام على صف الرمز (بلا جدول زيارات ولا عدادات — G9)
  await forCompany(row.companyId).customerPortalToken.update({
    where: { id: row.id },
    data: { lastUsedAt: new Date(now), lastUsedIp: ip },
  });
  tokenHits.push(tokenHash, now);

  return { ok: true, row: { id: row.id, customerId: row.customerId, companyId: row.companyId } };
}
