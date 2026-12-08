/**
 * جولة 10 R10-2 — اختبارات طلبات عروض الأسعار (النقي — بلا DB):
 * • ملء RFQ من الطلب: خريطة (سطر × مورد) بالكميات اللقطة — بلا إدخال يدوي
 * • الحد الأدنى موردين اثنان + منع تكرار المورد (قرار المالك)
 * • مصفوفة انتقالات RFQ: مفتوح ← مُسعَّر ← مرسّى/ملغى — والنهائيات مغلقة
 */
import { describe, expect, test } from "bun:test";

import { buildRfqQuotesFromRequest } from "@/lib/purchase-rfq-core";
import {
  rfqAllowedTargets,
  rfqStatusBadgeClass,
  rfqTransitionAllowed,
  RFQ_MIN_SUPPLIERS,
  RFQ_NUMBER_KEY,
  RFQ_NUMBER_PREFIX,
  RFQ_STATUSES,
  RFQ_TRANSITIONS,
} from "@/lib/purchase-constants";

describe("جولة 10 R10-2 — ملء RFQ من الطلب", () => {
  const lines = [
    { itemId: 11, qty: 10 },
    { itemId: 22, qty: 4.5 },
  ];

  test("ملء آلي كامل: لكل سطر × كل مورد — بكمية لقطة من الطلب", () => {
    const built = buildRfqQuotesFromRequest(lines, [101, 102]);
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.quotes).toHaveLength(4); // سطران × موردان
      // ترتيب حصر المورد × السطر — سطر طلب أولًا ثم الموردون بترتيبهم
      expect(built.quotes[0]).toEqual({ supplierId: 101, itemId: 11, qty: 10 });
      expect(built.quotes[1]).toEqual({ supplierId: 102, itemId: 11, qty: 10 });
      expect(built.quotes[2]).toEqual({ supplierId: 101, itemId: 22, qty: 4.5 });
      expect(built.quotes[3]).toEqual({ supplierId: 102, itemId: 22, qty: 4.5 });
    }
  });

  test("لا إدخال يدوي: الأسطر مشتقة حصرًا من أسطر الطلب (لا أسطر زيادة)", () => {
    const built = buildRfqQuotesFromRequest(lines, [101, 102, 103]);
    if (built.ok) {
      const itemIds = [...new Set(built.quotes.map((q) => q.itemId))];
      expect(itemIds).toEqual([11, 22]); // أصناف الطلب فقط — بلا زوائد
      const supplierIds = [...new Set(built.quotes.map((q) => q.supplierId))];
      expect(supplierIds).toEqual([101, 102, 103]);
    } else {
      throw new Error("should be ok");
    }
  });

  test("الحد الأدنى: مورد واحد مرفوض — اثنان فأكثر (قرار المالك)", () => {
    const one = buildRfqQuotesFromRequest(lines, [101]);
    expect(one.ok).toBe(false);
    if (!one.ok) expect(one.error).toContain("اثنين");
    expect(RFQ_MIN_SUPPLIERS).toBe(2);
  });

  test("منع تكرار المورد", () => {
    const dup = buildRfqQuotesFromRequest(lines, [101, 102, 101]); // مكرر مع حد أدنى مستوفى
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error).toContain("لا يُكرر المورد");
    // تكرار بمورد واحد فقط يصطدم بالحد الأدنى أولًا — رسالة الحد الأدنى
    const dupOne = buildRfqQuotesFromRequest(lines, [101, 101]);
    expect(dupOne.ok).toBe(false);
    if (!dupOne.ok) expect(dupOne.error).toContain("اثنين");
  });

  test("الطلب بلا بنود أو بسطر بلا صنف/كمية — مرفوض برسالة عربية", () => {
    const empty = buildRfqQuotesFromRequest([], [101, 102]);
    expect(empty.ok).toBe(false);
    const noItem = buildRfqQuotesFromRequest([{ itemId: 0, qty: 5 }], [101, 102]);
    expect(noItem.ok).toBe(false);
    const badQty = buildRfqQuotesFromRequest([{ itemId: 11, qty: 0 }], [101, 102]);
    expect(badQty.ok).toBe(false);
  });
});

describe("جولة 10 R10-2 — مصفوفة انتقالات RFQ", () => {
  test("القائمة المغلقة أربع حالات", () => {
    expect(RFQ_STATUSES).toEqual(["مفتوح", "مُسعَّر", "مرسّى", "ملغى"]);
    expect(Object.keys(RFQ_TRANSITIONS).sort()).toEqual([...RFQ_STATUSES].sort());
  });

  test("مفتوح → مُسعَّر (أول تسعير) أو ملغى — لا قفز للترسية مباشرة", () => {
    expect(rfqAllowedTargets("مفتوح")).toEqual(["مُسعَّر", "ملغى"]);
    expect(rfqTransitionAllowed("مفتوح", "مرسّى")).toBe(false);
  });

  test("مُسعَّر → مرسّى (آلية الترسية R10-4 حصرًا) أو ملغى", () => {
    expect(rfqAllowedTargets("مُسعَّر")).toEqual(["مرسّى", "ملغى"]);
    expect(rfqTransitionAllowed("مُسعَّر", "مرسّى")).toBe(true);
  });

  test("الترسية مرتين مستحيلة: مرسّى نهائي بلا أهداف", () => {
    expect(rfqAllowedTargets("مرسّى")).toEqual([]);
    expect(rfqTransitionAllowed("مرسّى", "مفتوح")).toBe(false);
    expect(rfqTransitionAllowed("مرسّى", "مُسعَّر")).toBe(false);
  });

  test("ملغى نهائي + الثوابت والشارات", () => {
    expect(rfqAllowedTargets("ملغى")).toEqual([]);
    expect(RFQ_NUMBER_KEY).toBe("purchase_rfq:number");
    expect(RFQ_NUMBER_PREFIX).toBe("RFQ");
    expect(rfqStatusBadgeClass("مرسّى")).toContain("done");
    expect(rfqStatusBadgeClass("حالة وهمية")).toBeTruthy();
  });
});
