/**
 * جولة 8 — F-4: لوحة المستحقات تتجاهل المقدّم غير الموزّع على قسط — «عرض المقدّم المطبّق».
 * التصميم المحسوم من المالك (نافذة الجولة 8):
 *  • لكل عقد: المقدّم غير الموزّع = مجموع سندات القبض (دفعة مقدمة) النشطة − ما وُزّع
 *    منها فعليًا على أقساط الخطة — لا يُحسب مرتين مع المحصل.
 *  • كل قسط يعرض: المبلغ، المحصل عليه (روابط صريحة)، «المقدّم المطبّق» (توزيع تلقائي
 *    على أقدم قسط غير مسدد بالترتيب)، والمتبقي = القسط − المحصل − المقدّم المطبّق.
 *  • سطر العقد يعرض «مقدّم غير موزّع» كعمود/شارة مستقلة — لا يُخفى الرقم الإجمالي.
 *  • التطبيق عرضي حصرًا: لا قيود جديدة ولا تعديل سندات (لا نمس 2140).
 * الاختبارات المطلوبة (و): عقد 10000، خطة 4000/6000، مقدّم 3000 ← القسط 1 متبقي 1000 ·
 * مقدّم 5000 ← القسط 1 مسدد والقسط 2 متبقي 5000 · سند ملغى لا يُحتسب.
 */

import { describe, expect, test, mock } from "bun:test";
import { fiscalDbMockExports } from "./fixtures/fiscal-db-mock-exports";
import { reportForPresentation } from "@/lib/report-presentation";
import { reportTableToSheet } from "@/lib/xlsx-core";

mock.module("server-only", () => ({}));

// ==================== 1) المحرك المشترك (computeContractPaymentPlan) ====================

const core = await import("@/lib/contrack-core");
const { computeContractPaymentPlan } = core;

const today = "2026-12-08";

function plan4000_6000(): core.PlanLine[] {
  return [
    { id: 1, title: "القسط 1 (4000)", dueDate: "2026-01-01", amount: 4000, sortOrder: 1, stageId: null, triggeredAt: null, notes: "", triggerKind: "by_date", stage: null },
    { id: 2, title: "القسط 2 (6000)", dueDate: "2026-06-01", amount: 6000, sortOrder: 2, stageId: null, triggeredAt: null, notes: "", triggerKind: "by_date", stage: null },
  ];
}

function receipt(amount: number, id = 900, cancelled = false, allocation = ""): core.ReceiptLike {
  return { id, voucherNumber: `RV-${id}`, vdate: "2025-12-01", amount, allocation, advanceAmount: 0, cancelled };
}

