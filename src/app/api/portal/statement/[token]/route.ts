import { NextRequest, NextResponse } from "next/server";
import { buildCustomerStatement } from "@/lib/report-server";
import { getSettingsRow } from "@/lib/contrack-server";
import { buildCustomerStatementHtml } from "@/lib/pdf/statement-html";
import { renderHtmlToPdf } from "@/lib/pdf/render-pdf";
import { forCompany } from "@/lib/db";
import {
  portalGenericReject,
  portalIpFailsStore,
  portalPublicHeaders,
  portalTokenHitsStore,
  verifyPortalRequest,
} from "@/lib/portal-server";

export const runtime = "nodejs";
export const maxDuration = 60;

type P = { params: Promise<{ token: string }> };

/**
 * ر5 — المسار العام لكشف العميل عبر رمز مؤقت (docs/customer-portal-design.md د4/د5/د6):
 * **بلا authGuard إطلاقًا** — الحرس في هذا المشروع لكل مسار ولا middleware عام.
 * التحقق عبر الأنبوب المشترك `verifyPortalRequest` (§9.1-5 — المرحلة ب): طول الرمز →
 * الهاش → حد فشل IP → حد نجاح الرمز → الصلاحية/الإبطال — والرفض **عام موحد 404**
 * بلا تمييز الأسباب (د4). النجاح يعيد نفس كشف ر2 PDF حرفيًا عبر خط الأنابيب القائم (د5)
 * في سياق `forCompany(companyId)` من صف الرمز نفسه — لا جلسة ولا تجاوز لعميل آخر.
 */

// د6 — حد النجاح وحد الفشل لكل مسار بنسخته الخاصة بنفس الثوابت (§9.1-5)
const tokenHits = portalTokenHitsStore();
const ipFails = portalIpFailsStore();

/** GET /api/portal/statement/[token] — عام: رمز 256-bit هو الهوية، القراءة فقط، بلا جلسة */
export async function GET(req: NextRequest, { params }: P) {
  const { token: rawToken } = await params;
  const verified = await verifyPortalRequest(req, rawToken, tokenHits, ipFails);
  if (!verified.ok) return verified.response;
  const { customerId: rowCustomerId, companyId: rowCompanyId } = verified.row;

  // د5 — نفس كشف ر2 حرفيًا: نفس البناء والفلاتر الافتراضية (كل العقود بلا حدود فترة).
  // جولة الأساس — withServiceSection=false: محتوى بوابة العميل مجمّد كالأساس حرفيًا،
  // فلا يدخل قسم «خدمات بدون عقد» إلى كشف البوابة إطلاقًا (تجميد المحتوى — قرار المالك).
  const data = await buildCustomerStatement(rowCustomerId, { withServiceSection: false }, forCompany(rowCompanyId));
  if (!data) return portalGenericReject(); // Cascade حذف العميل يزيل رموزه — يبقى أمان الفشل

  const settings = await getSettingsRow(forCompany(rowCompanyId), rowCompanyId);
  const s = settings as unknown as Record<string, unknown>;
  const hexColor = (v: unknown) =>
    typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim() : undefined;

  const html = buildCustomerStatementHtml(
    {
      customer: data.customer,
      contractsCount: data.contractsCount,
      contractNumber: data.contract
        ? (data.contracts.find((c) => c.id === data.contract)?.contractNumber ?? null)
        : null,
      rows: data.rows,
      totals: {
        debit: data.totals.debit,
        credit: data.totals.credit,
        remaining: data.totals.remaining,
        opening: data.opening,
      },
      dateFrom: data.dateFrom,
      dateTo: data.dateTo,
    },
    {
      company: {
        name: settings.companyName,
        address: settings.companyAddress,
        phone: settings.companyPhone,
        email: settings.companyEmail,
      },
      currency: settings.currency || "د.ك",
      primary: hexColor(s.invoice_primary ?? s.invoicePrimary),
      accent: hexColor(s.invoice_accent ?? s.invoiceAccent),
    }
  );

  const code = data.customer.customerCode || String(rowCustomerId);
  const asciiName = `statement_customer_${encodeURIComponent(code)}.pdf`;
  const utf8Name = encodeURIComponent(`كشف حساب ${code}.pdf`);
  try {
    const pdf = await renderHtmlToPdf(html);
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: portalPublicHeaders({
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${asciiName}"; filename*=UTF-8''${utf8Name}`,
        "Cache-Control": "no-store",
      }),
    });
  } catch (e) {
    console.error("[portal-pdf] فشل توليد كشف البوابة:", e);
    return NextResponse.json({ error: "تعذر توليد كشف الحساب — حاول لاحقًا." }, { status: 500 });
  }
}
