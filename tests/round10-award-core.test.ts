/**
 * جولة 10 R10-4 — اختبارات الترسية المجزأة (النقي — بلا DB):
 * • أقل سعر افتراضي لكل صنف — الخلية الفارغة لا تُنافس
 * • تحقق الفائزين: فائز واحد لكل صنف — التجاوز بسبب نصي إلزامي — لا ترسية بلا سعر
 * • التجميع لأوامر الشراء: أمر مسودة لكل مورد فائز بأسعار لقطة صحيحة
 * • الترسية مرتين لا تكرر: حارس rfqAwardGuard يرفض «مرسّى» و«ملغى»
 * جولة 11 R11-3 — القفل الذري: قرار awardLockResult من نتيجة updateMany داخل المعاملة
 *   (count=1 نجح الحجز · غير ذلك 409 ولا PO يُولَّد — المعاملة كلها تتراجع).
 */
import { describe, expect, test } from "bun:test";

import {
  defaultAwardPicks,
  groupAwardBySupplier,
  rfqAwardGuard,
  validateAwardPicks,
  awardLockResult,
  AWARD_CONFLICT_MESSAGE,
} from "@/lib/purchase-rfq-core";
import { RFQ_AWARDABLE_STATUSES } from "@/lib/purchase-constants";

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

// ==================== جولة 11 R11-3 — القفل الذري لسباق الترسية ====================
describe("جولة 11 R11-3 — القفل الذري (حماية النقر المزدوج على مستوى القاعدة)", () => {
  test("count=1 = نجح الحجز — أول طلب واصل يرسّي", () => {
    const r = awardLockResult(1);
    expect(r.ok).toBe(true);
  });

  test("count=0 = الخاسر في السباق أو الحالة النهائية ⇒ 409 برسالة التعارض ولا PO يُولَّد", () => {
    // يحاكي تحديث المسار: updateMany يعيد count=0 (الحالة انتقلت لـ«مرسّى» بخطوة الطلب المتزامن
    // أو كانت «مرسّى/ملغى» أصلًا) ⇒ المسار يرمي AwardConflictError خارج المعاملة
    // ⇒ jsonError(الرسالة, 409) والمتغير المحلي poRows لم يُنشأ ولا أمر شراء واحد.
    const r = awardLockResult(0);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.status).toBe(409);
      expect(r.error).toBe("الترسية تمت بالفعل أو الطلب غير قابل للترسية.");
      expect(r.error).toBe(AWARD_CONFLICT_MESSAGE);
    }
    // أي count غير 1 (سوء استخدام نظري) يُرفض بالمسار نفسه — لا حالة نجاح جزئية
    expect(awardLockResult(2).ok).toBe(false);
  });

  test("شرط القفل الذري يطابق حارس الترسية — نفس قائمة الحالات المقبولة", () => {
    // RFQ_AWARDABLE_STATUSES مشتقة من خريطة الانتقالات نفسها التي يقرأها rfqAwardGuard —
    // الانتقال المباشر إلى «مرسّى» من «مُسعَّر» حصرًا (مفتوح ← مُسعَّر أولًا) —
    // القفل الذري (updateMany) والحارس قبل المعاملة لا ينفصلان لو اتسعت الانتقالات مستقبلًا
    expect(RFQ_AWARDABLE_STATUSES).toEqual(["مُسعَّر"]);
    for (const s of RFQ_AWARDABLE_STATUSES) expect(rfqAwardGuard(s).ok).toBe(true);
    for (const s of ["مفتوح", "مرسّى", "ملغى"]) expect(rfqAwardGuard(s).ok).toBe(false);
  });
});

