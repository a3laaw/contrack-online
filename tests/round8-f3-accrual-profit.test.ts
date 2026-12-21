/**
 * جولة 8 — F-3: الربح الشامل لا يطرح تكلفة الباطن المستحقة — «الاستحقاق أساسًا والنقدي توضيحًا».
 * الدليل الحي (عقد CON-0004 R6V): محصل 3000، مدفوع 300، subCertCost مستحق = 1000،
 * لكن profit = 2700 وcomprehensiveProfit = 2700 — الحقل ظاهر ولا يدخل في الحساب.
 * التعريف المحسوم من المالك (نافذة الجولة 8):
 *  • الربح (استحقاق) = الإيراد المستحق (فواتير معتمدة غير ملغاة) − التكلفة المستحقة − العمالة
 *  • التكلفة المستحقة = صافي مدين 5xxx بأبعاد العقد من قيود posted — يشمل 5120 اعتماد
 *    المستخلص و5110 المواد؛ العكس يطرح آليًا (قيد العكس يحفظ الأبعاد).
 *  • منع الازدواج: دفعة الباطن التي تسدد استحقاقًا قائمًا تدين 2121 لا 5xxx — الباطن
 *    مرة واحدة عند الاعتماد (لا 1300 ولا 700). والعمود النقدي = المحصل − المدفوع موسوم توضيحيًا.
 * المطلوب (هـ): عقد فيه فاتورة + اعتماد مستخلص باطن 1000 + سداد جزئي 300 ← الربح الأساسي
 * يعدّ الباطن 1000 مرة واحدة: 4000 − 1000 = 3000.
 */

import { describe, expect, test, mock } from "bun:test";
import { fiscalDbMockExports } from "./fixtures/fiscal-db-mock-exports";

// عزل طبقة الخادم: بلا قاعدة بيانات حقيقية وبلا جلسة — الوحدات الحقيقية تُحمّل كاملة
// وتُنشر صادراتها مع استبدال الجواسيس فقط (نمط الجولة 7).
mock.module("server-only", () => ({}));

// ==================== 1) النواة النقية ====================

const { computeAccruedProfit, accruedMargin } = await import("@/lib/profit-accrual-core");

describe("F-3 — النواة النقية computeAccruedProfit", () => {
  test("مرآة الدليل الحي: فاتورة 4000 + مستخلص باطن معتمد 1000 + سداد 300 (لا يدخل) ← الربح 3000", () => {
    // التكلفة المستحقة القيدية = 1000 حصرًا (5120) — سداد الـ300 يدين 2121 فلا يدخل
    const r = computeAccruedProfit({ invoiced: 4000, accruedCost: 1000, laborCost: 0 });
    expect(r.accruedProfit).toBe(3000);
  });

  test("الازدواج الممنوع: لو دخل السداد 300 لكانت التكلفة 1300 ← النتيجة لا تساوي 2700 ولا 3300", () => {
    const r = computeAccruedProfit({ invoiced: 4000, accruedCost: 1000, laborCost: 0 });
    expect(r.accruedProfit).not.toBe(2700); // ازدواج السداد مع المستخلص
    expect(r.accruedProfit).not.toBe(3300); // نقص تكلفة المستخلص
  });

  test("العمالة تُطرح مرة واحدة (المساير بلا بُعد عقد في القيود — لا ازدواج مع 5xxx)", () => {
    const r = computeAccruedProfit({ invoiced: 4000, accruedCost: 1000, laborCost: 200 });
    expect(r.accruedProfit).toBe(2800);
  });

  test("المواد داخل التكلفة المستحقة أصلًا (5110 ببُعد العقد) — لا طرح ثانٍ", () => {
    // 5xxx = 5120 (باطن 1000) + 5110 (مواد 500) — المواد لا تطرح خارج accruedCost
    const r = computeAccruedProfit({ invoiced: 4000, accruedCost: 1500, laborCost: 0 });
    expect(r.accruedProfit).toBe(2500);
  });

  test("الخسارة الاستحقاقية تظهر سالبة بلا قصّ", () => {
    const r = computeAccruedProfit({ invoiced: 1000, accruedCost: 1500, laborCost: 100 });
    expect(r.accruedProfit).toBe(-600);
  });

  test("هامش الاستحقاق: عتبة المفوتر الدنيا 1 د.ك تعيد «—» (درس P3-13)", () => {
    expect(accruedMargin(0.064, -0.05)).toBe("—");
    expect(accruedMargin(4000, 3000)).toBe(75);
  });
});

// ==================== 2) خادم المصدر الواحد ====================

const accrual = await import("@/lib/profit-accrual-server");

