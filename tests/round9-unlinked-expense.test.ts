/**
 * جولة 9 — R9-b: مصروف بلا ربط بعقد — تحذير + مؤشر «تكاليف غير مرتبطة بعقد».
 * المرجع: upload/contrack-glm-fix-prompt-round9-40d5610d.txt — البند [R9-b].
 * المطلوب (د): صرف بلا عقد ← يظهر في «غير مرتبطة» ولا يغيّر ربح العقود —
 *  1) unlinkedCostTotal: صافي مدين 5xxx بلا بُعد عقد (contractId null) من قيود posted —
 *     خطوط العقد بأبعاده لا تدخل فيه.
 *  2) تقرير ربحية العقود (reportContracts option=profitability): سطر مؤشر بالمبلغ في
 *     عمود «تكاليف مستحقة» مع accent ورابط السندات المعنية — وإجماليات العقود كما هي
 *     (المؤشر لا يغيّر ربح أي عقد ولا الإجمالي الاستحقاقي).
 *  3) قائمة السندات المعنية: GET /api/vouchers?unlinkedExpense=1 ← صرف سارٍ بلا عقد على 5xxx.
 * لا تغيير في منطق الحساب نفسه (المؤشر عرضي حصرًا).
 */

import { describe, expect, test, mock } from "bun:test";
import { fiscalDbMockExports } from "./fixtures/fiscal-db-mock-exports";

mock.module("server-only", () => ({}));

// ==================== سيناريو موحد ====================
// عقد 1 بقيمة 10000: قيود 5xxx بأبعاده 2000 مدين — وسند صرف بلا عقد على 5xxx قيدُه 500 مدين.
// الصواب: 2000 داخل تكلفة العقد · 500 في «غير مرتبطة» فقط · ربح العقد والإجماليات كما هي.

let lastAggregateWhere: Record<string, unknown> | null = null;
let lastVouchersWhere: Record<string, unknown> | null = null;

const UNLINKED_VOUCHER = {
  id: 900,
  voucherNumber: "PV-900",
  vtype: "payment",
  vdate: "2026-12-08",
  party: "مصروف بلا عقد",
  partyType: "",
  partyId: null,
  method: "نقداً",
  account: "الصندوق",
  amount: 500,
  advanceAmount: 0,
  description: "صرف مصروف بلا عقد — تجربة R9-b",
  notes: "",
  contractId: null,
  subContractId: null,
  allocation: "",
  accountId: 501,
  accountSnapshot: "مصروفات عمومية",
  custodyAccountId: null,
  advanceEmployeeId: null,
  parentVoucherId: null,
  receiptGroupRef: null,
  receiptGroupLine: null,
  cancelled: false,
  cancelReason: "",
  cancelledAt: null,
  contract: null,
  subContract: null,
  employee: null,
  feeChildren: [],
  accountRef: { name: "مصروفات عمومية", code: "5200" },
};

const CONTRACT_ROW = {
  id: 1,
  contractNumber: "CON-R9B",
  contractName: "عقد R9-b",
  contractType: "تشطيب",
  status: "نشط",
  contractDate: new Date("2026-11-01T12:00:00Z"),
  amount: 10000,
  supStartDate: "",
  supMonths: 0,
  supMonthly: 0,
  supDiscount: 0,
  supWaivedMonths: 0,
  customer: { id: 1, name: "عميل R9-b", phone: "", address: "", governorate: "", area: "" },
  addendums: [],
  plan: [],
  vouchers: [],
};

function makeDb() {
  return {
    contract: {
      findMany: async () => [{ ...CONTRACT_ROW }],
    },
    voucherPaymentLink: { findMany: async () => [] },
    contractStage: { findMany: async () => [] },
    voucher: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        lastVouchersWhere = where;
        // مسار قائمة السندات (فلتر unlinkedExpense) — بلا OR وبـ contractId null
        if ((where as { contractId?: unknown }).contractId === null) return [{ ...UNLINKED_VOUCHER }];
        return []; // مسار payRows — صرف العقود (السند بلا عقد لا يتبع أي عقد)
      },
    },
    subContract: { findMany: async () => [] },
    laborAllocation: { groupBy: async () => [] },
    invoice: { groupBy: async () => [] },
    account: { findMany: async () => [{ id: 501 }, { id: 5120 }] },
    journalLine: {
      groupBy: async () => [{ contractId: 1, _sum: { debit: 2000, credit: 0 } }],
      aggregate: async ({ where }: { where: Record<string, unknown> }) => {
        lastAggregateWhere = where;
        return { _sum: { debit: 500, credit: 0 } };
      },
    },
    customer: { findMany: async () => [] },
    subcontractor: { findMany: async () => [] },
    journalEntry: { findMany: async () => [] },
  };
}

