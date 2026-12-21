/**
 * جولة 7 — F-2: إلغاء مستخلص باطن معتمد وعليه سندات صرف سارية على عقد الباطن.
 * الدليل الحي (TEST #56/#58): SUBIPC-0002 (صافي 850) اعتُمدت (قيد 56) ثم أُنشئ
 * سند صرف يدوي PV-0011 بـ300 على نفس عقد الباطن، وبعدها أُلغيت المستخلص بـ200 —
 * عكس قيد الاعتماد بالكامل (58) بينما بقي السند 300 مدينًا على 2121 بلا استحقاق
 * يقابله ← رصيد المقاول مدين 300 صامتًا.
 * الإصلاح المختبر هنا:
 *  • حارس نقي subCertCancelGuard: Σ سندات الصرف السارية مقابل (صافي المستخلصات
 *    المعتمدة/المدفوعة الأخرى + الدفعة المقدمة المسجلة) — الفارق الموجب رفض 400
 *    يذكر أرقام السندات.
 *  • مسار الإلغاء الحقيقي: الحساب داخل المعاملة، والتجاوز الواعي allowAdvance:true
 *    + سبب يمر ويُسجل في التدقيق.
 */

import { describe, expect, test, mock } from "bun:test";
import { fiscalDbMockExports } from "./fixtures/fiscal-db-mock-exports";
import { subCertCancelGuard, SUBCERT_APPROVED, SUBCERT_DRAFT, SUBCERT_PAID } from "@/lib/phase-a-core";

// ==================== الحارس النقي ====================

describe("F-2 — حارس إلغاء المستخلص المعتمد (نقي)", () => {
  test("مرآة الدليل الحي: PV-0011 بـ300 بلا مستخلصات أخرى ولا دفعة مقدمة — مرفوض يذكر رقم السند والمدين", () => {
    const g = subCertCancelGuard({
      certStatus: SUBCERT_APPROVED,
      payments: [{ voucherNumber: "PV-0011", amount: 300 }],
      otherApprovedNet: 0,
      advanceAmount: 0,
    });
    expect(g.ok).toBe(false);
    if (g.ok) return;
    expect(g.error).toContain("PV-0011");
    expect(g.error).toContain("300");
    expect(g.error).toContain("مدين");
    expect(g.error).toContain("دفعةً مقدمة");
  });

  test("سندات متعددة: كل الأرقام تُذكر والمدين مجموعها", () => {
    const g = subCertCancelGuard({
      certStatus: SUBCERT_APPROVED,
      payments: [
        { voucherNumber: "PV-0011", amount: 300 },
        { voucherNumber: "PV-0012", amount: 200 },
      ],
      otherApprovedNet: 0,
      advanceAmount: 0,
    });
    expect(g.ok).toBe(false);
    if (g.ok) return;
    expect(g.error).toContain("PV-0011");
    expect(g.error).toContain("PV-0012");
    expect(g.error).toContain("500");
  });

  test("مستخلص معتمد آخر صافيه 500 يسدد السندات 300 — مسموح", () => {
    const g = subCertCancelGuard({
      certStatus: SUBCERT_APPROVED,
      payments: [{ voucherNumber: "PV-0011", amount: 300 }],
      otherApprovedNet: 500,
      advanceAmount: 0,
    });
    expect(g.ok).toBe(true);
  });

  test("الدفعة المقدمة المسجلة 300 تسدد السند 300 — مسموح", () => {
    const g = subCertCancelGuard({
      certStatus: SUBCERT_APPROVED,
      payments: [{ voucherNumber: "PV-0011", amount: 300 }],
      otherApprovedNet: 0,
      advanceAmount: 300,
    });
    expect(g.ok).toBe(true);
  });

  test("تغطية جزئية (مستخلص آخر 100 + مقدم 100 للسند 300): مرفوض بالمتبقي 100", () => {
    const g = subCertCancelGuard({
      certStatus: SUBCERT_APPROVED,
      payments: [{ voucherNumber: "PV-0011", amount: 300 }],
      otherApprovedNet: 100,
      advanceAmount: 100,
    });
    expect(g.ok).toBe(false);
    if (g.ok) return;
    expect(g.error).toContain("100");
  });

  test("المسودة/المقدم بلا استحقاق قائم — يمر حتى مع سندات سارية (حارس المعتمد حصرًا)", () => {
    for (const st of [SUBCERT_DRAFT, "مقدم"]) {
      const g = subCertCancelGuard({
        certStatus: st,
        payments: [{ voucherNumber: "PV-0011", amount: 300 }],
        otherApprovedNet: 0,
        advanceAmount: 0,
      });
      expect(g.ok).toBe(true);
    }
  });

  test("بلا سندات صرف سارية — يمر بلا فحص", () => {
    const g = subCertCancelGuard({
      certStatus: SUBCERT_APPROVED,
      payments: [],
      otherApprovedNet: 0,
      advanceAmount: 0,
    });
    expect(g.ok).toBe(true);
  });

  test("الحالات المدفوعة تحمل استحقاقًا قائمًا — تدخل التغطية كالمعتمدة", () => {
    const g = subCertCancelGuard({
      certStatus: SUBCERT_APPROVED,
      payments: [{ voucherNumber: "PV-0011", amount: 300 }],
      otherApprovedNet: 300,
      advanceAmount: 0,
    });
    expect(g.ok).toBe(true);
    expect(SUBCERT_PAID).toBe("مدفوع"); // توثيق: المدفوع محسوب ضمن التغطية في المسار
  });
});

