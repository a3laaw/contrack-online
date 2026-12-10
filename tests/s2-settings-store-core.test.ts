/**
 * اختبارات نواة مخزن الإعدادات الموحدة — الجولة S2-1 (نقية بلا قاعدة بيانات).
 * يثبت حرفيًا ما طلبه المالك:
 *   1) كل مفتاح معلن بمخطط تحقق (نوع · قيمة افتراضية · مجال · دور مسموح) — والمفاتيح فريدة.
 *   2) القيمة الافتراضية لكل دور حساب = الكود الثابت في الكود اليوم حرفيًا (جرد S2-0 §1) —
 *      «بلا إعداد = نفس الكود القديم» لكل دور من الثمانية.
 *   3) التحقق: المفتاح غير المعلن يُرفض، النوع المخالف يُرفض بلا تحويل صامت، والصالح يُقبل.
 *   4) القراءة: المخزن يفوز وإلا الافتراضي — والمفتاح غير المعلن لا يعود أبدًا.
 *   5) سجل التدقيق: قبل/بعد/مَن/متى — قبل null عند أول ضبط.
 *   6) مفاتيح التشغيل: features.cheques الافتراضي تشغيل، وtaxes.enabled الافتراضي إيقاف،
 *      ومفاتيح «قريبًا» معلنة معطلة لا تُقرأ من وحدات.
 */

import { describe, expect, test } from "bun:test";

import {
  ACCOUNT_DEFAULT_ROLES,
  ACCOUNT_FALLBACK_CODES,
  ACCOUNT_ROLE_EXPECTED_TYPE,
  ACCOUNT_ROLE_LABELS,
  accountSettingKey,
  buildAuditRecord,
  COMPANY_SETTING_DEFS,
  COMPANY_SETTING_DEFS_BY_KEY,
  resolveAccountCodeFromStore,
  resolveAllStoreValues,
  resolveStoreValue,
  validateStoreValue,
} from "@/lib/settings-store-core";

// ==================== 1) المخطط — مفاتيح فريدة مكتملة ====================

describe("مخطط المفاتيح — تعريف كامل وتفرد", () => {
  test("كل مفتاح معلن فريد ومكتمل السمات (نوع وقيمة افتراضية ومجال ودور واسم ووصف)", () => {
    const keys = COMPANY_SETTING_DEFS.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const d of COMPANY_SETTING_DEFS) {
      expect(["string", "boolean", "number"]).toContain(d.type);
      expect(d.defaultValue).toBeDefined();
      expect(typeof d.defaultValue).toBe(d.type);
      expect(d.domain.trim().length).toBeGreaterThan(0);
      expect(["all", "manager", "developer"]).toContain(d.allowedRole);
      expect(d.label.trim().length).toBeGreaterThan(0);
      expect(d.description.trim().length).toBeGreaterThan(0);
    }
  });

  test("أدوار الحسابات الثمانية معلنة كلها بمفتاح accounts.* وقيمها الافتراضية مطابقة للسقوط", () => {
    for (const role of ACCOUNT_DEFAULT_ROLES) {
      const key = accountSettingKey(role);
      const def = COMPANY_SETTING_DEFS_BY_KEY.get(key);
      expect(def).toBeDefined();
      expect(def!.type).toBe("string");
      expect(def!.defaultValue).toBe(ACCOUNT_FALLBACK_CODES[role]);
      expect(def!.domain).toBe("accounting");
      expect(def!.pattern).toBeDefined();
    }
  });

  test("النوع المحاسبي المناسب لكل دور — أساس تحقق الحفظ في S2-2", () => {
    expect(ACCOUNT_ROLE_EXPECTED_TYPE).toEqual({
      receivable: "asset",
      customerAdvances: "liability",
      cash: "asset",
      bank: "asset",
      chequesReceivable: "asset",
      chequesPayable: "liability",
      bankFees: "expense",
      retainedEarnings: "equity",
    });
    // وأسماء الأدوار العربية موجودة لكل دور (رسائل الواجهة والتدقيق)
    for (const role of ACCOUNT_DEFAULT_ROLES) {
      expect(ACCOUNT_ROLE_LABELS[role].trim().length).toBeGreaterThan(0);
    }
  });
});