/** حسابات وهمية: 5110 مواد، 5120 باطن، 2121 ذمة باطن (ليست تكلفة) */
const COST_5110 = { id: 511, code: "5110", name: "مواد وأدوات" };
const COST_5120 = { id: 512, code: "5120", name: "عمالة ومقاولو باطن" };
const LIABILITY_2121 = { id: 212, code: "2121", name: "مستحقات الباطن" };
const ALL_ACCOUNTS = [COST_5110, COST_5120, LIABILITY_2121];

/** عميل Prisma وهمي مجهز بالسيناريو — يتحقق من شكل WHERE عند كل استدعاء */
function makeFakeClient(scen: {
  journalLines: { contractId: number | null; accountId: number; debit: number; credit: number }[];
  invoices: { contractId: number; total: number; state: string; status: string }[];
  labor: { contractId: number; amount: number }[];
}) {
  const calls: string[] = [];
  return {
    calls,
    account: {
      findMany: async ({ where }: { where: { code?: { startsWith?: string }; isActive?: boolean } }) => {
        calls.push(`account.findMany(startsWith=${where.code?.startsWith ?? "?"})`);
        if (!where.isActive) throw new Error("فلتر isActive مطلوب على حسابات التكاليف");
        const pfx = where.code?.startsWith ?? "";
        return ALL_ACCOUNTS.filter((a) => a.code.startsWith(pfx));
      },
    },
    journalLine: {
      groupBy: async ({ by, where }: { by: string[]; where: { contractId?: { in?: number[] }; accountId?: { in?: number[] }; entry?: { status?: string } } }) => {
        calls.push(`journalLine.groupBy(accounts=[${(where.accountId?.in ?? []).join(",")}] posted=${where.entry?.status === "posted"})`);
        if (where.entry?.status !== "posted") throw new Error("يجب قصر التجميع على قيود posted");
        if (!by.includes("contractId")) throw new Error("التجميع يجب أن يكون ببُعد العقد");
        const accIds = where.accountId?.in ?? [];
        const contractIds = where.contractId?.in ?? [];
        const byContract = new Map<number, { debit: number; credit: number }>();
        for (const l of scen.journalLines) {
          if (!accIds.includes(l.accountId)) continue;
          if (l.contractId == null || !contractIds.includes(l.contractId)) continue;
          const cur = byContract.get(l.contractId) ?? { debit: 0, credit: 0 };
          cur.debit += l.debit;
          cur.credit += l.credit;
          byContract.set(l.contractId, cur);
        }
        return [...byContract.entries()].map(([contractId, v]) => ({
          contractId,
          _sum: { debit: v.debit, credit: v.credit },
        }));
      },
    },
    invoice: {
      groupBy: async ({ where }: { where: { status?: { not?: string }; state?: string } }) => {
        calls.push(`invoice.groupBy(state=${where.state ?? "?"} notVoid=${where.status?.not === "void"})`);
        if (where.status?.not !== "void") throw new Error("يجب استبعاد الفواتير الملغاة (status not void)");
        if (where.state !== "معتمد") throw new Error("الإيراد المستحق للفواتير المعتمدة حصرًا");
        const byContract = new Map<number, number>();
        for (const inv of scen.invoices) {
          if (inv.state !== "معتمد" || inv.status === "void") continue;
          byContract.set(inv.contractId, (byContract.get(inv.contractId) ?? 0) + inv.total);
        }
        return [...byContract.entries()].map(([contractId, total]) => ({ contractId, _sum: { total } }));
      },
    },
    laborAllocation: {
      groupBy: async ({ where }: { where: { batch?: { status?: { in?: string[] } } } }) => {
        calls.push(`laborAllocation.groupBy(status=[${(where.batch?.status?.in ?? []).join(",")}])`);
        const st = where.batch?.status?.in ?? [];
        if (!st.includes("approved") || !st.includes("paid")) throw new Error("العمالة من مساير معتمدة/مدفوعة فقط");
        const byContract = new Map<number, number>();
        for (const l of scen.labor) {
          byContract.set(l.contractId, (byContract.get(l.contractId) ?? 0) + l.amount);
        }
        return [...byContract.entries()].map(([contractId, amount]) => ({ contractId, _sum: { amount } }));
      },
    },
  };
}