// ==================== جولة 11 R11-4 — السيناريو المكتوب (بدون تنفيذ ولا بيانات) ====================
/**
 * السيناريو الموثق — ترسية مجزأة على صنفين (قراءة حصرًا — لا يُنفَّذ على أي قاعدة):
 * 1) طلب شراء PR بصنفين: A (كمية 10) وB (كمية 4).
 * 2) RFQ من الطلب المعتمد لموردين اثنين: X وY (سطور RFQ آلية من أسطر الطلب — لا إدخال يدوي).
 * 3) التسعير: سعر X أقل في A (X:1.0 مقابل Y:2.0) وسعر Y أقل في B (Y:2.5 مقابل X:3.0).
 * 4) «اعتماد الترسية» باختيار فائز لكل صنف: A→X وB→Y (كلاهما الأقل — بلا سبب تجاوز).
 * 5) المتوقع: أمرا مسودة اثنان (واحد لكل مورد) — أمر X بأسطر [A بسعر اللقطة 1.0] وإجماله 10.0،
 *    وأمر Y بأسطر [B بسعر اللقطة 2.5] وإجماله 10.0، وكلاهما يحمل requestId=PR المعني وrfqId=RFQ المعني.
 * 6) محاولة ترسية ثانية (زر مرة أخرى أو طلب متزامن): الحارس قبل المعاملة يرفض «مرسّى»،
 *    وفي سباق متزامن حقيقي القفل الذري داخل المعاملة يعيد count=0 ⇒ 409 ولا أمر يُولَّد (R11-3).
 * التنفيذ الحي موثق في مراجعة TEST #27 (الجولة 10) — هذا الملف يختبر الدوال النقية فقط دون إنشاء بيانات.
 */
describe("جولة 11 R11-4 — الترسية المجزأة على صنفين (النقي — مطابقة السيناريو المكتوب)", () => {
  // المورد X يفوز بالصنف A والمورد Y يفوز بالصنف B — التوزيع المتقاطع للسيناريو
  const quotesXY = [
    { supplierId: 201, itemId: 11, qty: 10, unitPrice: 1.0, supplierName: "X" }, // X أقل في A
    { supplierId: 202, itemId: 11, qty: 10, unitPrice: 2.0, supplierName: "Y" },
    { supplierId: 201, itemId: 22, qty: 4, unitPrice: 3.0, supplierName: "X" },
    { supplierId: 202, itemId: 22, qty: 4, unitPrice: 2.5, supplierName: "Y" }, // Y أقل في B
  ];
  const picksXY = [
    { itemId: 11, supplierId: 201 }, // A → X (الأقل بلا سبب)
    { itemId: 22, supplierId: 202 }, // B → Y (الأقل بلا سبب)
  ];

  test("فائز لكل صنف — فحص الترسية يجتاز بلا أسباب تجاوز", () => {
    const v = validateAwardPicks(quotesXY, picksXY);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.validated).toHaveLength(2);
    // الافتراضي نفسه يختار التوزيع المتقاطع من الأسعار
    const byItem = new Map(defaultAwardPicks(quotesXY).map((p) => [p.itemId, p.supplierId]));
    expect(byItem.get(11)).toBe(201);
    expect(byItem.get(22)).toBe(202);
  });

  test("أمران مسودة: كل مورد بصنفه وسعره اللقطة — ولا أمر لطرف خاسر", () => {
    const groups = groupAwardBySupplier(quotesXY, picksXY);
    expect(groups).toHaveLength(2);
    const gx = groups.find((g) => g.supplierId === 201)!;
    expect(gx.lines).toEqual([{ itemId: 11, qty: 10, unitPrice: 1.0, amount: 10 }]);
    expect(gx.total).toBe(10);
    const gy = groups.find((g) => g.supplierId === 202)!;
    expect(gy.lines).toEqual([{ itemId: 22, qty: 4, unitPrice: 2.5, amount: 10 }]);
    expect(gy.total).toBe(10);
    // الأوامر المولدة تحمل الربط العكسي requestId/rfqId في المسار (عقد R11-2 — round11-po-link-shape)
    // — هنا النقي: كل مجموعة تولّد أمرًا واحدًا بالضبط.
  });

  test("محاولة الترسية الثانية = 409 — حارس ما قبل المعاملة والقفل الذري يتفقان", () => {
    // الخطوة 6 من السيناريو: بعد نجاح الأولى الحالة «مرسّى» ⇒ الحارس يرفض،
    // وحتى لو تسابق الطلبان فالقفل الذري يعيد 0 ⇒ 409 (دالة R11-3 أعلاه).
    expect(rfqAwardGuard("مرسّى").ok).toBe(false);
    expect(awardLockResult(0).ok).toBe(false);
    if (!awardLockResult(0).ok) expect(awardLockResult(0).status).toBe(409);
  });
});
