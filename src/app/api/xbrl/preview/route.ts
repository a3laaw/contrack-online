import { NextRequest, NextResponse } from "next/server";
import { audit, authGuard, jsonError } from "@/lib/api-utils";
import { financialStatementAsOfError } from "@/lib/fiscal-calendar";
import { buildFinancialStatements } from "@/lib/financial-statements-server";
import { db, markFiscalCalendarUsed } from "@/lib/db";
import { DEFAULT_FISCAL_START_MONTH, LEGACY_ANNUAL_FILING_UNAVAILABLE } from "@/lib/fiscal-calendar";
import { lockFiscalCalendar, readFiscalStartMonth } from "@/lib/fiscal-calendar-server";
import { getSettingsRow } from "@/lib/contrack-server";
import { buildIxbrlDocument, checkCoverage } from "@/lib/xbrl-core";

export const runtime = "nodejs";

/**
 * وثيقة iXBRL — Task 111 — GET /api/xbrl/preview?asOf=YYYY-MM-DD&from=&download=1&force=1
 * معاينة داخلية (inline) ثم تنزيل بـ download=1 (مرفق). اكتمال الخريطة شرط التصدير النهائي —
 * force=1 يسمح بتصدير ناقص موسوم (حظر الطباعة النهائية عند الفشل كالقوائم).
 */
export async function GET(req: NextRequest) {
  const guard = await authGuard(req, "screen_zakat_xbrl");
  if ("response" in guard) return guard.response;
  const sp = req.nextUrl.searchParams;
  const asOf = (sp.get("asOf") || "").trim();
  const asOfError = financialStatementAsOfError(asOf);
  if (asOfError) return jsonError(asOfError, 400);
  const from = (sp.get("from") || "").trim();
  const download = sp.get("download") === "1";
  const force = sp.get("force") === "1";

  // This action prepares a filing document. Generic financial statement exports remain available.
  if (await readFiscalStartMonth(db) !== DEFAULT_FISCAL_START_MONTH) {
    return jsonError(LEGACY_ANNUAL_FILING_UNAVAILABLE, 409);
  }
  const fs = await buildFinancialStatements({ asOf, from: from || undefined });
  const coverage = checkCoverage({
    income: fs.income,
    balanceSheet: fs.balanceSheet,
    equity: fs.equity,
    cashflow: fs.cashflow,
  });
  if (!coverage.complete && download && !force) {
    return jsonError(
      `خريطة XBRL غير مكتملة — ${coverage.uncovered.length} بندًا بقيمة بلا عنصر. راجع تقرير الاكتمال أو صدّر بمسودة force=1.`,
      409
    );
  }
  // Task 112 — تدقيق تصدير XBRL (التنزيل يُسجل — المعاينة لا تلوث السجل)
  if (download) {
    const allowed = await db.$transaction(async (tx) => {
      if (await lockFiscalCalendar(tx) !== DEFAULT_FISCAL_START_MONTH) return false;
      await markFiscalCalendarUsed(tx, guard.user.companyId);
      await audit(tx, {
        username: guard.user.username,
        action: "تصدير iXBRL",
        entityType: "xbrl_export",
        entityId: 0,
        entityName: `التقديم ${Number(asOf.slice(0, 4))} حتى ${asOf}${force ? " (مسودة force)" : ""}`,
        newStatus: force ? "draft" : "final",
      });
      return true;
    });
    if (!allowed) return jsonError(LEGACY_ANNUAL_FILING_UNAVAILABLE, 409);
  }
  const settings = await getSettingsRow();
  const year = Number(asOf.slice(0, 4));
  const { html } = buildIxbrlDocument({
    meta: {
      companyName: settings.companyName || "شركة",
      companyLicense: settings.companyLicense || "",
      year,
      asOf,
      from: fs.from,
      currency: "KWD",
    },
    income: fs.income,
    balanceSheet: fs.balanceSheet,
    equity: fs.equity,
    cashflow: fs.cashflow,
    coverage,
    force,
  });

  const asciiName = `ixbrl_${year}_${asOf}.html`;
  const utf8Name = encodeURIComponent(`التقديم-iXBRL-${year}.html`);
  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": download
        ? `attachment; filename="${asciiName}"; filename*=UTF-8''${utf8Name}`
        : "inline",
      "Cache-Control": "no-store",
    },
  });
}