// ==================== 2) بلا إعداد = نفس الكود القديم حرفيًا (لكل دور) ====================

describe("السقوط الافتراضي — نفس الكود الثابت القديم لكل دور (S2-0 §1)", () => {
  test("الأدوار الثمانية بدون أي إعداد مخزن تعيد كود اليوم القديم", () => {
    expect(resolveAccountCodeFromStore("receivable", {})).toEqual({ code: "1121", source: "default" });
    expect(resolveAccountCodeFromStore("customerAdvances", {})).toEqual({ code: "2140", source: "default" });
    expect(resolveAccountCodeFromStore("cash", {})).toEqual({ code: "1111", source: "default" });
    expect(resolveAccountCodeFromStore("bank", {})).toEqual({ code: "1112", source: "default" });
    expect(resolveAccountCodeFromStore("chequesReceivable", {})).toEqual({ code: "1130", source: "default" });
    expect(resolveAccountCodeFromStore("chequesPayable", {})).toEqual({ code: "2130", source: "default" });
    expect(resolveAccountCodeFromStore("bankFees", {})).toEqual({ code: "5260", source: "default" });
    expect(resolveAccountCodeFromStore("retainedEarnings", {})).toEqual({ code: "3300", source: "default" });
  });

  test("الإعداد المخزَّن يفوز — وقيمة قاعدة فارغة تسقط للافتراضي لا تعطي كودًا فارغًا", () => {
    expect(resolveAccountCodeFromStore("receivable", { "accounts.receivable": "1199" })).toEqual({
      code: "1199",
      source: "stored",
    });
    expect(resolveAccountCodeFromStore("bank", { "accounts.bank": "" }).source).toBe("default");
    expect(resolveAccountCodeFromStore("bank", { "accounts.bank": null }).code).toBe("1112");
    expect(resolveAccountCodeFromStore("bank", { "accounts.bank": 123 }).code).toBe("1112");
  });

  test("قيم البدء الافتراضية للمفاتيح الوظيفية: features.cheques تشغيل وtaxes.enabled إيقاف", () => {
    expect(COMPANY_SETTING_DEFS_BY_KEY.get("features.cheques")!.defaultValue).toBe(true);
    expect(COMPANY_SETTING_DEFS_BY_KEY.get("taxes.enabled")!.defaultValue).toBe(false);
    // مفاتيح «قريبًا» معلنة معطلة — لا تُقرأ من أي وحدة في هذه الجولة
    for (const k of ["features.ledgers", "features.currencies", "features.analytics"]) {
      expect(COMPANY_SETTING_DEFS_BY_KEY.get(k)!.defaultValue).toBe(false);
    }
  });
});

// ==================== 3) التحقق — بلا تحويل صامت ====================

describe("validateStoreValue — مخطط التحقق المعلن", () => {
  test("المفتاح غير المعلن يُرفض برسالة تسميه", () => {
    const r = validateStoreValue("hack.x", true);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("hack.x");
  });

  test("المفاتيح المنطقية: النص «true» يُرفض بلا تحويل — والـboolean الصريح يُقبل", () => {
    const str = validateStoreValue("features.cheques", "true");
    expect(str.ok).toBe(false);
    expect(validateStoreValue("features.cheques", true)).toEqual({ ok: true, value: true });
    expect(validateStoreValue("taxes.enabled", false)).toEqual({ ok: true, value: false });
    expect(validateStoreValue("features.cheques", 1).ok).toBe(false);
  });

  test("مفاتيح الحسابات: كود رقمي صالح يُقبل والفارغ والنقطة العائمة والطويل يُرفضون", () => {
    expect(validateStoreValue("accounts.receivable", "1199")).toEqual({ ok: true, value: "1199" });
    // القيم تُطبَّع على النوع: فراغات الطرفين تُقصّ
    expect(validateStoreValue("accounts.bank", " 1113 ")).toEqual({ ok: true, value: "1113" });
    expect(validateStoreValue("accounts.cash", "").ok).toBe(false);
    expect(validateStoreValue("accounts.cash", "   ").ok).toBe(false);
    expect(validateStoreValue("accounts.bank", "بنك رئيسي").ok).toBe(false); // النمط الرقمي
    expect(validateStoreValue("accounts.bank", 1112).ok).toBe(false); // ليس نصًا — بلا تحويل
    expect(validateStoreValue("accounts.bank", "11122233344455667778").ok).toBe(false); // أطول من النمط
    expect(validateStoreValue("accounts.retainedEarnings", "3300")).toEqual({ ok: true, value: "3300" });
  });
});

