/**
 * جولة 12C-2 — تثبيت توحيد دوال التقريب r3 المتطابقة حرفيًا:
 *  • round3 في lib/format.ts وr3 في lib/contrack-core.ts جسمان حرفيًا متطابقان
 *    (Math.round(n * 1000) / 1000) — المصدران المعتمدان للتوحيد في 12C-2.
 *  • إعادة التصدير في sales-constants/maintenance-constants/warehouses-constants
 *    تحيل إلى r3 في contrack-core — نفس الدالة ونفس النتائج (12C-2).
 *  • المختلف عمدًا يبقى كما هو: r3 في hr-constants (بـNumber.EPSILON) — تثبيت نتائجه
 *    الحالية على القيمة الحدية 1.0005 وما حولها حتى يكسر أي تغيير مستقبلي التست.
 *  • سلوك -0 الموثق كما هو: round3(-0.0004) = -0 (Math.round(-0.4) يرجع -0) — لا تطبيع.
 */
import { describe, expect, test } from "bun:test";
import { round3 } from "../src/lib/format";
import { r3 } from "../src/lib/contrack-core";
import { r3 as salesR3 } from "../src/lib/sales-constants";
import { r3 as maintenanceR3 } from "../src/lib/maintenance-constants";
import { r3 as warehousesR3 } from "../src/lib/warehouses-constants";
import { r3 as hrR3 } from "../src/lib/hr-constants";

describe("round3/r3 — القيم المرجعية الحرفية (12C-2)", () => {
  test("round3(0) ⇒ 0 (صفر موجب — Object.is)", () => {
    expect(round3(0)).toBe(0);
    expect(Object.is(round3(0), 0)).toBe(true);
  });

  test("round3(-1.2345) ⇒ -1.234 (سالب — Math.round يتجه نحو +∞ عند النصف)", () => {
    expect(round3(-1.2345)).toBe(-1.234);
  });

  test("round3(1.0005) ⇒ 1.001 (قيمة حدية — التقريب لأعلى كالسلوك الحالي)", () => {
    expect(round3(1.0005)).toBe(1.001);
  });

  test("round3(2.0004999) ⇒ 2 (تحت النصف الحدي — بلا تضخيم)", () => {
    expect(round3(2.0004999)).toBe(2);
  });

  test("round3(1234.5678) ⇒ 1234.568", () => {
    expect(round3(1234.5678)).toBe(1234.568);
  });

  test("round3(-0.0004) ⇒ -0 موثق كما هو (Math.round(-0.4) يرجع -0 — لا تطبيع لصفر)", () => {
    expect(Object.is(round3(-0.0004), -0)).toBe(true);
    // التوثيق المقابل: الصفر الموجب يبقى موجبًا
    expect(Object.is(round3(-0.0004), 0)).toBe(false);
  });

  test("r3 في contrack-core مطابقة لround3 على كل القيم المرجعية", () => {
    const fixtures = [0, -1.2345, 1.0005, 2.0004999, 1234.5678, -0.0004];
    for (const v of fixtures) {
      expect(Object.is(r3(v), round3(v))).toBe(true);
    }
  });
});

describe("إعادة تصدير الثوابت الثلاثة — نفس دالة contrack-core (12C-2)", () => {
  test("sales-constants/maintenance-constants/warehouses-constants تحيل لنفس الدالة", () => {
    expect(salesR3).toBe(r3);
    expect(maintenanceR3).toBe(r3);
    expect(warehousesR3).toBe(r3);
  });

  test("نفس النتائج على القيم المرجعية (تحوطًا لو تغيّر مسار الوحدة)", () => {
    const fixtures = [0, -1.2345, 1.0005, 2.0004999, 1234.5678, -0.0004];
    for (const fn of [salesR3, maintenanceR3, warehousesR3]) {
      for (const v of fixtures) {
        expect(Object.is(fn(v), round3(v))).toBe(true);
      }
    }
  });
});

describe("المختلف عمدًا — r3 في hr-constants بـEPSILON يبقى بنتائجه الحالية", () => {
  test("hrR3(1.0005) ⇒ 1.001 (القيمة الحدية كما هي الآن)", () => {
    expect(hrR3(1.0005)).toBe(1.001);
  });

  test("hrR3 يوافق round3 على بقية القيم المرجعية الحالية دون توحيد", () => {
    expect(hrR3(0)).toBe(0);
    expect(hrR3(-1.2345)).toBe(-1.234);
    expect(hrR3(2.0004999)).toBe(2);
    expect(hrR3(1234.5678)).toBe(1234.568);
    expect(Object.is(hrR3(-0.0004), -0)).toBe(true);
  });

  test("hrR3 ليست نفس دالة contrack-core (تبقى مختلفة عمدًا — لا توحيد)", () => {
    expect(hrR3).not.toBe(r3);
  });
});
