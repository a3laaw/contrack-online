import { NextRequest, NextResponse } from "next/server";
import { db, forCompany } from "@/lib/db";
import { authGuard, moduleGuard, ok } from "@/lib/api-utils";
import { pipelineKpis, pipelineStageKpis } from "@/lib/opportunities-core";
import { isOpportunityStage } from "@/lib/opportunities-constants";
import { r3 } from "@/lib/contrack-core";

/**
 * ر3 — مؤشرات خط الأنابيب (docs/opportunities-design.md §5):
 * عدد الفرص لكل مرحلة + المبلغ المتوقع المفتوح + معدل التحويل — حساب اشتقاقي
 * خالص بلا جداول عدادات (G9) بنمط summary الاستشارات.
 */
export async function GET(req: NextRequest) {
  const guard = await authGuard(req, "screen_opportunities");
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "crm", "فرص البيع");
  if (mg) return mg;

  if (guard.localCrmPilot) {
    const { where, amount } = guard.localCrmPilot;
    const opportunities = forCompany(where.companyId).opportunity;
    const scope = where.createdBy === undefined ? "company" : "own";
    const pilot = { readOnly: true, scope, amountVisible: amount };
    const options = { by: ["stage"] as ["stage"], where, _count: { _all: true as const } };
    const headers = { "Cache-Control": "private, no-store" };
    if (!amount) {
      const rows = await opportunities.groupBy(options);
      const summary = pipelineStageKpis(rows.map(row => ({ stage: row.stage, count: row._count._all })));
      return NextResponse.json({ summary, pilot }, { headers });
    }
    const rows = await opportunities.groupBy({ ...options, _sum: { expectedAmount: true } });
    const counts = pipelineStageKpis(rows.map(row => ({ stage: row.stage, count: row._count._all })));
    const openExpected = rows.reduce((total, { stage, _sum }) => isOpportunityStage(stage) && stage !== "مقبولة" && stage !== "مفقودة"
      ? total + Number(_sum.expectedAmount ?? 0) : total, 0);
    return NextResponse.json({ summary: { ...counts, openExpected: r3(openExpected) }, pilot }, { headers });
  }

  const rows = await db.opportunity.findMany({
    select: { stage: true, expectedAmount: true },
  });
  const summary = pipelineKpis(
    rows.map((r) => ({ stage: r.stage, expectedAmount: Number(r.expectedAmount) || 0 }))
  );
  return ok({ summary });
}