// ==================== 4) القراءة — المخزن يفوز وإلا الافتراضي ====================

describe("resolveStoreValue — الحسم من صفوف مخزنة", () => {
  test("القيمة المخزنة بنوعها المعلن تفوز، والنوع المخالف في المخزن يُسقط للافتراضي", () => {
    expect(resolveStoreValue("features.cheques", { "features.cheques": false })).toEqual({
      key: "features.cheques",
      value: false,
      source: "stored",
      def: COMPANY_SETTING_DEFS_BY_KEY.get("features.cheques"),
    });
    // المخزن قيمة مخالفة للنوع (تلوث يدوي) — لا انفجار: سقوط آمن للافتراضي
    const bad = resolveStoreValue("features.cheques", { "features.cheques": "نعم" });
    expect(bad!.source).toBe("default");
    expect(bad!.value).toBe(true);
  });

  test("الافتراضي عندما لا يوجد مخزن — والمفتاح غير المعلن لا يعود أبدًا (null)", () => {
    const r = resolveStoreValue("accounts.bankFees", {});
    expect(r!.value).toBe("5260");
    expect(r!.source).toBe("default");
    expect(resolveStoreValue("keys.not.declared", { "keys.not.declared": 1 })).toBeNull();
  });

  test("resolveAllStoreValues يعيد كل المفاتيح المعلنة بترتيبها بلا فراغات", () => {
    const all = resolveAllStoreValues({ "accounts.bank": "1113", "taxes.enabled": true });
    expect(all.length).toBe(COMPANY_SETTING_DEFS.length);
    const bank = all.find((s) => s.key === "accounts.bank")!;
    expect(bank.value).toBe("1113");
    expect(bank.source).toBe("stored");
    const taxes = all.find((s) => s.key === "taxes.enabled")!;
    expect(taxes.value).toBe(true);
    expect(taxes.source).toBe("stored");
    const fees = all.find((s) => s.key === "accounts.bankFees")!;
    expect(fees.value).toBe("5260");
    expect(fees.source).toBe("default");
  });
});

// ==================== 5) سجل التدقيق — قبل/بعد/مَن/متى ====================

describe("سجل التدقيق — buildAuditRecord", () => {
  test("أول ضبط: قبل null — والتعديل: قبل القيمة السابقة بعد القيمة الجديدة", () => {
    const at = new Date("2026-12-10T09:30:00Z");
    const first = buildAuditRecord(27, "accounts.bank", null, "1113", "علاء", at);
    expect(first).toEqual({
      companyId: 27,
      key: "accounts.bank",
      before: null,
      after: "1113",
      by: "علاء",
      at: "2026-12-10T09:30:00.000Z",
    });
    const second = buildAuditRecord(27, "accounts.bank", "1113", "1114", "علاء", at);
    expect(second.before).toBe("1113");
    expect(second.after).toBe("1114");
    const bool = buildAuditRecord(27, "taxes.enabled", false, true, "مدير", at);
    expect(bool.before).toBe(false);
    expect(bool.after).toBe(true);
  });
});