// ==================== مسار الإلغاء نفسه (POST /api/sub-certificates/[id]/cancel) ====================

// عزل طبقة الخادم: بلا قاعدة بيانات وبلا جلسة. الوحدات الحقيقية تُحمَّل كاملة
// وتُنشر صادراتها مع استبدال الجواسيس فقط — sub-certificate-server يبقى واقعيًا
// (المحمّل loadSubActivePayments والعكس عبر الواجهة الحقيقية) للوفاء بـ«المسار نفسه».
mock.module("server-only", () => ({}));

type CertRow = {
  id: number; certNumber: string; status: string; subContractId: number | null; netAmount: number; cancelReason?: string | null;
};
type PayRow = { id: number; voucherNumber: string; amount: number };

const auditCalls: Record<string, unknown>[] = [];
const reverseEntryCalls: unknown[][] = [];
const certUpdates: Record<string, unknown>[] = [];

/** حالة كل اختبار — تُعاد قبل كل POST */
let scen: {
  cert: CertRow;
  sc: { id: number; subcontractorId: number; contractId: number; advanceAmount: number } | null;
  payments: PayRow[];
  otherNetSum: number;
  hasApprovalEntry: boolean;
} = resetScen();

function resetScen() {
  return {
    cert: { id: 7, certNumber: "SUBIPC-0002", status: SUBCERT_APPROVED, subContractId: 5, netAmount: 850 },
    sc: { id: 5, subcontractorId: 12, contractId: 4, advanceAmount: 0 },
    payments: [{ id: 11, voucherNumber: "PV-0011", amount: 300 }],
    otherNetSum: 0,
    hasApprovalEntry: true,
  };
}

const fakeTx = {
  subContract: {
    findUnique: async () => scen.sc,
  },
  voucher: {
    findMany: async () => scen.payments,
  },
  subCertificate: {
    aggregate: async () => ({ _sum: { netAmount: scen.otherNetSum } }),
    update: async ({ data }: { data: Record<string, unknown> }) => {
      certUpdates.push(data);
      return { id: scen.cert.id };
    },
  },
  journalEntry: {
    findFirst: async (args: { where: Record<string, unknown> }) =>
      "reversalOfId" in args.where ? null : scen.hasApprovalEntry ? { id: 88 } : null,
  },
};

mock.module("@/lib/db", () => ({
  ...fiscalDbMockExports,
  db: {
    $transaction: async (cb: (tx: unknown) => unknown) => cb(fakeTx),
    subCertificate: { findUnique: async () => scen.cert },
  },
  sysDb: {},
  forCompany: () => ({}),
  currentCompanyId: async () => null,
}));

const realApi = await import("@/lib/api-utils");
mock.module("@/lib/api-utils", () => ({
  ...realApi,
  authGuard: async () => ({ user: { id: 1, modules: ["core", "contracting"], username: "tester", role: "admin", companyId: 27 } }),
  audit: async (_tx: unknown, payload: Record<string, unknown>) => {
    auditCalls.push(payload);
  },
}));

const realJournal = await import("@/lib/journal-server");
mock.module("@/lib/journal-server", () => ({
  ...realJournal,
  reverseJournalEntry: async (tx: unknown, entryId: number, reason: string, actor: string) => {
    reverseEntryCalls.push([tx, entryId, reason, actor]);
    return { id: 990_001, entryNo: 999 };
  },
}));

const { POST } = await import("@/app/api/sub-certificates/[id]/cancel/route");

