/**
 * جولة 9 — R9-a: اختبار آلي لسيناريو F-4 الأصلي بالأرقام الحرفية من المالك.
 * المرجع: upload/contrack-glm-fix-prompt-round9-40d5610d.txt — البند [R9-a].
 * السيناريو الأصلي الذي أُبلغ عنه حيًا ولم يُختبر آليًا من قبل:
 *  • عقد 10000، خطة 4000 ثم 6000، سند قبض مقدّم 3000 غير مربوط بقسط
 *    ← القسط 1: advanceApplied=3000، remaining=1000 · القسط 2: remaining=6000
 *    ← advancePool=3000، poolLeft=0
 *  • مقدّم 5000 ← القسط 1 مسدد، القسط 2 remaining=5000
 *  • مقدّم 3000 + رابط صريح 500 على القسط 2 ← القسط 2 explicit=500 والمقدّم 3000 كله على القسط 1
 *  • سند ملغى لا يُحتسب · مقدّم 12000 (أكثر من العقد) ← poolLeft=2000
 *  • نفس الأرقام في /api/reports/dues وcustomer-file وتقرير الخطة
 *    (الدالة المشتركة + قراءة الحقول في كل route — دون إعادة كتابة أجزاء سليمة)
 */

import { describe, expect, test, mock } from "bun:test";
import { fiscalDbMockExports } from "./fixtures/fiscal-db-mock-exports";

mock.module("server-only", () => ({}));

// ==================== 1) المحرك المشترك computeContractPaymentPlan ====================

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

describe("R9-a — المحرك المشترك: سيناريو F-4 الأصلي بالأرقام الحرفية", () => {
  test("(a-1) عقد 10000 خطة 4000/6000 مقدّم 3000 غير مربوط ← القسط 1: advanceApplied=3000 متبقٍ 1000 · القسط 2: متبقٍ 6000 · advancePool=3000 poolLeft=0", () => {
    const r = computeContractPaymentPlan(plan4000_6000(), [receipt(3000, 920)], [], { today });
    expect(r.advancePool).toBe(3000);
    const [l1, l2] = r.lines;
    expect(l1.amountN).toBe(4000);
    expect(l1.explicit).toBe(0);
    expect(l1.advanceApplied).toBe(3000);
    expect(l1.remaining).toBe(1000);
    expect(l2.advanceApplied).toBe(0);
    expect(l2.remaining).toBe(6000);
    expect(r.poolLeft).toBe(0);
    // الاتساق الكلي: مجموع متبقي الخطة = متبقي العقد (10000 − 3000)
    expect(r.lines.reduce((s, l) => s + l.remaining, 0)).toBe(7000);
  });

  test("(a-2) مقدّم 5000 ← القسط 1 مسدد والقسط 2 متبقٍ 5000", () => {
    const r = computeContractPaymentPlan(plan4000_6000(), [receipt(5000, 921)], [], { today });
    const [l1, l2] = r.lines;
    expect(l1.advanceApplied).toBe(4000);
    expect(l1.remaining).toBe(0);
    expect(l1.state).toBe("paid");
    expect(l2.advanceApplied).toBe(1000);
    expect(l2.remaining).toBe(5000);
    expect(r.poolLeft).toBe(0);
  });

  test("(a-3) مقدّم 3000 + رابط صريح 500 على القسط 2 ← القسط 2 explicit=500 والمقدّم 3000 كله على القسط 1", () => {
    // سند المقدّم 3000 بلا روابط + سند قبض آخر 500 مربوط صراحةً بالقسط 2
    const r = computeContractPaymentPlan(
      plan4000_6000(),
      [receipt(3000, 922), receipt(500, 923)],
      [{ voucherId: 923, lineId: 2, amount: 500 }],
      { today }
    );
    const [l1, l2] = r.lines;
    // القسط 2: الروابط الصريحة أولًا — explicit=500 لا يستهلك بركة المقدّم
    expect(l2.explicit).toBe(500);
    expect(l2.advanceApplied).toBe(0);
    expect(l2.remaining).toBe(5500);
    // المقدّم 3000 كله على القسط 1 (أقدم قسط غير مسدد)
    expect(l1.advanceApplied).toBe(3000);
    expect(l1.remaining).toBe(1000);
    expect(r.advancePool).toBe(3000);
    expect(r.poolLeft).toBe(0);
    // مجموع متبقي الخطة = متبقي العقد
    expect(r.lines.reduce((s, l) => s + l.remaining, 0)).toBe(6500);
  });

  test("(a-4) سند ملغى لا يُحتسب ← المقدّم صفر والقسط 1 متبقٍ 4000 كاملًا", () => {
    const r = computeContractPaymentPlan(plan4000_6000(), [receipt(3000, 924, true)], [], { today });
    expect(r.advancePool).toBe(0);
    expect(r.lines[0].advanceApplied).toBe(0);
    expect(r.lines[0].remaining).toBe(4000);
    expect(r.lines[1].remaining).toBe(6000);
    expect(r.poolLeft).toBe(0);
  });

  test("(a-5) مقدّم 12000 (أكثر من العقد) ← poolLeft=2000 والأقساط كلها مسددة", () => {
    const r = computeContractPaymentPlan(plan4000_6000(), [receipt(12000, 925)], [], { today });
    expect(r.advancePool).toBe(12000);
    expect(r.lines.every((l) => l.remaining === 0)).toBe(true);
    expect(r.poolLeft).toBe(2000);
  });
});

