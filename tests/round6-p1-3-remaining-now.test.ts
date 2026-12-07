/**
 * جولة 6 — P1-3: المتبقي المستحق الآن — remainingNow = total − paid − المحتجز
 * غير المفرج − advanceRecovered، ولا يقل عن صفر.
 * الدليل الحي: INV-0006 (4000، محتجز مفرج، مسترد 1000) كانت تظهر 4000 والذمة
 * الفعلية 3000؛ وINV-0004 (مسترد 100 بالكامل) ظهرت 432 بدل 332.
 */

import { describe, expect, test } from "bun:test";
import { computeRemainingNow } from "@/lib/phase-a-core";

const base = { status: "unpaid", total: 4000, paidAmount: 0, retentionAmount: 0, retentionReleased: false, advanceRecovered: 0 };

describe("P1-3 — remainingNow: الثلاث حالات المطالبة + الحواجز", () => {
  test("بلا استرداد ولا محتجز: المتبقي = total − paid", () => {
    expect(computeRemainingNow({ ...base, total: 1000, paidAmount: 200 })).toBe(800);
  });

  test("استرداد جزئي: يُطرح من القابل للتحصيل", () => {
    // INV-0004 المرآة: 432 بمسترد 100 ⇒ 332
    expect(computeRemainingNow({ ...base, total: 432, advanceRecovered: 100 })).toBe(332);
  });

  test("استرداد كامل مع محتجز مفرج: المحتجز لا يُطرح (انتقل للذمم) والاسترداد يُطرح", () => {
    // INV-0006 المرآة: 4000، محتجز 400 مفرج، مسترد 1000 ⇒ 3000 (الذمة الفعلية)
    expect(computeRemainingNow({ ...base, total: 4000, retentionAmount: 400, retentionReleased: true, advanceRecovered: 1000 })).toBe(3000);
  });

  test("محتجز غير مفرج: يُطرح من القابل للتحصيل", () => {
    expect(computeRemainingNow({ ...base, total: 4000, retentionAmount: 400, retentionReleased: false, advanceRecovered: 1000 })).toBe(2600);
  });

  test("المسددة جزئيًا: تُطرح المدفوعات", () => {
    expect(computeRemainingNow({ ...base, total: 1000, paidAmount: 400, advanceRecovered: 100 })).toBe(500);
  });

  test("لا تقل عن صفر أبدًا (مسددة فوق الصافي)", () => {
    expect(computeRemainingNow({ ...base, total: 100, paidAmount: 500, advanceRecovered: 0 })).toBe(0);
  });

  test("الملغاة: صفر دائمًا", () => {
    expect(computeRemainingNow({ ...base, status: "void", total: 4000, advanceRecovered: 1000 })).toBe(0);
  });
});