describe("F-4 — المحرك المشترك: المقدّم المطبّق على أقدم قسط غير مسدد", () => {
  test("(و-1) عقد 10000 خطة 4000/6000 مقدّم 3000 ← القسط 1 متبقي 1000 والقسط 2 متبقي 6000", () => {
    const r = computeContractPaymentPlan(plan4000_6000(), [receipt(3000)], [], { today });
    expect(r.advancePool).toBe(3000);
    const [l1, l2] = r.lines;
    // القسط 1: المبلغ 4000 · المحصل عليه 0 (بلا روابط) · المقدّم المطبّق 3000 · المتبقي 1000
    expect(l1.amountN).toBe(4000);
    expect(l1.explicit).toBe(0);
    expect(l1.advanceApplied).toBe(3000);
    expect(l1.remaining).toBe(1000);
    // القسط 2: بلا تطبيق — متبقي 6000 (الرقم الإجمالي لا يُخفى)
    expect(l2.advanceApplied).toBe(0);
    expect(l2.remaining).toBe(6000);
    // المقدّم وُزّع بالكامل على أقدم قسط غير مسدد
    expect(r.poolLeft).toBe(0);
  });

  test("(و-2) مقدّم 5000 ← القسط 1 مسدد والقسط 2 متبقي 5000", () => {
    const r = computeContractPaymentPlan(plan4000_6000(), [receipt(5000, 901)], [], { today });
    const [l1, l2] = r.lines;
    expect(l1.remaining).toBe(0);
    expect(l1.state).toBe("paid");
    expect(l2.advanceApplied).toBe(1000);
    expect(l2.remaining).toBe(5000);
    expect(r.poolLeft).toBe(0);
  });

  test("(و-3) سند ملغى لا يُحتسب ← القسط 1 متبقي 4000 كاملًا", () => {
    const r = computeContractPaymentPlan(plan4000_6000(), [receipt(3000, 902, true)], [], { today });
    expect(r.advancePool).toBe(0);
    expect(r.lines[0].remaining).toBe(4000);
    expect(r.lines[0].advanceApplied).toBe(0);
  });

  test("سند بتخصيص أمر تغييري مستبعد من بركة المقدّم", () => {
    const r = computeContractPaymentPlan(plan4000_6000(), [receipt(3000, 903, false, "أمر تغييري 1")], [], { today });
    expect(r.advancePool).toBe(0);
    expect(r.lines[0].remaining).toBe(4000);
  });

  test("القسط المسدد بروابط صريحة لا يستهلك بركة المقدّم — تتسق الأرقام مع متبقي العقد", () => {
    // قسط 1 مسدد بروابط صريحة 4000 من سند مرتبط + سند مقدم 3000 بلا روابط
    // الصواب: المقدم 3000 يطبق على القسط 2 (أقدم قسط غير مسدد) ← متبقيه 3000
    const r = computeContractPaymentPlan(plan4000_6000(), [receipt(4000, 910), receipt(3000, 911)], [{ voucherId: 910, lineId: 1, amount: 4000 }], { today });
    const [l1, l2] = r.lines;
    expect(l1.explicit).toBe(4000);
    expect(l1.advanceApplied).toBe(0); // مسدد بالروابط — لا يستهلك البركة (كان يستهلكها قبل F-4)
    expect(l1.remaining).toBe(0);
    expect(l2.advanceApplied).toBe(3000);
    expect(l2.remaining).toBe(3000);
    // الاتساق الكلي: متبقي العقد = 10000 − 7000 = 3000 = مجموع متبقي الخطة
    expect(r.lines.reduce((s, l) => s + l.remaining, 0)).toBe(3000);
  });

  test("بلا خطة دفعات: المقدّم كله غير موزّع (شارة سطر العقد)", () => {
    const r = computeContractPaymentPlan([], [receipt(3000, 912)], [], { today });
    expect(r.advancePool).toBe(3000);
    expect(r.poolLeft).toBe(3000);
    expect(r.lines.length).toBe(0);
  });

  test("المقدّم يتجاوز مجموع الأقساط ← الفائض غير موزّع (غير الموزّع = poolLeft)", () => {
    const r = computeContractPaymentPlan(plan4000_6000(), [receipt(12000, 913)], [], { today });
    expect(r.advancePool).toBe(12000);
    expect(r.poolLeft).toBe(2000); // 12000 − (4000 + 6000)
    expect(r.lines.every((l) => l.remaining === 0)).toBe(true);
  });
});

// ==================== 2) خادم المصدر الواحد (advanceOverviewByContract) ====================

const { advanceOverviewByContract } = await import("@/app/api/reports/_server");

function makeOverviewDb(contracts: { id: number; plan: { id: number; amount: number; dueDate: string }[]; receipts: { id: number; amount: number; cancelled?: boolean; allocation?: string }[]; links: { voucherId: number; lineId: number; amount: number }[] }[]) {
  return {
    paymentPlanItem: {
      findMany: async ({ where }: { where: { contractId?: { in?: number[] } } }) =>
        contracts.flatMap((c) =>
          (where.contractId?.in ?? []).includes(c.id)
            ? c.plan.map((p) => ({ ...p, contractId: c.id, title: `قسط ${p.id}`, sortOrder: p.id, stageId: null, triggeredAt: null, notes: "", triggerKind: "by_date", stage: null }))
            : []
        ),
    },
    voucher: {
      findMany: async ({ where }: { where: { contractId?: { in?: number[] } } }) =>
        contracts.flatMap((c) =>
          (where.contractId?.in ?? []).includes(c.id)
            ? c.receipts.map((v) => ({ id: v.id, contractId: c.id, vdate: "2025-12-01", amount: v.amount, allocation: v.allocation ?? "", advanceAmount: 0, cancelled: v.cancelled ?? false }))
            : []
        ),
    },
    voucherPaymentLink: {
      findMany: async () => contracts.flatMap((c) => c.links),
    },
  };
}

