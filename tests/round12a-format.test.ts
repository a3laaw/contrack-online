/**
 * جولة 12A-1 — تثبيت سلوك دوال التنسيق في lib/format.ts على مصفوفة القيم المعتمدة:
 * 0 · null · undefined · سالب · 1234.5 · 0.0004 · نص رقمي.
 * الهدف: قبل استبدال التعريفات المحلية بالاستيراد من format.ts، يثبَّت السلوك الحالي
 * حرفيًا — أي انحراف لاحق في format.ts يكسر هذا الملف وينبه الجميع.
 * ملاحظة: مخرجات locale «ar-KW-u-nu-latn» تبدأ بالسالب بعلامة U+200E (LTR mark)
 * ضمنية من الـlocale نفسه — مثبّتة كما هي لأنها ما تُعرض اليوم على الشاشات.
 */
import { describe, expect, test } from "bun:test";
import {
  formatKWD,
  round3,
  fmtDate,
  fmtDateTime,
  fmtNum,
  fmtMoney,
  fmtQty,
  fmtDateYY,
  fmtLocalDateTime,
  moneyWithCurrency,
} from "../src/lib/format";

describe("formatKWD — 3 خانات وفاصل آلاف en-US (مصفوفة القيم)", () => {
  test("0 ⇒ «0.000»", () => expect(formatKWD(0)).toBe("0.000"));
  test("null ⇒ «0.000»", () => expect(formatKWD(null)).toBe("0.000"));
  test("undefined ⇒ «0.000»", () => expect(formatKWD(undefined)).toBe("0.000"));
  test("سالب -1234.5 ⇒ «-1,234.500»", () => expect(formatKWD(-1234.5)).toBe("-1,234.500"));
  test("1234.5 ⇒ «1,234.500»", () => expect(formatKWD(1234.5)).toBe("1,234.500"));
  test("0.0004 ⇒ «0.000» (تقريب لثلاث خانات)", () => expect(formatKWD(0.0004)).toBe("0.000"));
  test("نص رقمي «1234.5» ⇒ «1,234.500»", () => expect(formatKWD("1234.5")).toBe("1,234.500"));
});

describe("round3 — Math.round(n*1000)/1000", () => {
  test("0 ⇒ 0", () => expect(round3(0)).toBe(0));
  test("1234.5 ⇒ 1234.5", () => expect(round3(1234.5)).toBe(1234.5));
  test("0.0004 ⇒ 0", () => expect(round3(0.0004)).toBe(0));
  test("1.2345 ⇒ 1.235 (نصف موجب يقرّب لأعلى)", () => expect(round3(1.2345)).toBe(1.235));
  test("-1.2345 ⇒ -1.234 (نصف السالب يقرّب نحو +∞)", () => expect(round3(-1.2345)).toBe(-1.234));
  test("-0 ⇒ -0 (round3 يحفظ إشارة الصفر — كما هو اليوم)", () =>
    expect(Object.is(round3(-0), -0)).toBe(true));
});

describe("fmtDate — قصّ ISO لليوم", () => {
  test("null ⇒ «—»", () => expect(fmtDate(null)).toBe("—"));
  test("undefined ⇒ «—»", () => expect(fmtDate(undefined)).toBe("—"));
  test("سلسلة فارغة ⇒ «—»", () => expect(fmtDate("")).toBe("—"));
  test("«2026-02-28T10:30:00Z» ⇒ «2026-02-28»", () =>
    expect(fmtDate("2026-02-28T10:30:00Z")).toBe("2026-02-28"));
});

describe("fmtDateTime — قصّ ISO لليوم والساعة", () => {
  test("null ⇒ «—»", () => expect(fmtDateTime(null)).toBe("—"));
  test("سلسلة فارغة ⇒ «—»", () => expect(fmtDateTime("")).toBe("—"));
  test("«2026-02-28T10:30:00Z» ⇒ «2026-02-28 10:30»", () =>
    expect(fmtDateTime("2026-02-28T10:30:00Z")).toBe("2026-02-28 10:30"));
});

