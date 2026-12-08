// ============================================================
// profit-accrual-server.ts — خادم الربح الاستحقاقي (جولة 8 — F-3)
// ------------------------------------------------------------
// المصدر الواحد للحساب تستهلكه كل الشاشات (بند F-3-د):
//  • /api/reports/profitability (المجمع حسب العقد/العميل)
//  • تقرير العقود option=profitability وprofit_by_type (report-server)
//  • نظرة العقد (overview)
// التعريف الموحد (قرار المالك):
//  • الإيراد المستحق = Σ فواتير معتمدة غير ملغاة (state=«معتمد»، status≠void)
//  • التكلفة المستحقة = صافي مدين (مدين − دائن) حسابات التكاليف 5xxx بأبعاد العقد
//    من قيود posted — يشمل 5120 اعتماد المستخلصات و5110 صرف المواد؛ العكس يطرح آليًا.
//  • العمالة = laborAllocation من مساير معتمدة/مدفوعة (طبقة تحليلية بلا بُعد عقد في القيود)
// ============================================================

import "server-only";
import type { PrismaClient } from "@prisma/client";
import { r3 } from "./contrack-core";

type Tx = import("@prisma/client").Prisma.TransactionClient;
type DbClient = Tx | PrismaClient;

/** معرفات حسابات التكاليف (5xxx) — كتالوج expense يبدأ بكود «5» */
export async function directCostAccountIds(client: DbClient): Promise<number[]> {
  const accs = await client.account.findMany({
    where: { code: { startsWith: "5" }, isActive: true },
    select: { id: true },
  });
  return accs.map((a) => a.id);
}

/**
 * التكلفة المستحقة لكل عقد — صافي مدين 5xxx بأبعاد العقد من قيود posted.
 * العكس يطرح آليًا (قيد العكس يحفظ الأبعاد فالصافي يعكس الإلغاء).
 */
export async function accruedCostByContract(
  client: DbClient,
  contractIds: number[]
): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (contractIds.length === 0) return out;
  const accIds = await directCostAccountIds(client);
  if (accIds.length === 0) return out;
  const rows = await client.journalLine.groupBy({
    by: ["contractId"],
    where: {
      contractId: { in: contractIds },
      accountId: { in: accIds },
      entry: { status: "posted" },
    },
    _sum: { debit: true, credit: true },
  });
  for (const r of rows) {
    if (r.contractId == null) continue;
    const net = r3(Number(r._sum.debit ?? 0) - Number(r._sum.credit ?? 0));
    out.set(r.contractId, net);
  }
  return out;
}

/** الإيراد المستحق لكل عقد — Σ فواتير معتمدة غير ملغاة (المسودات والمقدمة والملغاة مستبعدة) */
export async function invoicedByContract(
  client: DbClient,
  contractIds: number[]
): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (contractIds.length === 0) return out;
  const rows = await client.invoice.groupBy({
    by: ["contractId"],
    where: { contractId: { in: contractIds }, status: { not: "void" }, state: "معتمد" },
    _sum: { total: true },
  });
  for (const r of rows) {
    if (r.contractId == null) continue;
    out.set(r.contractId, r3(Number(r._sum.total ?? 0)));
  }
  return out;
}

/** تكلفة العمالة المخصصة لكل عقد — مساير معتمدة/مدفوعة فقط (الملغاة شفافة — د1/د5) */
export async function laborCostByContract(
  client: DbClient,
  contractIds: number[]
): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (contractIds.length === 0) return out;
  const rows = await client.laborAllocation.groupBy({
    by: ["contractId"],
    where: { contractId: { in: contractIds }, batch: { status: { in: ["approved", "paid"] } } },
    _sum: { amount: true },
  });
  for (const r of rows) {
    if (r.contractId == null) continue;
    out.set(r.contractId, r3(Number((r._sum as { amount?: unknown }).amount ?? 0)));
  }
  return out;
}

/**
 * (جولة 9 — R9-b) تكاليف غير مرتبطة بعقد — صافي مدين 5xxx بلا بُعد عقد (contractId null)
 * من قيود posted — مؤشر عرضي حصرًا في تقرير الربحية: يكشف ما «اختفى» من ربحية العقود
 * بصمت (سند صرف أو قيد تكلفة 5xxx بلا عقد). لا يغيّر ربح أي عقد ولا منطق الحساب.
 */
export async function unlinkedCostTotal(client: DbClient): Promise<number> {
  const accIds = await directCostAccountIds(client);
  if (accIds.length === 0) return 0;
  const agg = await client.journalLine.aggregate({
    where: { contractId: null, accountId: { in: accIds }, entry: { status: "posted" } },
    _sum: { debit: true, credit: true },
  });
  return r3(Number(agg._sum.debit ?? 0) - Number(agg._sum.credit ?? 0));
}