describe("F-4 — خادم المصدر الواحد (advanceOverviewByContract)", () => {
  test("عقد 10000 خطة 4000/6000 مقدم 3000 ← advancePool 3000 وpoolLeft 0", async () => {
    const db = makeOverviewDb([
      { id: 7, plan: [{ id: 1, amount: 4000, dueDate: "2026-01-01" }, { id: 2, amount: 6000, dueDate: "2026-06-01" }], receipts: [{ id: 900, amount: 3000 }], links: [] },
    ]);
    const out = await advanceOverviewByContract([7], db as never);
    expect(out.get(7)?.advancePool).toBe(3000);
    expect(out.get(7)?.poolLeft).toBe(0);
  });

  test("بلا خطة: المقدّم كله غير موزّع", async () => {
    const db = makeOverviewDb([{ id: 8, plan: [], receipts: [{ id: 901, amount: 3000 }], links: [] }]);
    const out = await advanceOverviewByContract([8], db as never);
    expect(out.get(8)?.poolLeft).toBe(3000);
  });

  test("بلا عقود ← خريطة فارغة بلا انهيار (المسار المبكر)", async () => {
    const out = await advanceOverviewByContract([]);
    expect(out.size).toBe(0);
  });
});

// ==================== 3) تقرير المستحقات (GET /api/reports/dues) + لوحة المستحقات ====================

// قاعدة وهمية موحدة تخدم: مسار dues + advanceOverviewByContract + loadContractsFinance
// (لوحة المستحقات) — عقد 10000 + خطة 4000/6000 + سند مقدم 3000 — مرآة البند (و)
function makeDuesDb() {
  return {
    contract: {
      findMany: async () => [
        {
          id: 7, contractNumber: "CON-R8", contractName: "عقد الجولة 8", description: "",
          contractType: "تشطيب", status: "نشط", contractDate: new Date("2025-11-01T12:00:00Z"),
          customerId: 1, amount: 10000, startDate: "", endDate: "",
          supStartDate: "", supMonths: 0, supMonthly: 0, supDiscount: 0, supWaivedMonths: 0, supWaiveReason: "",
          customer: { id: 1, name: "عميل الجولة 8", phone: "", address: "", governorate: "", area: "" },
          addendums: [],
          plan: [
            { id: 1, title: "القسط 1", dueDate: "2026-01-01", amount: 4000, sortOrder: 1, stageId: null, triggeredAt: null, notes: "", triggerKind: "by_date", isDownPayment: false, stage: null },
            { id: 2, title: "القسط 2", dueDate: "2026-06-01", amount: 6000, sortOrder: 2, stageId: null, triggeredAt: null, notes: "", triggerKind: "by_date", isDownPayment: false, stage: null },
          ],
          vouchers: [{ id: 900, voucherNumber: "RV-900", vdate: "2025-12-01", amount: 3000, allocation: "", advanceAmount: 3000 }],
        },
      ],
    },
    addendum: { findMany: async () => [] },
    voucher: {
      groupBy: async () => [{ contractId: 7, _sum: { amount: 3000 } }],
      findMany: async () => [{ id: 900, contractId: 7, vdate: "2025-12-01", amount: 3000, allocation: "", advanceAmount: 3000 }],
    },
    paymentPlanItem: {
      findMany: async () => [
        { id: 1, contractId: 7, title: "القسط 1", dueDate: "2026-01-01", amount: 4000, sortOrder: 1, stageId: null, triggeredAt: null, notes: "", triggerKind: "by_date", stage: null },
        { id: 2, contractId: 7, title: "القسط 2", dueDate: "2026-06-01", amount: 6000, sortOrder: 2, stageId: null, triggeredAt: null, notes: "", triggerKind: "by_date", stage: null },
      ],
    },
    voucherPaymentLink: { findMany: async () => [] },
    contractStage: { findMany: async () => [] },
  };
}