describe("fmtNum — ar-KW-u-nu-latn حتى 3 خانات (موحّد 12A-1)", () => {
  test("0 ⇒ «0»", () => expect(fmtNum(0)).toBe("0"));
  test("NaN ⇒ «0» (حارس Number.isFinite)", () => expect(fmtNum(NaN)).toBe("0"));
  test("سالب -1234.5 ⇒ «‎-1,234.5» (U+200E مضمّن من الـlocale)", () =>
    expect(fmtNum(-1234.5)).toBe("‎-1,234.5"));
  test("1234.5 ⇒ «1,234.5»", () => expect(fmtNum(1234.5)).toBe("1,234.5"));
  test("0.0004 ⇒ «0»", () => expect(fmtNum(0.0004)).toBe("0"));
  test("1234567.891 ⇒ «1,234,567.891»", () => expect(fmtNum(1234567.891)).toBe("1,234,567.891"));
});

describe("fmtMoney — fmtNum + «د.ك» (موحّد 12A-1)", () => {
  test("1234.5 ⇒ «1,234.5 د.ك»", () => expect(fmtMoney(1234.5)).toBe("1,234.5 د.ك"));
  test("0 ⇒ «0 د.ك»", () => expect(fmtMoney(0)).toBe("0 د.ك"));
  test("سالب -1234.5 ⇒ «‎-1,234.5 د.ك»", () => expect(fmtMoney(-1234.5)).toBe("‎-1,234.5 د.ك"));
});

describe("fmtQty — حتى 3 خانات وإزالة الأصفار الزائدة (موحّد 12A-1)", () => {
  test("0.5 ⇒ «0.5»", () => expect(fmtQty(0.5)).toBe("0.5"));
  test("0 ⇒ «0»", () => expect(fmtQty(0)).toBe("0"));
  test("-0 ⇒ «0» (Object.is يلتقط السالب الصفري)", () => expect(fmtQty(-0)).toBe("0"));
  test("1234.5 ⇒ «1234.5» (بلا فواصل آلاف — كميات)", () => expect(fmtQty(1234.5)).toBe("1234.5"));
  test("0.0004 ⇒ «0»", () => expect(fmtQty(0.0004)).toBe("0"));
  test("1.2345 ⇒ «1.235»", () => expect(fmtQty(1.2345)).toBe("1.235"));
});

describe("fmtDateYY — قصّ القرن (موحّد 12A-1)", () => {
  test("«2026-02-28» ⇒ «26-02-28»", () => expect(fmtDateYY("2026-02-28")).toBe("26-02-28"));
  test("سلسلة فارغة ⇒ «—»", () => expect(fmtDateYY("")).toBe("—"));
});

describe("fmtLocalDateTime — مكوّنات بيئة العرض (موحّد 12A-1)", () => {
  test("null ⇒ «—»", () => expect(fmtLocalDateTime(null)).toBe("—"));
  test("نص غير تاريخ ⇒ يُعاد كما هو", () =>
    expect(fmtLocalDateTime("not-a-date")).toBe("not-a-date"));
  test("تاريخ محلي 2026-01-02 03:04 ⇒ «2026-01-02 03:04» (بلا انزياح توقيت)", () =>
    expect(fmtLocalDateTime(new Date(2026, 0, 2, 3, 4).toISOString())).toBe("2026-01-02 03:04"));
});

describe("moneyWithCurrency — formatKWD + العملة (موحّد 12A-1)", () => {
  test("1234.5 و«د.ك» ⇒ «1,234.500 د.ك»", () =>
    expect(moneyWithCurrency(1234.5, "د.ك")).toBe("1,234.500 د.ك"));
  test("0 ⇒ «0.000 د.ك»", () => expect(moneyWithCurrency(0, "د.ك")).toBe("0.000 د.ك"));
  test("null ⇒ «0.000 د.ك»", () => expect(moneyWithCurrency(null, "د.ك")).toBe("0.000 د.ك"));
  test("سالب -1234.5 ⇒ «-1,234.500 د.ك»", () =>
    expect(moneyWithCurrency(-1234.5, "د.ك")).toBe("-1,234.500 د.ك"));
  test("نص رقمي «1234.5» ⇒ «1,234.500 د.ك»", () =>
    expect(moneyWithCurrency("1234.5", "د.ك")).toBe("1,234.500 د.ك"));
});
