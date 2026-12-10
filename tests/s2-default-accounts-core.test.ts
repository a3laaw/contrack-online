/**
 * اختبارات نواة الحسابات الافتراضية — الجولة S2-2 (نقية بلا قاعدة بيانات).
 * يثبت حرفيًا ما طلبه المالك:
 *   1) «بلا إعداد = نفس الكود القديم» لكل دور من الثمانية — مرآة جرد S2-0 §1.
 *   2) تحقق الحفظ: موجود/نشط/ورقة/يقبل الترحيل/النوع يناسب الدور — برسالة لكل رفض.
 *   3) التحذير الصريح عند تغيير حساب عليه حركة — بلا أثر رجعي — ولا تحذير بلا تغيير/بلا حركة.
 */

import { describe, expect, test } from "bun:test";

import {
  accountFitsRole,
  DEFAULT_ACCOUNT_FALLBACK_TABLE,
  movementChangeWarning,
  pickDefaultAccountCode,
  type AccountFitFields,
} from "@/lib/default-accounts-core";

/** حساب سليم شكليًا — يُعدَّل في كل اختبار رفض */
const GOOD: AccountFitFields = { type: "asset", isActive: true, isLeaf: true, allowPosting: true };

// ==================== 1) بلا إعداد = نفس الكود القديم حرفيًا (لكل دور) ====================

describe("السقوط لكل دور — جدول S2-0 §1 حرفيًا", () => {
  test("الأدوار الثمانية بلا إعداد مخزن تعيد كود اليوم القديم", () => {
    expect(pickDefaultAccountCode("receivable", {})).toEqual({ code: "1121", source: "default" });
    expect(pickDefaultAccountCode("customerAdvances", {})).toEqual({ code: "2140", source: "default" });
    expect(pickDefaultAccountCode("cash", {})).toEqual({ code: "1111", source: "default" });
    expect(pickDefaultAccountCode("bank", {})).toEqual({ code: "1112", source: "default" });
    expect(pickDefaultAccountCode("chequesReceivable", {})).toEqual({ code: "1130", source: "default" });
    expect(pickDefaultAccountCode("chequesPayable", {})).toEqual({ code: "2130", source: "default" });
    expect(pickDefaultAccountCode("bankFees", {})).toEqual({ code: "5260", source: "default" });
    expect(pickDefaultAccountCode("retainedEarnings", {})).toEqual({ code: "3300", source: "default" });
  });

  test("الجدول الثابت للسقوط مطابق حرفيًا — والإعداد المخزن يفوز", () => {
    expect(DEFAULT_ACCOUNT_FALLBACK_TABLE).toEqual({
      receivable: "1121",
      customerAdvances: "2140",
      cash: "1111",
      bank: "1112",
      chequesReceivable: "1130",
      chequesPayable: "2130",
      bankFees: "5260",
      retainedEarnings: "3300",
    });
    expect(pickDefaultAccountCode("cash", { "accounts.cash": "1113" })).toEqual({ code: "1113", source: "stored" });
  });
});

// ==================== 2) تحقق الحفظ — الحساب مناسب للدور ====================

describe("accountFitsRole — موجود/نشط/ورقة/نشر/نوع الدور", () => {
  test("الحساب السليم بنوع الدور يُقبل للأدوار الثمانية", () => {
    expect(accountFitsRole("receivable", GOOD)).toEqual({ ok: true });
    expect(accountFitsRole("cash", GOOD)).toEqual({ ok: true });
    expect(accountFitsRole("bank", GOOD)).toEqual({ ok: true });
    expect(accountFitsRole("chequesReceivable", GOOD)).toEqual({ ok: true });
    expect(accountFitsRole("customerAdvances", { ...GOOD, type: "liability" })).toEqual({ ok: true });
    expect(accountFitsRole("chequesPayable", { ...GOOD, type: "liability" })).toEqual({ ok: true });
    expect(accountFitsRole("bankFees", { ...GOOD, type: "expense" })).toEqual({ ok: true });
    expect(accountFitsRole("retainedEarnings", { ...GOOD, type: "equity" })).toEqual({ ok: true });
  });

  test("غير موجود ⇒ رفض يسمي الدور", () => {
    const r = accountFitsRole("receivable", null);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("ذمم العملاء");
  });

  test("معطل ⇒ رفض صريح", () => {
    const r = accountFitsRole("bank", { ...GOOD, isActive: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("معطل");
  });

  test("عقدة إجمالية ⇒ رفض — الترحيل على الأوراق حصرًا", () => {
    const r = accountFitsRole("cash", { ...GOOD, isLeaf: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("عقدة");
  });

  test("لا يقبل الترحيل ⇒ رفض", () => {
    const r = accountFitsRole("bankFees", { ...GOOD, type: "expense", allowPosting: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("لا يقبل الترحيل");
  });

  test("النوع لا يناسب الدور ⇒ رفض يسمي المتوقع — ذمم على التزام ومصروف على أصل", () => {
    const r1 = accountFitsRole("receivable", { ...GOOD, type: "liability" });
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.error).toContain("asset");
    const r2 = accountFitsRole("bankFees", GOOD);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error).toContain("expense");
    const r3 = accountFitsRole("retainedEarnings", { ...GOOD, type: "revenue" });
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.error).toContain("equity");
  });
});

// ==================== 3) التحذير الصريح عند تغيير حساب عليه حركة ====================

describe("movementChangeWarning — بلا حفظ صامت ولا أثر رجعي", () => {
  test("نفس الكود ⇒ لا تحذير حتى لو حركة", () => {
    expect(movementChangeWarning("bank", "1112", "1112", 45)).toBeNull();
  });

  test("تغيير بلا حركة منشورة ⇒ لا تحذير", () => {
    expect(movementChangeWarning("bank", "1112", "1113", 0)).toBeNull();
  });

  test("تغيير حساب عليه حركة ⇒ تحذير يسمي الدور والكودين ويصرح بلا أثر رجعي", () => {
    const w = movementChangeWarning("bank", "1112", "1113", 45)!;
    expect(w).toContain("البنك");
    expect(w).toContain("1112");
    expect(w).toContain("1113");
    expect(w).toContain("45");
    expect(w).toContain("لا أثر له رجعيًا");
    expect(w).toContain("الترحيلات الجديدة بعد الحفظ");
  });

  test("التحذير يعمل لأي دور — رسوم بنكية ومحتجزة", () => {
    expect(movementChangeWarning("bankFees", "5260", "5261", 3)).not.toBeNull();
    expect(movementChangeWarning("retainedEarnings", "3300", "3310", 7)).not.toBeNull();
    // سطر الحركة المفرد بصيغة الصحيح
    expect(movementChangeWarning("cash", "1111", "1115", 1)).toContain("سطرًا");
  });
});
