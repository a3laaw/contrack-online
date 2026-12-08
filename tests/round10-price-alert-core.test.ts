/**
 * جولة 10 R10-5 — اختبارات تنبيه تاريخ الأسعار (النقي — بلا DB):
 * • المتوسط المرجّح بالكمية — الحساب الحرفي الموثق
 * • الحد: 15.0 بالظبط لا يحذّر — 15.01 يحذّر (أكثر من 15 حصرًا)
 * • لا بيانات سابقة للصنف ⇒ لا تحذير — وآخر سعر يظهر في نص التحذير
 */
import { describe, expect, test } from "bun:test";

import { priceAlertMessage, priceVsHistoryAlert } from "@/lib/purchase-rfq-core";

describe("جولة 10 R10-5 — تنبيه تاريخ الأسعار", () => {
  test("المتوسط المرجّح بالكمية — الحساب الحرفي", () => {
    // (2×100 + 3×50) / 150 = (200+150)/150 = 2.3333…
    const res = priceVsHistoryAlert({
      unitPrice: 3.0,
      history: [
        { unitPrice: 2, qty: 100 },
        { unitPrice: 3, qty: 50 },
      ],
    });
    if (res.alert) {
      expect(res.avgQtyWeighted).toBeCloseTo(350 / 150, 9);
    } else {
      throw new Error("expected alert");
    }
  });

  test("المرجّح بالكمية يختلف عن البسيط — الكمية الكبيرة تسحب المتوسط", () => {
    const res = priceVsHistoryAlert({
      unitPrice: 10,
      history: [
        { unitPrice: 1, qty: 1000 }, // كمية ضخمة بسعر منخفض
        { unitPrice: 5, qty: 1 },
      ],
    });
    if (res.alert) {
      // المتوسط المرجّح = (1000+5)/1001 ≈ 1.004 — قريب من 1 لا من 3 (البسيط)
      expect(res.avgQtyWeighted).toBeCloseTo(1005 / 1001, 9);
      expect(res.avgQtyWeighted).toBeLessThan(1.01);
    } else {
      throw new Error("expected alert");
    }
  });

  test("الحد 15.0 بالظبط لا يحذّر", () => {
    const res = priceVsHistoryAlert({
      unitPrice: 11.5, // فوق 10 بـ 15% بالظبط
      history: [{ unitPrice: 10, qty: 5 }],
    });
    expect(res.alert).toBe(false);
    if (!res.alert) expect(res.reason).toBe("not-above");
  });

  test("15.01 يحذّر — أكثر من الحد حصرًا", () => {
    const res = priceVsHistoryAlert({
      unitPrice: 11.501, // فوق 10 بـ 15.01%
      history: [{ unitPrice: 10, qty: 5 }],
    });
    expect(res.alert).toBe(true);
    if (res.alert) {
      expect(res.pctAbove).toBeCloseTo(15.01, 1);
      expect(res.avgQtyWeighted).toBe(10);
      expect(res.lastPrice).toBe(10);
    }
  });

  test("14.99 لا يحذّر — والسعر الأقل من المتوسط لا يحذّر أبدًا", () => {
    const below = priceVsHistoryAlert({ unitPrice: 11.499, history: [{ unitPrice: 10, qty: 5 }] });
    expect(below.alert).toBe(false);
    const lower = priceVsHistoryAlert({ unitPrice: 5, history: [{ unitPrice: 10, qty: 5 }] });
    expect(lower.alert).toBe(false);
  });

  test("لا بيانات سابقة للصنف ⇒ لا تحذير أبدًا", () => {
    const res = priceVsHistoryAlert({ unitPrice: 100, history: [] });
    expect(res.alert).toBe(false);
    if (!res.alert) {
      expect(res.reason).toBe("no-history");
      expect(res.avgQtyWeighted).toBeNull();
      expect(res.lastPrice).toBeNull();
    }
  });

  test("سعر غير صالح (صفر/سالب) ⇒ لا تحذير", () => {
    expect(priceVsHistoryAlert({ unitPrice: 0, history: [{ unitPrice: 10, qty: 5 }] }).alert).toBe(false);
    expect(priceVsHistoryAlert({ unitPrice: -5, history: [{ unitPrice: 10, qty: 5 }] }).alert).toBe(false);
  });

  test("الصفوف غير الصالحة تُستبعد من التاريخ (سعر صفر أو كمية صفر)", () => {
    const res = priceVsHistoryAlert({
      unitPrice: 20,
      history: [
        { unitPrice: 0, qty: 50 },   // يُستبعد
        { unitPrice: 8, qty: 0 },    // يُستبعد
        { unitPrice: 10, qty: 10 },  // الصالح الوحيد
      ],
    });
    if (res.alert) {
      expect(res.avgQtyWeighted).toBe(10);
      expect(res.lastPrice).toBe(10); // آخر صف صالح — الأحدث أولًا
    } else {
      throw new Error("expected alert");
    }
  });

  test("آخر سعر من أحدث صف — ونص التحذير يحمل النسبة والمتوسط وآخر سعر", () => {
    const res = priceVsHistoryAlert({
      unitPrice: 15, // فوق المتوسط المرجّح 10 بـ 50%
      history: [
        { unitPrice: 12, qty: 10 }, // الأحدث (آخر سعر 12)
        { unitPrice: 8, qty: 10 },
      ],
    });
    expect(res.alert).toBe(true);
    if (res.alert) {
      expect(res.avgQtyWeighted).toBe(10);
      expect(res.lastPrice).toBe(12);
      const msg = priceAlertMessage(res);
      expect(msg).toContain("50");
      expect(msg).toContain("10.000");
      expect(msg).toContain("12.000");
    }
  });

  test("الحد قابل للحقن للاختبار (thresholdPct)", () => {
    const strict = priceVsHistoryAlert({ unitPrice: 10.5, history: [{ unitPrice: 10, qty: 1 }], thresholdPct: 1 });
    expect(strict.alert).toBe(true);
    const loose = priceVsHistoryAlert({ unitPrice: 10.5, history: [{ unitPrice: 10, qty: 1 }], thresholdPct: 99 });
    expect(loose.alert).toBe(false);
  });
});
