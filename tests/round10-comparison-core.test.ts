/**
 * جولة 10 R10-3 — اختبارات جدول المقارنة (النقي — بلا DB):
 * • صفوف الأصناف × أعمدة الموردين — الخلية سعر الوحدة × الكمية
 * • الخلية الفارغة «—» لا تُحسب أقل سعرًا ولا تدخل الإجمالي الكامل
 * • تمييز أقل سعر لكل صنف + إجمالي كل مورد + الفرق عن أقل إجمالي
 */
import { describe, expect, test } from "bun:test";

import { rfqComparison, r3 } from "@/lib/purchase-rfq-core";

describe("جولة 10 R10-3 — جدول المقارنة", () => {
  // سيناريو: صنفان × موردان + خلية فارغة
  const quotes = [
    { supplierId: 101, itemId: 11, qty: 10, unitPrice: 2.0, supplierName: "الأول" },
    { supplierId: 102, itemId: 11, qty: 10, unitPrice: 1.5, supplierName: "الثاني" },
    { supplierId: 101, itemId: 22, qty: 4, unitPrice: 3.0, supplierName: "الأول" },
    // المورد 102 لم يسعّر الصنف 22 — خلية فارغة
    { supplierId: 102, itemId: 22, qty: 4, unitPrice: null, supplierName: "الثاني" },
  ];

  test("الصفوف = الأصناف والأعمدة = الموردون — الخلية = سعر × كمية", () => {
    const c = rfqComparison(quotes, { 11: "حديد", 22: "أسمنت" });
    expect(c.rows).toHaveLength(2);
    expect(c.rows[0].itemName).toBe("حديد");
    expect(c.rows[0].qty).toBe(10);
    // خلية (102 × 11) = 1.5 × 10 = 15
    const cell = c.rows[0].cells.find((x) => x.supplierId === 102)!;
    expect(cell.amount).toBe(15);
    // خلية (101 × 22) = 3.0 × 4 = 12
    const cell22 = c.rows[1].cells.find((x) => x.supplierId === 101)!;
    expect(cell22.amount).toBe(12);
  });

  test("الخلية الفارغة تظهر null («—») ولا تُحسب أقل سعرًا", () => {
    const c = rfqComparison(quotes, { 22: "أسمنت" });
    const row22 = c.rows.find((r) => r.itemId === 22)!;
    const empty = row22.cells.find((x) => x.supplierId === 102)!;
    expect(empty.unitPrice).toBeNull();
    expect(empty.amount).toBeNull();
    expect(empty.isLowest).toBe(false);
    // أقل سعر للصنف من المسعّرين فقط
    expect(row22.lowestPrice).toBe(3.0);
    const lowest = row22.cells.find((x) => x.isLowest)!;
    expect(lowest.supplierId).toBe(101);
  });

  test("تمييز أقل سعر لكل صنف — والتعادل يميّز كل المتعادلين", () => {
    const c = rfqComparison(quotes);
    const row11 = c.rows.find((r) => r.itemId === 11)!;
    const winner = row11.cells.find((x) => x.supplierId === 102)!;
    const loser = row11.cells.find((x) => x.supplierId === 101)!;
    expect(winner.isLowest).toBe(true); // 1.5 < 2.0
    expect(loser.isLowest).toBe(false);

    const tie = rfqComparison([
      { supplierId: 1, itemId: 5, qty: 2, unitPrice: 5 },
      { supplierId: 2, itemId: 5, qty: 2, unitPrice: 5 },
    ]);
    const tieCells = tie.rows[0].cells.filter((x) => x.isLowest);
    expect(tieCells).toHaveLength(2); // التعادل يميّز الكل
  });

  test("إجمالي كل مورد لو رُسّيت عليه كل الأصناف — الخلية الفارغة تُسقطه إلى «—»", () => {
    const c = rfqComparison(quotes);
    // المورد 101 مسعّر بالكامل: 2.0×10 + 3.0×4 = 32
    const s101 = c.supplierTotals.find((s) => s.supplierId === 101)!;
    expect(s101.allItemsTotal).toBe(32);
    // المورد 102 له خلية فارغة ⇒ لا إجمالي كامل
    const s102 = c.supplierTotals.find((s) => s.supplierId === 102)!;
    expect(s102.allItemsTotal).toBeNull();
    expect(s102.diffFromLowest).toBeNull();
    // الأقل هو 101
    expect(c.lowestTotalSupplierId).toBe(101);
    // فرق الأقل عن نفسه = 0
    expect(s101.diffFromLowest).toBe(0);
  });

  test("الفرق عن أقل إجمالي — بتعدد الموردين الكاملين", () => {
    const c = rfqComparison([
      { supplierId: 1, itemId: 9, qty: 10, unitPrice: 2 }, // 20
      { supplierId: 2, itemId: 9, qty: 10, unitPrice: 2.5 }, // 25
      { supplierId: 3, itemId: 9, qty: 10, unitPrice: 2.2 }, // 22
    ]);
    expect(c.lowestTotalSupplierId).toBe(1);
    const totals = new Map(c.supplierTotals.map((s) => [s.supplierId, s]));
    expect(totals.get(2)!.diffFromLowest).toBe(5); // 25 − 20
    expect(totals.get(3)!.diffFromLowest).toBe(2); // 22 − 20
    expect(totals.get(1)!.diffFromLowest).toBe(0);
  });

  test("مؤشر اكتمال التسعير — بلا خلايا فارغة ⇒ fullyPriced", () => {
    const full = rfqComparison([
      { supplierId: 1, itemId: 9, qty: 10, unitPrice: 2 },
      { supplierId: 2, itemId: 9, qty: 10, unitPrice: 2.5 },
    ]);
    expect(full.fullyPriced).toBe(true);
    const partial = rfqComparison(quotes);
    expect(partial.fullyPriced).toBe(false);
  });

  test("التقريب الثلاثي مطبق على المبالغ", () => {
    const c = rfqComparison([{ supplierId: 1, itemId: 9, qty: 3, unitPrice: 1.3333 }]);
    expect(c.rows[0].cells[0].amount).toBe(r3(3 * 1.3333)); // 4.0 — لا كسور عائمة
    expect(c.rows[0].cells[0].amount).toBe(4);
  });
});
