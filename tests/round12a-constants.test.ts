/**
 * جولة 12A-2 — تثبيت القيم الحرفية لثوابت الإلغاء:
 *  • SUBCONTRACT_STATUS_CANCELLED = «ملغى» — قيمة الكتابة الفعلية لوحدة عقود الباطن
 *    (المصدر الحرفي: sub-contracts/[id]/route.ts وSubContractDialog).
 *  • SUBCERT_CANCELLED = «ملغي» — قيمة وحدة مستخلصات الباطن المخزّنة فعليًا
 *    (المصدر الحرفي: phase-a-core.ts ومسار sub-certificates/[id]/cancel).
 * أي تغيير لاحق لهذه الحرفيات يكسر هذا الملف وينبه الجميع قبل أي ترحيل.
 */
import { describe, expect, test } from "bun:test";
import {
  SUBCONTRACT_STATUS_CANCELLED,
  SUBCONTRACT_CANCELLED_DB_STATUSES,
  isCancelledStatus,
} from "../src/lib/subcontract-constants";
import { SUBCERT_CANCELLED, SUBCERT_STATUSES } from "../src/lib/phase-a-core";

describe("ثوابت الإلغاء — القيم الحرفية الحالية (12A-2-هـ)", () => {
  test("SUBCONTRACT_STATUS_CANCELLED ⇒ «ملغى» (قيمة الكتابة الفعلية لعقود الباطن)", () => {
    expect(SUBCONTRACT_STATUS_CANCELLED).toBe("ملغى");
  });

  test("SUBCONTRACT_CANCELLED_DB_STATUSES ⇒ [«ملغى»، «ملغي»] بنفس الترتيب الحرفي", () => {
    expect(SUBCONTRACT_CANCELLED_DB_STATUSES).toEqual(["ملغى", "ملغي"]);
  });

  test("SUBCERT_CANCELLED ⇒ «ملغي» (قيمة شهادات الباطن المخزّنة — تختلف عن الباطن عمدًا)", () => {
    expect(SUBCERT_CANCELLED).toBe("ملغي");
  });

  test("SUBCERT_STATUSES تحوي SUBCERT_CANCELLED", () => {
    expect(SUBCERT_STATUSES.includes(SUBCERT_CANCELLED)).toBe(true);
  });

  test("الصيغتان مختلفتان حرفيًا (ياء مقابل ألف مقصورة) — تثبيت الوعي بالازدواج", () => {
    expect("ملغى" === "ملغي").toBe(false);
  });
});

describe("isCancelledStatus — قراءة ومقارنة فقط بالصيغتين (12A-2-ج)", () => {
  test("«ملغى» ⇒ true", () => expect(isCancelledStatus("ملغى")).toBe(true));
  test("«ملغي» ⇒ true", () => expect(isCancelledStatus("ملغي")).toBe(true));
  test("«مسودة» ⇒ false", () => expect(isCancelledStatus("مسودة")).toBe(false));
  test("«نشط» ⇒ false", () => expect(isCancelledStatus("نشط")).toBe(false));
  test("«مقدم» ⇒ false (حالة شهادة لا إلغاء)", () => expect(isCancelledStatus("مقدم")).toBe(false));
  test("سلسلة فارغة ⇒ false", () => expect(isCancelledStatus("")).toBe(false));
});
