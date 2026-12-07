/**
 * جولة 6 — P1-5: عكس استلام أمر الشراء — الحارس النقي للحواجز.
 * الدليل الحي: PO-0003 استُلم كاملًا (WI-0002: مخزون 1160 = 100، رصيد الصنف 21)
 * وكان الإلغاء مرفوضًا «لا يمكن إلغاء الأمر المستلم منه جزئيًا» بلا أي مسار عكسي.
 * العقد المحسوم: العكس موثق بسبب إلزامي، يُمنع إن صُرفت الكمية أو سُدد المورد،
 * ويعيد حالة الأمر اشتقاقيًا بعد إنقاص المستلم.
 */

import { describe, expect, test } from "bun:test";
import { receiptReversalGuard, poStatusAfterReceipt, poStatusAfterReversal } from "@/lib/purchase-core";

describe("P1-5 — حارس عكس الاستلام", () => {
  const okLines = [{ itemId: 1, itemName: "صنف TEST", balanceNow: 21, receiptQty: 10 }];

  test("إذن مرحّل + مورد غير مسدد + أرصدة تتحمل السحب: مقبول", () => {
    const g = receiptReversalGuard({ docStatus: "posted", supplierPaidAfterReceipt: false, lines: okLines });
    expect(g.ok).toBe(true);
  });

  test("إذن معكوس سلفًا: مرفوض — لا عكس ثانٍ", () => {
    const g = receiptReversalGuard({ docStatus: "cancelled", supplierPaidAfterReceipt: false, lines: okLines });
    expect(g.ok).toBe(false);
    if (!g.ok) expect(g.error).toContain("ثانٍ");
  });

  test("المورد سُدد بعد الاستلام: مرفوض برسالة تسمي المورد", () => {
    const g = receiptReversalGuard({ docStatus: "posted", supplierPaidAfterReceipt: true, supplierName: "مورد TEST", lines: okLines });
    expect(g.ok).toBe(false);
    if (!g.ok) expect(g.error).toContain("مورد TEST");
  });

  test("الكمية صُرفت من المخزون لاحقًا: مرفوض برسالة بالأرقام", () => {
    const g = receiptReversalGuard({
      docStatus: "posted",
      supplierPaidAfterReceipt: false,
      lines: [{ itemId: 1, itemName: "صنف مصروف", balanceNow: 3, receiptQty: 10 }],
    });
    expect(g.ok).toBe(false);
    if (!g.ok) {
      expect(g.error).toContain("صُرف");
      expect(g.error).toContain("3");
      expect(g.error).toContain("10");
    }
  });

  test("الرصيد يساوي الكمية بالضبط: مقبول (الصرف لم يبدأ)", () => {
    const g = receiptReversalGuard({
      docStatus: "posted",
      supplierPaidAfterReceipt: false,
      lines: [{ itemId: 1, balanceNow: 10, receiptQty: 10 }],
    });
    expect(g.ok).toBe(true);
  });
});

describe("P1-5 — إعادة حالة الأمر بعد العكس اشتقاقيًا", () => {
  test("عكس الاستلام الكامل يعيد الأمر إلى «مرسل للمورد» فيُسمح بإلغائه", () => {
    // أمر 5+5 بمستلم 5+5 ثم عكسه (receivedQty → 0) — المرآة العكسية تعيد «مرسل للمورد»
    const lines = [
      { itemId: 1, qty: 5, receivedQty: 0, unitPrice: 10 },
      { itemId: 2, qty: 5, receivedQty: 0, unitPrice: 10 },
    ];
    expect(poStatusAfterReversal(lines, "مستلم")).toBe("مرسل للمورد");
    // وبعد الاستلام الكامل
    const received = [
      { itemId: 1, qty: 5, receivedQty: 5, unitPrice: 10 },
      { itemId: 2, qty: 5, receivedQty: 5, unitPrice: 10 },
    ];
    expect(poStatusAfterReceipt(received)).toBe("مستلم");
  });

  test("عكس الاستلام الجزئي يعيد الأمر إلى «جزئي»", () => {
    const lines = [{ itemId: 1, qty: 10, receivedQty: 4, unitPrice: 5 }];
    expect(poStatusAfterReceipt(lines)).toBe("جزئي");
  });
});
