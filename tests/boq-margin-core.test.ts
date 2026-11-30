import { describe, expect, test } from "bun:test";

import { boqMarginOf, type BoqMarginSubItem } from "../src/lib/boq-margin-core";

const sub = (qty: number, amount: number): BoqMarginSubItem => ({ qty, amount });

describe("boq-margin-core — ق3 سعر الباطن/الهامش (§8)", () => {
  test("بند بعقد باطن واحد: 100 qty × 80 ⇒ باطن 80 · هامش 20%", () => {
    const r = boqMarginOf({ qty: 100, unitPrice: 100 }, [sub(100, 8000)]);
    expect(r.subQty).toBe(100);
    expect(r.subAmount).toBe(8000);
    expect(r.subUnitPrice).toBe(80);
    expect(r.marginPct).toBe(20);
    expect(r.notAssigned).toBe(false);
  });

  test("المتوسط المرجح بالكمية عند تعدد عقود الباطن (لا متوسط حسابي مجرد)", () => {
    // عقدان: 50×60=3000 و 150×76=11400 ⇒ المرجح (14400/200)=72 — الحسابي المجرد (68) خطأ
    const r = boqMarginOf({ qty: 200, unitPrice: 90 }, [sub(50, 3000), sub(150, 11400)]);
    expect(r.subQty).toBe(200);
    expect(r.subAmount).toBe(14400);
    expect(r.subUnitPrice).toBe(72);
    expect(r.marginPct).toBeCloseTo(20, 6);
  });

  test("الهامش السالب يظهر سالباً — بيع تحت الباطن يُرى لا يُقنَّع (فجوة باتجاهين)", () => {
    const r = boqMarginOf({ qty: 10, unitPrice: 50 }, [sub(10, 600)]);
    expect(r.subUnitPrice).toBe(60);
    expect(r.marginPct).toBe(-20);
  });

  test("كمية الباطن صفر ⇒ subUnitPrice null فالفجوة مرئية", () => {
    const r = boqMarginOf({ qty: 10, unitPrice: 50 }, [sub(0, 500)]);
    expect(r.subQty).toBe(0);
    expect(r.subUnitPrice).toBeNull();
    expect(r.marginPct).toBeNull();
    expect(r.notAssigned).toBe(false);
  });

  test("سعرنا صفر ⇒ هامش null (لا قسمة على صفر)", () => {
    const r = boqMarginOf({ qty: 10, unitPrice: 0 }, [sub(10, 100)]);
    expect(r.subUnitPrice).toBe(10);
    expect(r.marginPct).toBeNull();
  });

  test("لا بنود باطن ⇒ notAssigned شارة «غير مفوَّض للباطن» وكل المشتقات null", () => {
    const r = boqMarginOf({ qty: 10, unitPrice: 50 }, []);
    expect(r.notAssigned).toBe(true);
    expect(r.subQty).toBe(0);
    expect(r.subAmount).toBe(0);
    expect(r.subUnitPrice).toBeNull();
    expect(r.marginPct).toBeNull();
  });

  test("الأسطر السالبة تُحصَّن بأرضية صفر (دفاع نواة)", () => {
    const r = boqMarginOf({ qty: 10, unitPrice: 50 }, [sub(-5, -100), sub(10, 400)]);
    expect(r.subQty).toBe(10);
    expect(r.subAmount).toBe(400);
    expect(r.subUnitPrice).toBe(40);
    expect(r.marginPct).toBe(20);
  });

  test("تقريب r3: مبالغ كسرية تبقى ضمن ثلاث خانات", () => {
    const r = boqMarginOf({ qty: 3, unitPrice: 100 }, [sub(3, 166.6667)]);
    expect(r.subUnitPrice).toBe(55.556);
    expect(r.marginPct).toBeCloseTo(44.444, 2);
  });
});