describe("F-3 — خادم المصدر الواحد (profit-accrual-server)", () => {
  test("التكلفة المستحقة = صافي مدين 5xxx حصرًا: 5120 (1000) تدخل و2121 (سداد 300) لا تدخل", async () => {
    const client = makeFakeClient({
      journalLines: [
        { contractId: 7, accountId: COST_5120.id, debit: 1000, credit: 0 }, // اعتماد مستخلص باطن
        { contractId: 7, accountId: LIABILITY_2121.id, debit: 300, credit: 0 }, // سند تسديد جزئي
      ],
      invoices: [{ contractId: 7, total: 4000, state: "معتمد", status: "approved" }],
      labor: [],
    });
    const cost = await accrual.accruedCostByContract(client as never, [7]);
    expect(cost.get(7)).toBe(1000); // لا 1300 (لو دخل السداد) ولا 700
    const inv = await accrual.invoicedByContract(client as never, [7]);
    expect(inv.get(7)).toBe(4000);
    const labor = await accrual.laborCostByContract(client as never, [7]);
    expect(labor.get(7) ?? 0).toBe(0);
    const profit = computeAccruedProfit({ invoiced: inv.get(7) ?? 0, accruedCost: cost.get(7) ?? 0, laborCost: labor.get(7) ?? 0 });
    expect(profit.accruedProfit).toBe(3000);
    // توثيق بنيوي: استعلام التكلفة قصر على 5xxx حصرًا — حساب الذمة 2121 ليس ضمن المعرفات
    const costCall = client.calls.find((c) => c.startsWith("journalLine.groupBy"));
    expect(costCall).not.toContain("212");
  });

  test("عكس اعتماد مستخلص ملغى (دائن 5120 بأبعاد العقد) يطرح من التكلفة بالصافي", async () => {
    const client = makeFakeClient({
      journalLines: [
        { contractId: 7, accountId: COST_5120.id, debit: 1000, credit: 0 },
        { contractId: 7, accountId: COST_5120.id, debit: 0, credit: 1000 }, // قيد العكس
      ],
      invoices: [],
      labor: [],
    });
    const cost = await accrual.accruedCostByContract(client as never, [7]);
    expect(cost.get(7)).toBe(0);
  });

  test("الفاتورة الملغاة والمسودة مستبعدتان من الإيراد المستحق", async () => {
    const client = makeFakeClient({
      journalLines: [],
      invoices: [
        { contractId: 7, total: 4000, state: "معتمد", status: "approved" },
        { contractId: 7, total: 999, state: "معتمد", status: "void" },
        { contractId: 7, total: 777, state: "مسودة", status: "draft" },
      ],
      labor: [],
    });
    const inv = await accrual.invoicedByContract(client as never, [7]);
    expect(inv.get(7)).toBe(4000);
  });

  test("العمالة من المساير المعتمدة/المدفوعة فقط — تُطرح خارج 5xxx القيدية", async () => {
    const client = makeFakeClient({
      journalLines: [{ contractId: 7, accountId: COST_5120.id, debit: 1000, credit: 0 }],
      invoices: [{ contractId: 7, total: 4000, state: "معتمد", status: "approved" }],
      labor: [{ contractId: 7, amount: 200 }],
    });
    const [cost, inv, labor] = await Promise.all([
      accrual.accruedCostByContract(client as never, [7]),
      accrual.invoicedByContract(client as never, [7]),
      accrual.laborCostByContract(client as never, [7]),
    ]);
    const profit = computeAccruedProfit({ invoiced: inv.get(7) ?? 0, accruedCost: cost.get(7) ?? 0, laborCost: labor.get(7) ?? 0 });
    expect(profit.accruedProfit).toBe(2800);
  });

  test("بلا حسابات تكاليف في الدليل ← صفر بلا انهيار", async () => {
    const client = makeFakeClient({ journalLines: [], invoices: [], labor: [] });
    const orig = client.account.findMany;
    client.account.findMany = async (args: never) => [];
    void orig;
    const cost = await accrual.accruedCostByContract(client as never, [7]);
    expect(cost.size).toBe(0);
  });
});

// ==================== 3) المسار نفسه (GET /api/reports/profitability) ====================

// قاعدة وهمية عامة بالسيناريو الحي: فاتورة 4000 معتمدة، اعتماد مستخلص 5120/1000،
// سند تسديد 300 يدين 2121، محصل نقدي 3000 — بلا ملاحق ولا باطن قيمي ولا عمالة ولا مواد.
const CONTRACT_ID = 7;
const ROUTE_JOURNAL = [
  { contractId: CONTRACT_ID, accountId: COST_5120.id, debit: 1000, credit: 0 }, // اعتماد مستخلص باطن 1000
  { contractId: CONTRACT_ID, accountId: LIABILITY_2121.id, debit: 300, credit: 0 }, // سداد جزئي 300 (ذمة — ليست تكلفة)
];

