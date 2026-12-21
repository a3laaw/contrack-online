/**
 * جولة 8 — F-2b: زر «إلغاء مع اعتبار السندات دفعةً مقدمة للمقاول» في واجهة إلغاء المستخلص.
 * الفجوة الحية: خيار allowAdvance موجود في الـAPI فقط بلا زر — المستخدم الذي يقصد فعلًا
 * اعتبار السندات دفعةً مقدمة لا يستطيع إكمال الإلغاء من الواجهة.
 * المنفذ هنا:
 *  • الواجهة (SubCertificatesCard): عند رفض الحارس (400 يذكر «دفعةً مقدمة») تظهر رسالة
 *    الحارس وأرقام السندات + خيار «إلغاء مع اعتبار السندات دفعةً مقدمة للمقاول» للأدمن
 *    حصرًا بحقل سبب إلزامي — يرسل allowAdvance:true وينجح بتوثيق التدقيق.
 *  • البوابة الخادمية الجديدة: التجاوز للأدمن/المطور حصرًا — غير المدير يرفض 403
 *    حتى مع allowAdvance:true (الحارس نفسه لا يتغير — جولة 7 كما هو).
 */

import { describe, expect, test, mock } from "bun:test";
import { fiscalDbMockExports } from "./fixtures/fiscal-db-mock-exports";
import { SUBCERT_APPROVED } from "@/lib/phase-a-core";

mock.module("server-only", () => ({}));

type CertRow = {
  id: number; certNumber: string; status: string; subContractId: number | null; netAmount: number; cancelReason?: string | null;
};

const auditCalls: Record<string, unknown>[] = [];
const reverseEntryCalls: unknown[][] = [];
const certUpdates: Record<string, unknown>[] = [];
let transactionStarted = 0;

/** دور المستخدم الحالي — يتغير بين الاختبارات (admin | secretary) */
let currentRole = "admin";

let scen: {
  cert: CertRow;
  sc: { id: number; subcontractorId: number; contractId: number; advanceAmount: number } | null;
  payments: { id: number; voucherNumber: string; amount: number }[];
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
  subContract: { findUnique: async () => scen.sc },
  voucher: { findMany: async () => scen.payments },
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
    $transaction: async (cb: (tx: unknown) => unknown) => {
      transactionStarted += 1;
      return cb(fakeTx);
    },
    userPermission: { findUnique: async () => null },
    subCertificate: { findUnique: async () => scen.cert },
  },
  sysDb: {},
  forCompany: () => ({}),
  currentCompanyId: async () => null,
}));

const realApi = await import("@/lib/api-utils");
mock.module("@/lib/api-utils", () => ({
  ...realApi,
  authGuard: async () => ({ user: { id: 1, modules: ["core", "contracting"], username: "tester", role: currentRole, companyId: 27 } }),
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

function resetAll() {
  scen = resetScen();
  certUpdates.length = 0;
  auditCalls.length = 0;
  reverseEntryCalls.length = 0;
  transactionStarted = 0;
}

describe("F-2b — بوابة التجاوز الواعي للأدمن حصرًا (المسار نفسه)", () => {
  test("أدمن + رفض الحارس بلا allowAdvance: 400 يذكر PV-0011 و«دفعةً مقدمة» — الرسالة نفسها التي تُظهر الزر في الواجهة", async () => {
    resetAll();
    currentRole = "admin";
    const res = await post({ reason: "إلغاء TEST" });
    expect(res.status).toBe(400);
    const j = (await res.json()) as { error: string };
    // الواجهة تفتح خيار التجاوز حصرًا عندما تحمل الرسالة «دفعةً مقدمة»
    expect(j.error).toContain("دفعةً مقدمة");
    expect(j.error).toContain("PV-0011");
    expect(certUpdates.length).toBe(0);
    expect(transactionStarted).toBe(1); // الحارس داخل المعاملة كالجولة 7
  });

  test("أدمن + allowAdvance:true + سبب: يمر 200 ويعيد allowAdvance ويوثق بالتدقيق (سلوك الجولة 7 لا يتغير)", async () => {
    resetAll();
    currentRole = "admin";
    const res = await post({ reason: "السندات دفعات مقدمة TEST", allowAdvance: true });
    expect(res.status).toBe(200);
    const j = (await res.json()) as { status: string; allowAdvance?: boolean };
    expect(j.status).toBe("ملغي");
    expect(j.allowAdvance).toBe(true);
    expect(certUpdates[0].status).toBe("ملغي");
    expect(String(auditCalls[0].reason)).toContain("تجاوز حارس المستحقات");
    expect(String(auditCalls[0].reason)).toContain("PV-0011");
  });

  test("مطور + allowAdvance:true: يمر (المطور مدير — هوية الجولة 7 للمسار)", async () => {
    resetAll();
    currentRole = "developer";
    const res = await post({ reason: "تجاوز المطور TEST", allowAdvance: true });
    expect(res.status).toBe(200);
    const j = (await res.json()) as { allowAdvance?: boolean };
    expect(j.allowAdvance).toBe(true);
  });

  test("سكرتير (غير مدير) + allowAdvance:true: 403 «للأدمن حصرًا» ولا معاملة تُفتح", async () => {
    resetAll();
    currentRole = "secretary";
    const res = await post({ reason: "محاولة من سكرتير", allowAdvance: true });
    expect(res.status).toBe(403);
    const j = (await res.json()) as { error: string };
    expect(j.error).toContain("للأدمن حصرًا");
    expect(certUpdates.length).toBe(0);
    expect(reverseEntryCalls.length).toBe(0);
    expect(auditCalls.length).toBe(0);
    expect(transactionStarted).toBe(0);
  });

  test("سكرتير بلا allowAdvance على مستخلص بلا سندات: يمر عاديًا — الإلغاء العادي ليس للأدمن حصرًا", async () => {
    resetAll();
    currentRole = "secretary";
    scen.payments = [];
    scen.hasApprovalEntry = false;
    const res = await post({ reason: "إلغاء عادي TEST" });
    expect(res.status).toBe(200);
    expect(certUpdates[0].status).toBe("ملغي");
    expect(String(auditCalls[0].reason)).not.toContain("تجاوز حارس المستحقات");
  });

  test("سبب الإلغاء مطلوب قبل أي شيء (الزر يمنع الإرسال بلا سبب — والخادم يؤكد)", async () => {
    resetAll();
    currentRole = "admin";
    const res = await post({ allowAdvance: true });
    expect(res.status).toBe(400);
    const j = (await res.json()) as { error: string };
    expect(j.error).toContain("سبب الإلغاء مطلوب");
    expect(transactionStarted).toBe(0);
  });
});
