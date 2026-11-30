import { NextRequest, NextResponse } from "next/server";

import { todayStr } from "@/lib/contrack-core";
import { getSettingsRow } from "@/lib/contrack-server";
import { forCompany } from "@/lib/db";
import { derivePortalSummary } from "@/lib/portal-core";
import { PORTAL_STATEMENT_EXCLUDED_STATUSES } from "@/lib/portal-constants";
import {
  portalIpFailsStore,
  portalPublicHeaders,
  portalTokenHitsStore,
  verifyPortalRequest,
} from "@/lib/portal-server";
import { loadContractsFinance } from "@/lib/report-server";

export const runtime = "nodejs";
export const maxDuration = 60;

type P = { params: Promise<{ token: string }> };

/**
 * ر5 المرحلة ب — المسار العام لملخص صفحة بوابة العميل (docs/customer-portal-design.md §9):
 * **بلا authGuard إطلاقًا** — الرمز 256-bit هو الهوية والأنبوب المشترك `verifyPortalRequest`
 * (§9.1-5) يفحص بالترتيب نفسه للرفض العام الموحد. القراءة حصرًا: محرك المستحقات القائم
 * `loadContractsFinance` بغلاف `forCompany(companyId)` من صف الرمز (§5 — العميل بلا جلسة)
 * وفلتر العميل — والنواة النقية `derivePortalSummary` تشتق المؤشرات والجدول لحظيًا (G9)
 * بلا أي كتابة إلا lastUsedAt في الأنبوب. لا حساب ثانٍ ولا مصدر موازٍ.
 */

// د6 — حد النجاح وحد الفشل لكل مسار بنسخته الخاصة بنفس الثوابت (§9.1-5)
const tokenHits = portalTokenHitsStore();
const ipFails = portalIpFailsStore();

/** GET /api/portal/summary/[token] — عام: مؤشرات البوابة الثلاثة + جدول الدفعات المستحقة */
export async function GET(req: NextRequest, { params }: P) {
  const { token: rawToken } = await params;
  const verified = await verifyPortalRequest(req, rawToken, tokenHits, ipFails);
  if (!verified.ok) return verified.response;
  const { customerId, companyId } = verified.row;

  const fc = forCompany(companyId);

  // §9.1-2 — المحرك القائم حصرًا بفلتر العميل وبنطاق الكشف ذاته (الاستبعاد داخل النواة)
  const finances = await loadContractsFinance({ customerIds: [customerId] }, fc);

  // آخر دفعة — أحدث سند قبض ساري على عقود العميل بنطاق الكشف (استعلام واحد محصور)
  const lastPaymentRow = await fc.voucher.findFirst({
    where: {
      vtype: "receipt",
      cancelled: false,
      contract: { customerId, status: { notIn: [...PORTAL_STATEMENT_EXCLUDED_STATUSES] } },
    },
    orderBy: [{ vdate: "desc" }, { id: "desc" }],
    select: { vdate: true, amount: true, voucherNumber: true },
  });

  const summary = derivePortalSummary(
    finances,
    todayStr(),
    lastPaymentRow
      ? {
          date: lastPaymentRow.vdate,
          amount: Number(lastPaymentRow.amount),
          voucherNumber: lastPaymentRow.voucherNumber,
        }
      : null
  );

  const [customer, settings] = await Promise.all([
    fc.customer.findUnique({
      where: { id: customerId },
      select: { name: true, customerCode: true },
    }),
    getSettingsRow(fc, companyId),
  ]);
  if (!customer) {
    return NextResponse.json({ error: "الرابط غير صالح أو منتهي." }, { status: 404, headers: portalPublicHeaders() });
  }

  return NextResponse.json(
    {
      customer: { name: customer.name, code: customer.customerCode || "" },
      company: { name: settings.companyName || "" },
      currency: settings.currency || "د.ك",
      asOf: todayStr(),
      indicators: {
        activeValue: summary.activeValue,
        activeCount: summary.activeCount,
        dueTotal: summary.dueTotal,
        lastPayment: summary.lastPayment,
      },
      dues: summary.dues,
    },
    { headers: portalPublicHeaders() }
  );
}
