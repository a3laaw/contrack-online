/**
 * جولة 6 — P0-2: قيد استحقاق اعتماد مستخلص الباطن — لحظة الحقيقة.
 * الدليل الحي (TEST #27): مستخلص SUBIPC-0001 (إجمالي 1000، محتجز 5% = 50،
 * خصم 50، صافي 900) سُلّم ثم اعتُمد بلا أي قيد، ثم الصرف PV-0009 (900) قُيّد
 * مدين 2121 ⇒ 2121 أصبح مدينًا (+1000) والمصروف/تكلفة الباطن لم تدخل الربحية أبدًا.
 * العقد المحسوم (قرار موثق بالجولة 6):
 *   مدين 5120 إجمالي المستخلص (تكلفة مباشرة تدخل الربحية)
 *   دائن 2121 بصافي المستحق + استرداد الدفعة المقدمة (السلف على المقاول مدينة على 2121 نفسها)
 *   دائن 2122 بالمحتجز
 *   دائن 4300 بالخصومات الأخرى (قرار موثق — الخصم مقابل دخل آخر والتكلفة بالإجمالي)
 * الصرف بعدها: مدين 2121 / دائن النقد — فلا يصير 2121 مدينًا من صرف مستخلص معتمد.
 */

import { describe, expect, test } from "bun:test";
import {
  buildSubCertApprovalLines,
  computeSubCertNet,
  SUB_CERT_APPROVAL_ACCOUNTS,
  type SubCertApprovalLine,
} from "@/lib/phase-a-core";

/** مرآة رصيد 2121: سلف المقاول مدينة عليها (دائن سالب) ثم الاستحقاق والصرف */
function sub1211Net(all: { acc: string; debit: number; credit: number }[]): number {
  let net = 0;
  for (const l of all) if (l.acc === "2121") net += l.debit - l.credit;
  return Math.round(net * 1000) / 1000;
}

describe("P0-2 — بناء أسطر قيد الاعتماد", () => {
  test("مثال الدليل الحي: 1000 / محتجز 50 / خصم 50 / صافي 900 — متوازن بالأكواد المحسومة", () => {
    const gross = 1000;
    const retention = 50;
    const other = 50;
    const advRec = 0;
    const net = computeSubCertNet(gross, retention, advRec, other);
    expect(net).toBe(900);

    const built = buildSubCertApprovalLines({ grossAmount: gross, retentionAmount: retention, advanceRecovery: advRec, otherDeductions: other, netAmount: net });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const A = SUB_CERT_APPROVAL_ACCOUNTS;
    const debit = built.lines.filter((l) => l.side === "debit");
    const credits = built.lines.filter((l) => l.side === "credit");
    expect(debit.length).toBe(1);
    expect(debit[0].accountCode).toBe(A.costCode); // 5120
    expect(debit[0].amount).toBe(1000);
    const byCode = new Map(credits.map((l) => [l.accountCode, l.amount]));
    expect(byCode.get(A.payableCode)).toBe(900); // 2121 = صافي المستحق
    expect(byCode.get(A.retentionCode)).toBe(50); // 2122
    expect(byCode.get(A.deductionsCode)).toBe(50); // 4300
    const creditsSum = [...byCode.values()].reduce((s, v) => s + v, 0);
    expect(creditsSum).toBe(1000); // متوازن
  });

  test("مع استرداد دفعة مقدمة مصروفة: دائن 2121 = صافي + الاسترداد ويصفّي السلفة", () => {
    // سلفة مصروفة 100 مدينة على 2121 ثم اعتماد مستخلص 1000/محتجز 50/استرداد 100 ⇒ صافي 850
    const gross = 1000, retention = 50, advRec = 100, other = 0;
    const net = computeSubCertNet(gross, retention, advRec, other);
    expect(net).toBe(850);
    const built = buildSubCertApprovalLines({ grossAmount: gross, retentionAmount: retention, advanceRecovery: advRec, otherDeductions: other, netAmount: net });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const payableCredit = built.lines.find((l) => l.accountCode === "2121" && l.side === "credit");
    expect(payableCredit?.amount).toBe(950); // 850 + 100

    // الدفتر: سلفة 100 مدين ثم قيد الاعتماد ثم صرف 850 ⇒ 2121 يرجع صفرًا (لا مدين من صرف معتمد)
    const ledger: { acc: string; debit: number; credit: number }[] = [
      { acc: "2121", debit: 100, credit: 0 }, // سلفة المقاول
    ];
    for (const l of built.lines as SubCertApprovalLine[]) {
      ledger.push({ acc: l.accountCode, debit: l.side === "debit" ? l.amount : 0, credit: l.side === "credit" ? l.amount : 0 });
    }
    ledger.push({ acc: "2121", debit: 850, credit: 0 }); // الصرف PV بعد الاعتماد
    expect(sub1211Net(ledger)).toBe(0);
  });

  test("سلفة مخططة لم تُصرف فعليًا: تظل دائنة على 2121 بعد الصرف (التزام صحيح بما لم يُصرف)", () => {
    const gross = 1000, retention = 50, advRec = 100, other = 0;
    const net = 850;
    const built = buildSubCertApprovalLines({ grossAmount: gross, retentionAmount: retention, advanceRecovery: advRec, otherDeductions: other, netAmount: net });
    if (!built.ok) throw new Error(built.error);
    const ledger: { acc: string; debit: number; credit: number }[] = [];
    for (const l of built.lines as SubCertApprovalLine[]) {
      ledger.push({ acc: l.accountCode, debit: l.side === "debit" ? l.amount : 0, credit: l.side === "credit" ? l.amount : 0 });
    }
    ledger.push({ acc: "2121", debit: 850, credit: 0 }); // صرف الصافي دون سلفة فعلية
    expect(sub1211Net(ledger)).toBe(-100); // التزام قائم بالاسترداد المخطط غير المصروف
  });

  test("مستخلص صفر الإجمالي: بلا قيد", () => {
    const built = buildSubCertApprovalLines({ grossAmount: 0, retentionAmount: 0, advanceRecovery: 0, otherDeductions: 0, netAmount: 0 });
    expect(built.ok).toBe(true);
    if (built.ok) expect(built.lines.length).toBe(0);
  });

  test("انحراف الصافي عن المعادلة يرفض بالتوازن (حارس القيد الباطل)", () => {
    const built = buildSubCertApprovalLines({ grossAmount: 1000, retentionAmount: 50, advanceRecovery: 0, otherDeductions: 50, netAmount: 500 });
    expect(built.ok).toBe(false);
    if (!built.ok) expect(built.error).toContain("غير متوازن");
  });
});