// ==================== 2) قاعدة وهمية موحدة — نفس السيناريو في الـroutes الثلاثة ====================
// عقد 70 بقيمة 10000 + خطة 4000/6000 + سند قبض مقدّم 3000 غير مربوط —
// تخدم: dues route + customer-file route + تقرير الخطة (loadContractCore)

const CONTRACT = {
  id: 70,
  contractNumber: "CON-R9",
  contractName: "عقد الجولة 9",
  description: "",
  contractType: "تشطيب",
  status: "نشط",
  contractDate: new Date("2025-11-01T12:00:00Z"),
  customerId: 5,
  amount: 10000,
  startDate: "",
  endDate: "",
  supStartDate: "",
  supMonths: 0,
  supMonthly: 0,
  supDiscount: 0,
  supWaivedMonths: 0,
  supWaiveReason: "",
  customer: { id: 5, name: "عميل الجولة 9", phone: "", customerCode: "C-005" },
};

const PLAN_ROWS = [
  { id: 11, contractId: 70, title: "القسط 1", dueDate: "2026-01-01", amount: 4000, sortOrder: 1, stageId: null, triggeredAt: null, notes: "", triggerKind: "by_date", isDownPayment: false, stage: null, refLinks: [] },
  { id: 12, contractId: 70, title: "القسط 2", dueDate: "2026-06-01", amount: 6000, sortOrder: 2, stageId: null, triggeredAt: null, notes: "", triggerKind: "by_date", isDownPayment: false, stage: null, refLinks: [] },
];

const RECEIPT_ADVANCE = { id: 920, contractId: 70, voucherNumber: "RV-920", vdate: "2025-12-01", amount: 3000, allocation: "", advanceAmount: 3000, cancelled: false, method: "نقداً", chequeDueDate: "" };

function makeRound9Db() {
  return {
    companySetting: { findMany: async () => [] },
    account: { findMany: async () => [] },
    customer: {
      findUnique: async () => ({ id: 5, customerCode: "C-005", name: "عميل الجولة 9", phone: "", email: "", governorate: "", area: "", block: "", plot: "", address: "", notes: "", folderPath: "" }),
    },
    contract: {
      findUnique: async ({ where }: { where: { id?: number } }) =>
        where?.id === 70 ? CONTRACT : null,
      findMany: async () => [
        {
          id: 70, contractNumber: "CON-R9", contractName: "عقد الجولة 9", description: "",
          contractType: "تشطيب", status: "نشط", contractDate: CONTRACT.contractDate,
          customerId: 5, amount: 10000,
          customer: { id: 5, name: "عميل الجولة 9" },
        },
      ],
    },
    addendum: { findMany: async () => [] },
    voucher: {
      groupBy: async ({ where }: { where: { vtype?: string; _sum?: unknown } }) =>
        where?.vtype === "receipt" ? [{ contractId: 70, _sum: { amount: 3000 } }] : [],
      findMany: async ({ where }: { where: { vtype?: string; method?: unknown } }) => {
        if (where?.method) return []; // شيكات 14 يوم
        if (where?.vtype === "receipt") return [RECEIPT_ADVANCE];
        return [];
      },
    },
    paymentPlanItem: {
      findMany: async () => PLAN_ROWS.map((p) => ({ ...p })),
    },
    voucherPaymentLink: { findMany: async () => [] },
    contractStage: { findMany: async () => [] },
    contractEvent: { findMany: async () => [] },
  };
}

