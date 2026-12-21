/**
 * جولة 6 — P0-1: إلغاء فاتورة سبق الإفراج عن محتجزاتها يعكس قيد الإفراج أيضًا.
 * الدليل الحي (TEST #27 — CON-0003): فاتورة INV-0006 (4000، محتجز 10% = 400)
 * أُفرج عن محتجزها (قيد: مدين ذمم العقد 400 / دائن 1122 400) ثم أُلغيت فجاء
 * العكسي يعكس قيد الإصدار كاملًا بما فيه 400 على 1122 مرة ثانية ⇒ 1122 = −352
 * وذمة العقد +400 عالقة بلا مستند.
 * العقد المحسوم: إلغاء فاتورة مفرج عن محتجزها يعكس قيدَي الإصدار والإفراج معًا
 * ⇒ إصدار + إفراج + إلغاء = صفر أثر على 1122 والذمم (تعود لما قبل الإصدار بالضبط).
 */

import { describe, expect, test, mock } from "bun:test";
import { fiscalDbMockExports } from "./fixtures/fiscal-db-mock-exports";

// (إصلاح بنية اختبار — جولة 7) الملف يستورد invoice-server (طبقة خادم بـ"server-only")
// فكان يفشل في كل تشغيل bun test بخطأ Client Component — يُعزل الحارس وتُستورد
// الوحدة ديناميكيًا؛ الدالة المختبرة invoiceVoidReversalPlan نقية بلا I/O.
mock.module("server-only", () => ({}));
mock.module("@/lib/db", () => ({
  ...fiscalDbMockExports,
  db: {},
  sysDb: {},
  forCompany: () => ({}),
  currentCompanyId: async () => null,
}));
const { invoiceVoidReversalPlan } = await import("@/lib/invoice-server");

/** مرآة نقية لبناء أسطر قيد الإصدار بالمحتجزات (3 أسطر) وقيد الإفراج (سطران) وعكساتهما */
function issueLines(ar: number, retention: number, revenue: number) {
  return [
    { acc: "1121", debit: ar, credit: 0 },
    { acc: "1122", debit: retention, credit: 0 },
    { acc: "4100", debit: 0, credit: revenue },
  ];
}
function releaseLines(ar: number, retention: number) {
  return [
    { acc: "1121", debit: ar, credit: 0 },
    { acc: "1122", debit: 0, credit: retention },
  ];
}
function reversed(lines: { acc: string; debit: number; credit: number }[]) {
  return lines.map((l) => ({ acc: l.acc, debit: l.credit, credit: l.debit }));
}
/** الرصيد الصافي لكل حساب بعد كل الأسطر (مدين موجب / دائن سالب) */
function netByAcc(all: { acc: string; debit: number; credit: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of all) m.set(l.acc, Math.round((((m.get(l.acc) ?? 0) + l.debit - l.credit) * 1000)) / 1000);
  return m;
}

describe("P0-1 — خطة عكسات إلغاء الفاتورة", () => {
  test("فاتورة مفرج عن محتجزها: يعكس قيد الإفراج وقيد الإصدار معًا", () => {
    const plan = invoiceVoidReversalPlan({
      status: "unpaid",
      paidAmount: 0,
      entryId: 10,
      retentionReleased: true,
      retentionReleaseEntryId: 41,
      releaseEntryAlreadyReversed: false,
    });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.reverseIssue).toBe(true);
      expect(plan.reverseRelease).toBe(true);
    }
  });

  test("فاتورة بلا إفراج: يعكس قيد الإصدار حصرًا", () => {
    const plan = invoiceVoidReversalPlan({
      status: "unpaid",
      paidAmount: 0,
      entryId: 10,
      retentionReleased: false,
      retentionReleaseEntryId: null,
      releaseEntryAlreadyReversed: false,
    });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.reverseIssue).toBe(true);
      expect(plan.reverseRelease).toBe(false);
    }
  });

  test("فاتورة بلا قيد (مرحّلة): بلا عكسات", () => {
    const plan = invoiceVoidReversalPlan({
      status: "unpaid",
      paidAmount: 0,
      entryId: null,
      retentionReleased: false,
      retentionReleaseEntryId: null,
      releaseEntryAlreadyReversed: false,
    });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.reverseIssue).toBe(false);
      expect(plan.reverseRelease).toBe(false);
    }
  });

  test("إفراج سبق عكسه: لا عكس ثانٍ (حارس الازدواج)", () => {
    const plan = invoiceVoidReversalPlan({
      status: "unpaid",
      paidAmount: 0,
      entryId: 10,
      retentionReleased: true,
      retentionReleaseEntryId: 41,
      releaseEntryAlreadyReversed: true,
    });
    expect(plan.ok).toBe(true);
    if (plan.ok) expect(plan.reverseRelease).toBe(false);
  });

  test("المسددة والملغاة مرفوضة برسالتها", () => {
    const paid = invoiceVoidReversalPlan({ status: "partial", paidAmount: 50, entryId: 1, retentionReleased: false, retentionReleaseEntryId: null, releaseEntryAlreadyReversed: false });
    expect(paid.ok).toBe(false);
    if (!paid.ok) expect(paid.error).toContain("مسددة");
    const voided = invoiceVoidReversalPlan({ status: "void", paidAmount: 0, entryId: 1, retentionReleased: false, retentionReleaseEntryId: null, releaseEntryAlreadyReversed: false });
    expect(voided.ok).toBe(false);
    if (!voided.ok) expect(voided.error).toContain("ملغاة");
  });
});

describe("P0-1 — رياضيات الأرصدة: إصدار + إفراج + إلغاء = صفر أثر (دليل الحي −352)", () => {
  test("أرصدة 1122 وذمم العقد تعود لما قبل الإصدار بالضبط", () => {
    const total = 4000;
    const retention = 400; // 10%
    const arNet = total - retention; // 3600

    const all: { acc: string; debit: number; credit: number }[] = [];
    // 1) قيد الإصدار
    all.push(...issueLines(arNet, retention, total));
    // 2) قيد الإفراج (مدين ذمم 400 / دائن 1122 400)
    all.push(...releaseLines(retention, retention));
    // 3) الإلغاء بعد الإصلاح: عكس الإفراج ثم عكس الإصدار
    all.push(...reversed(releaseLines(retention, retention)));
    all.push(...reversed(issueLines(arNet, retention, total)));

    const net = netByAcc(all);
    // قبل الإصلاح كان: 1122 = −400 (عكس الإصدار وحده) وذمم العقد = +400 معلقة
    // بعد الإصلاح: كل الحسابات تعود للصفر — لما قبل الإصدار بالضبط
    expect(net.get("1122")).toBe(0);
    expect(net.get("1121")).toBe(0);
    expect(net.get("4100")).toBe(0);
  });

  test("السلوك القديم (عكس الإصدار دون الإفراج) يترك −400 على 1122 وذمة معلقة — توثيق العطل", () => {
    const retention = 400;
    const all: { acc: string; debit: number; credit: number }[] = [];
    all.push(...issueLines(3600, retention, 4000));
    all.push(...releaseLines(retention, retention));
    all.push(...reversed(issueLines(3600, retention, 4000))); // الإلغاء القديم فقط
    const net = netByAcc(all);
    expect(net.get("1122")).toBe(-400); // الدليل الحي: 1122 سالب
    expect(net.get("1121")).toBe(400); // ذمة معلقة بلا مستند
  });
});