function post(body: Record<string, unknown>) {
  const req = { json: async () => body } as unknown as import("next/server").NextRequest;
  return POST(req, { params: Promise.resolve({ id: String(scen.cert.id) }) }) as Promise<Response>;
}

describe("F-2 — مسار إلغاء المستخلص (المسار نفسه)", () => {
  test("إلغاء معتمد عليه سند 300 بلا تغطية: 400 يذكر PV-0011 ولا يحدث أي كتابة", async () => {
    scen = resetScen();
    certUpdates.length = 0;
    auditCalls.length = 0;
    reverseEntryCalls.length = 0;
    const res = await post({ reason: "إلغاء TEST" });
    expect(res.status).toBe(400);
    const j = (await res.json()) as { error: string };
    expect(j.error).toContain("PV-0011");
    expect(j.error).toContain("300");
    expect(j.error).toContain("مدين");
    // التراجع الكلي: لا تحديث ولا عكس قيد ولا تدقيق
    expect(certUpdates.length).toBe(0);
    expect(reverseEntryCalls.length).toBe(0);
    expect(auditCalls.length).toBe(0);
  });

  test("نفس الإلغاء مع allowAdvance:true وسبب: يمر 200 ويسجل التجاوز في التدقيق بأرقام السندات", async () => {
    scen = resetScen();
    certUpdates.length = 0;
    auditCalls.length = 0;
    reverseEntryCalls.length = 0;
    const res = await post({ reason: "السندات دفعات مقدمة TEST", allowAdvance: true });
    expect(res.status).toBe(200);
    const j = (await res.json()) as { status: string; allowAdvance?: boolean };
    expect(j.status).toBe("ملغي");
    expect(j.allowAdvance).toBe(true);
    // عكس قيد الاعتماد + تحديث الحالة + تدقيق يذكر التجاوز ورقم السند
    expect(reverseEntryCalls.length).toBe(1);
    expect(reverseEntryCalls[0][1]).toBe(88);
    expect(certUpdates.length).toBe(1);
    expect(certUpdates[0].status).toBe("ملغي");
    expect(auditCalls.length).toBe(1);
    const reason = String(auditCalls[0].reason);
    expect(reason).toContain("السندات دفعات مقدمة TEST");
    expect(reason).toContain("تجاوز حارس المستحقات");
    expect(reason).toContain("PV-0011");
  });

  test("مستخلص معتمد آخر صافيه 500 يغطي السند 300: الإلغاء يمر بلا allowAdvance", async () => {
    scen = resetScen();
    scen.otherNetSum = 500;
    certUpdates.length = 0;
    auditCalls.length = 0;
    const res = await post({ reason: "إلغاء TEST" });
    expect(res.status).toBe(200);
    expect(certUpdates.length).toBe(1);
    expect(auditCalls.length).toBe(1);
    expect(String(auditCalls[0].reason)).not.toContain("تجاوز حارس المستحقات");
  });

  test("الدفعة المقدمة المسجلة 300 تسدد السند: يمر بلا allowAdvance", async () => {
    scen = resetScen();
    scen.sc = { id: 5, subcontractorId: 12, contractId: 4, advanceAmount: 300 };
    certUpdates.length = 0;
    const res = await post({ reason: "إلغاء TEST" });
    expect(res.status).toBe(200);
    expect(certUpdates.length).toBe(1);
  });

  test("إلغاء مسودة عليه سندات سارية: يمر — الحارس للمعتمد حصرًا", async () => {
    scen = resetScen();
    scen.cert = { ...scen.cert, status: SUBCERT_DRAFT };
    scen.hasApprovalEntry = false; // المسودة بلا قيد اعتماد
    certUpdates.length = 0;
    reverseEntryCalls.length = 0;
    const res = await post({ reason: "إلغاء مسودة TEST" });
    expect(res.status).toBe(200);
    expect(certUpdates.length).toBe(1);
    expect(reverseEntryCalls.length).toBe(0);
  });

  test("مستخلص مدفوع: مرفوض برسالة إلغاء سند الصرف (سلوك قائم يبقى)", async () => {
    scen = resetScen();
    scen.cert = { ...scen.cert, status: SUBCERT_PAID };
    const res = await post({ reason: "TEST" });
    expect(res.status).toBe(400);
    const j = (await res.json()) as { error: string };
    expect(j.error).toContain("ألغِ سند الصرف");
  });

  test("سبب الإلغاء مطلوب — 400", async () => {
    scen = resetScen();
    const res = await post({});
    expect(res.status).toBe(400);
    const j = (await res.json()) as { error: string };
    expect(j.error).toContain("سبب الإلغاء مطلوب");
  });
});