mock.module("@/lib/db", () => ({
  ...fiscalDbMockExports,
  db: makeRound9Db(), sysDb: {}, forCompany: () => ({}), currentCompanyId: async () => null,
}));
const realApiUtils = await import("@/lib/api-utils");
mock.module("@/lib/api-utils", () => ({
  ...realApiUtils,
  authGuard: async () => ({ user: { id: 1, modules: ["core", "contracting"], username: "owner", role: "admin" } }),
}));

// ==================== 3) تقرير المستحقات GET /api/reports/dues ====================

const { GET: duesGET } = await import("@/app/api/reports/dues/route");

describe("R9-a — تقرير المستحقات (GET /api/reports/dues): نفس أرقام السيناريو", () => {
  test("سطر العقد: متبقٍ 7000 · advancePool=3000 · advanceUnapplied=0", async () => {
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
    expect(row.remaining).toBe(7000);
    expect(row.advancePool).toBe(3000);
    expect(row.advanceUnapplied).toBe(0);
    expect(body.totals.advancePool).toBe(3000);
    expect(body.totals.advanceUnapplied).toBe(0);
  });
});

// ==================== 4) ملف العميل GET /api/customer-file/[id] ====================

const { GET: customerFileGET } = await import("@/app/api/customer-file/[id]/route");

describe("R9-a — ملف العميل (GET /api/customer-file/[id]): نفس أرقام السيناريو", () => {
  test("العقد: current=10000 collected=3000 remaining=7000 · advancePool=3000 advanceUnapplied=0", async () => {
    const res = await customerFileGET({} as never, { params: Promise.resolve({ id: "5" }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      contracts: { id: number; current: number; collected: number; remaining: number; advancePool: number; advanceUnapplied: number }[];
      totals: { current: number; collected: number; remaining: number; advanceUnapplied: number };
    };
    expect(body.contracts.length).toBe(1);
    const c = body.contracts[0];
    expect(c.current).toBe(10000);
    expect(c.collected).toBe(3000);
    expect(c.remaining).toBe(7000);
    expect(c.advancePool).toBe(3000);
    expect(c.advanceUnapplied).toBe(0);
    expect(body.totals.advanceUnapplied).toBe(0);
    expect(body.totals.remaining).toBe(7000);
  });
});

// ==================== 5) تقرير الخطة GET /api/contracts/[id]/plan ====================

const { GET: planGET } = await import("@/app/api/contracts/[id]/plan/route");

describe("R9-a — تقرير الخطة (GET /api/contracts/[id]/plan): نفس أرقام السيناريو", () => {
  test("سطور الخطة: القسط 1 advanceApplied=3000 متبقٍ 1000 · القسط 2 متبقٍ 6000", async () => {
    const res = await planGET({} as never, { params: Promise.resolve({ id: "70" }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      collected: number;
      lines: { id: number; amountN: number; explicit: number; advanceApplied: number; remaining: number }[];
    };
    expect(body.lines.length).toBe(2);
    const [l1, l2] = body.lines;
    expect(l1.amountN).toBe(4000);
    expect(l1.advanceApplied).toBe(3000);
    expect(l1.remaining).toBe(1000);
    expect(l2.advanceApplied).toBe(0);
    expect(l2.remaining).toBe(6000);
    // اتصال المستويات: مجموع متبقي الخطة = متبقي العقد في نفس الرد
    expect(body.collected).toBe(3000);
    expect(body.lines.reduce((s, l) => s + l.remaining, 0)).toBe(7000);
  });
});