mock.module("@/lib/db", () => ({
  ...fiscalDbMockExports,
  db: makeDb(), sysDb: {}, forCompany: () => ({}), currentCompanyId: async () => null,
}));
const realApiUtils = await import("@/lib/api-utils");
mock.module("@/lib/api-utils", () => ({
  ...realApiUtils,
  authGuard: async () => ({ user: { id: 1, username: "owner", role: "admin" } }),
}));

// ==================== 1) المصدر الواحد unlinkedCostTotal ====================

const pas = await import("@/lib/profit-accrual-server");
const { db: mockedDb } = await import("@/lib/db");

describe("R9-b — unlinkedCostTotal: صافي مدين 5xxx بلا بُعد عقد", () => {
  test("صرف بلا عقد 500 ← يظهر في «غير مرتبطة» — والاستعلام بـ contractId null وقيود posted", async () => {
    const total = await pas.unlinkedCostTotal(mockedDb as never);
    expect(total).toBe(500);
    expect(lastAggregateWhere).not.toBeNull();
    const w = lastAggregateWhere as { contractId?: unknown; accountId?: unknown; entry?: { status?: string } };
    expect(w.contractId).toBeNull();
    expect(w.entry?.status).toBe("posted");
    expect((w.accountId as { in: number[] }).in).toContain(501);
  });
});

// ==================== 2) تقرير ربحية العقود — سطر المؤشر ====================

const rs = await import("@/lib/report-server");

describe("R9-b — تقرير الربحية: سطر «تكاليف غير مرتبطة بعقد» لا يغيّر ربح أي عقد", () => {
  test("تكلفة العقد 2000 حصرًا · سطر المؤشر 500 مميزًا · رابط السندات المعنية موجود", async () => {
    const table = await (rs as { reportContracts: (o: { option?: string }) => Promise<{
      heads: string[];
      rows: (string | number)[][];
      accentRows: number[];
      totals: Record<string, number | string>;
      link?: { action: string; label: string };
    }> }).reportContracts({ option: "profitability" });

    const accruedCol = table.heads.indexOf("تكاليف مستحقة (5xxx + عمالة)");
    expect(accruedCol).toBeGreaterThanOrEqual(0);

    // صف العقد: تكلفته المستحقة من قيوده بأبعاده (2000) — السند بلا عقد لم يدخلها
    const contractRow = table.rows[0];
    expect(contractRow[accruedCol]).toBe(2000);

    // سطر المؤشر: 500 في عمود التكاليف المستحقة — مميزًا بـ accent ولا يغيّر الإجماليات
    const indIdx = table.rows.findIndex((r) => String(r[0]).startsWith("تكاليف غير مرتبطة بعقد"));
    expect(indIdx).toBeGreaterThan(0);
    expect(table.rows[indIdx][accruedCol]).toBe(500);
    expect(table.accentRows).toContain(indIdx);
    expect(table.totals.accruedCost).toBe(2000); // الإجمالي كما هو — المؤشر خارج الإجماليات
    expect(table.totals.accruedProfit).toBe(-2000); // إيراد مفوتر 0 − تكلفة 2000 — لم يتأثر بالـ500

    // رابط قائمة السندات المعنية
    expect(table.link?.action).toBe("unlinked-expense-vouchers");
    expect(table.link?.label.length).toBeGreaterThan(0);
  });
});

// ==================== 3) قائمة السندات المعنية GET /api/vouchers?unlinkedExpense=1 ====================

const { GET: vouchersGET } = await import("@/app/api/vouchers/route");

describe("R9-b — قائمة السندات المعنية (فلتر unlinkedExpense)", () => {
  test("صرف سارٍ بلا عقد على 5xxx حصرًا — الاستعلام مقيّد بـ contractId null", async () => {
    const res = await vouchersGET({ nextUrl: new URL("http://x/api/vouchers?unlinkedExpense=1") } as never);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { vouchers: { id: number; voucherNumber: string; vtype: string; contractId: number | null }[] };
    expect(body.vouchers.length).toBe(1);
    expect(body.vouchers[0].voucherNumber).toBe("PV-900");
    expect(body.vouchers[0].contractId).toBeNull();

    // حيث-الاستعلام: صرف سارٍ بلا بُعد عقد على حسابات التكاليف (501/5120)
    const w = lastVouchersWhere as {
      vtype?: string;
      cancelled?: boolean;
      contractId?: unknown;
      accountId?: { in: number[] };
    };
    expect(w.vtype).toBe("payment");
    expect(w.cancelled).toBe(false);
    expect(w.contractId).toBeNull();
    expect(w.accountId?.in).toEqual(expect.arrayContaining([501, 5120]));
  });
});
