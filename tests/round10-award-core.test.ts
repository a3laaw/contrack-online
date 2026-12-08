/**
 * جولة 10 R10-4 — اختبارات الترسية المجزأة (النقي — بلا DB):
 * • أقل سعر افتراضي لكل صنف — الخلية الفارغة لا تُنافس
 * • تحقق الفائزين: فائز واحد لكل صنف — التجاوز بسبب نصي إلزامي — لا ترسية بلا سعر
 * • التجميع لأوامر الشراء: أمر مسودة لكل مورد فائز بأسعار لقطة صحيحة
 * • الترسية مرتين لا تكرر: حارس rfqAwardGuard يرفض «مرسّى» و«ملغى»
 */
import { describe, expect, test } from "bun:test";

import {
  defaultAwardPicks,
  groupAwardBySupplier,
  rfqAwardGuard,
  validateAwardPicks,
} from "@/lib/purchase-rfq-core";

describe("جولة 10 R10-4 — الترسية المجزأة", () => {
  // سيناريو التسليم الحي: صنفان × موردان بأسعار مختلفة
  const quotes = [
    { supplierId: 101, itemId: 11, qty: 10, unitPrice: 2.0, supplierName: "الأول" },
    { supplierId: 102, itemId: 11, qty: 10, unitPrice: 1.5, supplierName: "الثاني" },
    { supplierId: 101, itemId: 22, qty: 4, unitPrice: 3.0, supplierName: "الأول" },
    { supplierId: 102, itemId: 22, qty: 4, unitPrice: 2.75, supplierName: "الثاني" },
  ];

  test("الافتراضي: أقل سعر لكل صنف — صنف لكل مورد (ترسية مجزأة)", () => {
    const picks = defaultAwardPicks(quotes);
    expect(picks).toHaveLength(2);
    const byItem = new Map(picks.map((p) => [p.itemId, p.supplierId]));
    expect(byItem.get(11)).toBe(102); // 1.5 أقل من 2.0
    expect(byItem.get(22)).toBe(102); // 2.75 أقل من 3.0
  });

  test("تغيير الفائز: صنف لكل مورد عند تجاوز الأقل بسبب", () => {
    const picks = defaultAwardPicks(quotes).map((p) =>
      p.itemId === 22 ? { ...p, supplierId: 101, reason: "توافر المخزون فورًا" } : p
    );
    const v = validateAwardPicks(quotes, picks);
    expect(v.ok).toBe(true);
    if (v.ok) {
      const item22 = v.validated.find((x) => x.itemId === 22)!;
      expect(item22.isLowest).toBe(false); // تجاوز موثق
      expect(item22.lineTotal).toBe(12); // 4 × 3.0
    }
  });

  test("التجاوز بلا سبب مرفوض — السبب الإلزامي (قرار المالك)", () => {
    const picks = defaultAwardPicks(quotes).map((p) =>
      p.itemId === 22 ? { ...p, supplierId: 101 } : p // بلا سبب
    );
    const v = validateAwardPicks(quotes, picks);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.error).toContain("سببًا");
  });

  test("الخلية الفارغة لا تُرسّى — والصنف بلا فائز مرفوض برسالة", () => {
    const withEmpty = [...quotes, { supplierId: 103, itemId: 33, qty: 1, unitPrice: null, supplierName: "الثالث" }];
    // فائزون لكل الأصناف المسعّرة (بأسباب مكتملة) + محاولة ترسية المورد غير المسعّر على الصنف 33
    const picks = [
      { itemId: 11, supplierId: 102 },
      { itemId: 22, supplierId: 101, reason: "توافر المخزون فورًا" }, // سبب مكتمل — الهدف اختبار الخلية الفارغة
      { itemId: 33, supplierId: 103 },
    ];
    const v1 = validateAwardPicks(withEmpty, picks);
    expect(v1.ok).toBe(false);
    if (!v1.ok) expect(v1.error).toContain("لم يسعّر");

    const v2 = validateAwardPicks(quotes, [picksOnly11()]);
    expect(v2.ok).toBe(false);
    if (!v2.ok) expect(v2.error).toContain("بلا فائز");
    function picksOnly11() {
      const p = defaultAwardPicks(quotes).find((x) => x.itemId === 11)!;
      return p;
    }
  });

  test("التجميع: أمر مسودة لكل مورد فائز — الأسعار لقطة من عرضه والمبالغ r3", () => {
    // فائزان مختلفان: صنف 11 للثاني وصنف 22 للأول — أمران
    const picks = [
      { itemId: 11, supplierId: 102 },
      { itemId: 22, supplierId: 101 },
    ];
    const groups = groupAwardBySupplier(quotes, picks);
    expect(groups).toHaveLength(2);
    const g102 = groups.find((g) => g.supplierId === 102)!;
    expect(g102.lines).toEqual([{ itemId: 11, qty: 10, unitPrice: 1.5, amount: 15 }]);
    expect(g102.total).toBe(15);
    const g101 = groups.find((g) => g.supplierId === 101)!;
    expect(g101.lines).toEqual([{ itemId: 22, qty: 4, unitPrice: 3.0, amount: 12 }]);
    expect(g101.total).toBe(12);
  });

  test("التجميع بمورد يفوز بأكثر من صنف — أسطر متعددة بأمر واحد", () => {
    const groups = groupAwardBySupplier(quotes, defaultAwardPicks(quotes)); // الاثنان للثاني
    expect(groups).toHaveLength(1);
    expect(groups[0].lines).toHaveLength(2);
    expect(groups[0].total).toBe(15 + 11); // 26 — 4×2.75=11
  });

  test("الترسية مرتين لا تكرر — حارس القفل يرفض «مرسّى» و«ملغى»", () => {
    const once = rfqAwardGuard("مُسعَّر");
    expect(once.ok).toBe(true);
    const twice = rfqAwardGuard("مرسّى");
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.error).toContain("لا ترسية ثانية");
    const cancelled = rfqAwardGuard("ملغى");
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(cancelled.error).toContain("ملغى");
  });
});