mock.module("@/lib/db", () => ({
  ...fiscalDbMockExports,
  db: makeDuesDb(), sysDb: {}, forCompany: () => ({}), currentCompanyId: async () => null,
}));
const realApiUtils = await import("@/lib/api-utils");
mock.module("@/lib/api-utils", () => ({
  ...realApiUtils,
  authGuard: async () => ({ user: { id: 1, modules: ["core", "contracting"], username: "owner", role: "admin" } }),
}));

const { GET: duesGET } = await import("@/app/api/reports/dues/route");

describe("F-4 — تقرير المستحقات (GET /api/reports/dues)", () => {
  test("عمود «مقدّم غير موزّع» يظهر بسطر العقد: متبقي 7000 ومقدّم مطبق بالكامل (poolLeft 0)", async () => {
    const res = await duesGET({ nextUrl: new URL("http://x/api/reports/dues") } as never);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      rows: { contractId: number; value: number; collected: number; remaining: number; advancePool: number; advanceUnapplied: number }[];
      totals: { remaining: number; advancePool: number; advanceUnapplied: number };
    };
    expect(body.rows.length).toBe(1);
    const row = body.rows[0];
    expect(row.value).toBe(10000);
    expect(row.collected).toBe(3000);
    expect(row.remaining).toBe(7000); // مستوى العقد: 10000 − 3000
    expect(row.advancePool).toBe(3000); // المقدّم الكلي ظاهر لا مخفي
    expect(row.advanceUnapplied).toBe(0); // وُزّع آليًا على أقدم قسط غير مسدد
    expect(body.totals.advancePool).toBe(3000);
    expect(body.totals.advanceUnapplied).toBe(0);
  });
});

// ==================== 4) لوحة المستحقات (reportStageDues) — نفس القاعدة الموحدة ====================

const rs = await import("@/lib/report-server");

describe("F-4 — لوحة المستحقات (reportStageDues): أعمدة المحصل عليه والمقدّم المطبّق", () => {
  test("القسط 1: مقدّم مطبّق 3000 ومتبقٍ 1000 — لا يُخفى الرقم الإجمالي 4000", async () => {
    const table = await rs.reportStageDues({ option: "all" });
    expect(table.heads).toContain("المقدّم المطبّق");
    expect(table.heads).toContain("المحصل عليه");
    // مجموع الدفعات لا يُخفى: القسطان 4000 + 6000 = 10000
    const amountCol = table.heads.indexOf("الدفعات");
    const advCol = table.heads.indexOf("المقدّم المطبّق");
    const remCol = table.heads.indexOf("المتبقي");
    const totalAmount = table.rows.reduce((s, r) => s + Number(r[amountCol] || 0), 0);
    const totalAdvance = table.rows.reduce((s, r) => s + Number(r[advCol] || 0), 0);
    const totalRem = table.rows.reduce((s, r) => s + Number(r[remCol] || 0), 0);
    expect(totalAmount).toBe(10000);
    expect(totalAdvance).toBe(3000); // وُزع كله على القسط 1 (أقدم قسط غير مسدد)
    expect(totalRem).toBe(7000); // 1000 + 6000 = متبقي العقد بالضبط
    expect(table.totals).toMatchObject({ advanceApplied: 3000, remaining: 7000 });
    const dueCol = table.heads.indexOf("المستحق الآن");
    const due = table.rows.reduce((sum, row) => sum + Number(row[dueCol]), 0);
    const footer = ["", "", "الإجمالي العام", "", "", "", 0, 3000, due, 7000, ""];
    expect(table.heads[0]).toBe("العميل");
    const output = reportForPresentation(table);
    expect(output.totals).toEqual(footer);
    expect(reportTableToSheet(output).totalsRow).toEqual(footer);
    const csv = footer.map((cell) => typeof cell === "number" ? Number(cell).toFixed(3) : cell).join(",");
    expect(rs.reportTableToCsv(output).split("\r\n")).toContain(csv);
  });
});