function makeRouteDb() {
  return {
    contract: {
      findMany: async () => [
        {
          id: CONTRACT_ID, contractNumber: "CON-0004", contractName: "", description: "",
          contractType: "تشطيب", amount: 10000, customerId: 1,
          customer: { id: 1, name: "عميل الجولة 8" },
        },
      ],
    },
    account: {
      findMany: async ({ where }: { where: { code?: { startsWith?: string } } }) => {
        const pfx = where.code?.startsWith ?? "";
        return ALL_ACCOUNTS.filter((a) => a.code.startsWith(pfx)).map((a) => ({ id: a.id }));
      },
    },
    journalLine: {
      groupBy: async ({ where }: { where: { contractId?: { in?: number[] }; accountId?: { in?: number[] } } }) => {
        const accIds = where.accountId?.in ?? [];
        const byContract = new Map<number, { debit: number; credit: number }>();
        for (const l of ROUTE_JOURNAL) {
          if (!accIds.includes(l.accountId)) continue;
          if (l.contractId == null || !(where.contractId?.in ?? []).includes(l.contractId)) continue;
          const cur = byContract.get(l.contractId) ?? { debit: 0, credit: 0 };
          cur.debit += l.debit;
          cur.credit += l.credit;
          byContract.set(l.contractId, cur);
        }
        return [...byContract.entries()].map(([contractId, v]) => ({
          contractId,
          _sum: { debit: v.debit, credit: v.credit },
        }));
      },
    },
    invoice: {
      groupBy: async () => [{ contractId: CONTRACT_ID, _sum: { total: 4000 } }],
    },
    addendum: { findMany: async () => [] },
    voucher: {
      groupBy: async () => [{ contractId: CONTRACT_ID, _sum: { amount: 3000 } }],
      findMany: async () => [
        { contractId: CONTRACT_ID, amount: 300, partyType: "subcontractor", accountId: LIABILITY_2121.id, accountRef: { includeInProfitability: true } },
      ],
    },
    subContract: { groupBy: async () => [] },
    laborAllocation: { groupBy: async () => [] },
    stockDoc: { findMany: async () => [] },
  };
}

mock.module("@/lib/db", () => ({
  ...fiscalDbMockExports,
  db: makeRouteDb(), sysDb: {}, forCompany: () => ({}), currentCompanyId: async () => null,
}));
const realApiUtils = await import("@/lib/api-utils");
mock.module("@/lib/api-utils", () => ({
  ...realApiUtils,
  authGuard: async () => ({ user: { id: 1, modules: ["core", "contracting"], username: "owner", role: "admin" } }),
}));

const { GET } = await import("@/app/api/reports/profitability/route");

function makeReq(url: string): never {
  return { nextUrl: new URL(url) } as never;
}

describe("F-3 — المسار نفسه (GET /api/reports/profitability)", () => {
  test("السيناريو الحي: فاتورة 4000 + مستخلص معتمد 1000 + سداد 300 ← comprehensiveProfit = 3000 والنقدي 2700", async () => {
    const res = await GET(makeReq("http://x/api/reports/profitability?groupBy=contract"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      rows: { value: number; collected: number; cost: number; profit: number; invoiced: number; accruedCost: number; comprehensiveProfit: number; subCertCost: number; laborCost: number }[];
      totals: { comprehensiveProfit: number; profit: number; invoiced: number; accruedCost: number };
    };
    expect(body.rows.length).toBe(1);
    const row = body.rows[0];
    // الأساس الاستحقاقي: 4000 − 1000 = 3000 (الباطن مرة واحدة — لا 2700 ولا 3300)
    expect(row.invoiced).toBe(4000);
    expect(row.accruedCost).toBe(1000);
    expect(row.comprehensiveProfit).toBe(3000);
    expect(row.comprehensiveProfit).not.toBe(2700);
    expect(row.comprehensiveProfit).not.toBe(3300);
    // العمود النقدي التوضيحي: 3000 محصل − 300 سند تسديد = 2700
    expect(row.collected).toBe(3000);
    expect(row.cost).toBe(300);
    expect(row.profit).toBe(2700);
    // عمود تفصيلي 5120 يظل ظاهرًا
    expect(row.subCertCost).toBe(1000);
    // الإجماليات بنفس المنطق
    expect(body.totals.invoiced).toBe(4000);
    expect(body.totals.accruedCost).toBe(1000);
    expect(body.totals.comprehensiveProfit).toBe(3000);
    expect(body.totals.profit).toBe(2700);
  });

  test("التجميع حسب العميل: الربح الاستحقاقي يجمع الإيراد والتكلفة والعمالة لا الأعمدة النقدية", async () => {
    const res = await GET(makeReq("http://x/api/reports/profitability?groupBy=customer"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      rows: { customerId: number; invoiced: number; accruedCost: number; comprehensiveProfit: number; profit: number }[];
    };
    expect(body.rows.length).toBe(1);
    expect(body.rows[0].customerId).toBe(1);
    expect(body.rows[0].comprehensiveProfit).toBe(3000);
    expect(body.rows[0].profit).toBe(2700);
  });
});
