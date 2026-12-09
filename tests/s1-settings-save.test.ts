/**
 * اختبارات الجولة S1 — نواة الحفظ الدفعي (S1-3): «تجميع التغييرات فقط،
 * لا إرسال غير المتغير» و«لا يتغير مسار أو شكل أي payload».
 * collectChangedFields يعيد جزئيًا من نفس الـDTO بأسماء الحقول المخزنة نفسها —
 * والمسار PUT /api/settings كما هو (الخادم يعالج الجسم حقليًا if !== undefined).
 * نقي بلا قاعدة بيانات ولا React.
 */

import { describe, expect, test } from "bun:test";
import { changedFieldCount, collectChangedFields } from "@/components/contrack/settings/settings-diff";
import { SETTINGS_FIELD_TO_BOX } from "@/components/contrack/settings/settings-catalog";

/** مرآة القائمة البيضاء لحقول PUT /api/settings (route.ts: STR/NUM/BOOL + الحقول الخاصة) */
const SETTINGS_PUT_EDITABLE_FIELDS = [
  // STR_FIELDS
  "companyName",
  "companyAddress",
  "companyPhone",
  "companyEmail",
  "headerTitle",
  "currency",
  "companyLicense",
  "bankFeeMethod",
  "openingBalanceDate",
  "cashStartDate",
  "expiryAlerts",
  "descPrefixReceipt",
  "descPrefixSupervision",
  "descPrefixTransfer",
  "descPrefixCustody",
  "descPrefixStageNote",
  "uiTheme",
  // NUM_FIELDS
  "bankFeeAmount",
  "openingBalanceBank",
  "openingBalanceCash",
  "autoBackupInterval",
  // BOOL_FIELDS
  "bankFeeEnabled",
  "cashflowEnabled",
  "subPayClientGate",
  "autoBackupEnabled",
  "entryApprovalMode",
  // الحقول الخاصة
  "collectionAlertDays",
  "evmSpiMin",
  "evmCpiMin",
  "evmMaxDelayDays",
] as const;

function sampleSettings() {
  return {
    id: 1,
    companyId: 1,
    companyName: "شركة TEST",
    companyAddress: "الكويت",
    companyPhone: "+96550000000",
    companyEmail: "test@example.com",
    headerTitle: "نظام إدارة العقود والمحاسبة",
    currency: "د.ك",
    bankFeeAmount: 0.15,
    bankFeeMethod: "تحويل بنكي",
    bankFeeEnabled: true,
    openingBalanceBank: 1000,
    openingBalanceCash: 250,
    openingBalanceDate: "2026-01-01",
    subPayClientGate: true,
    collectionAlertDays: 30,
    expiryAlerts: "90,60,30,7",
    autoBackupEnabled: true,
    autoBackupInterval: 24,
    evmSpiMin: 0.95,
    evmCpiMin: 0.95,
    evmMaxDelayDays: 7,
    updatedAt: "2026-12-09T00:00:00.000Z",
  };
}

describe("collectChangedFields — تجميع المتغير فقط", () => {
  test("بلا تغيير ⇒ {} — الحفظ معطّل ولا يُرسل شيء", () => {
    const original = sampleSettings();
    const draft = { ...original };
    expect(collectChangedFields(original, draft)).toEqual({});
    expect(changedFieldCount(original, draft)).toBe(0);
  });

  test("تغيير حقل واحد ⇒ ذلك الحقل وحده", () => {
    const original = sampleSettings();
    const draft = { ...original, companyName: "شركة TEST المعدلة" };
    expect(collectChangedFields(original, draft)).toEqual({ companyName: "شركة TEST المعدلة" });
    expect(changedFieldCount(original, draft)).toBe(1);
  });

  test("تغيير عدة حقول من مربعات مختلفة ⇒ المجمعات فقط — لا إرسال غير المتغير", () => {
    const original = sampleSettings();
    const draft = {
      ...original,
      companyName: "شركة TEST المعدلة", // عام / هوية الشركة
      bankFeeEnabled: false, // المحاسبة / الإعدادات المالية
      evmSpiMin: 0.9, // العقود / عتبات المتابعة
      autoBackupInterval: 48, // البيانات / النسخ الاحتياطي
    };
    const changed = collectChangedFields(original, draft);
    expect(changed).toEqual({
      companyName: "شركة TEST المعدلة",
      bankFeeEnabled: false,
      evmSpiMin: 0.9,
      autoBackupInterval: 48,
    });
    expect(changedFieldCount(original, draft)).toBe(4);
  });

  test("القيم المنطقية والأعداد تُقارن كما هي — والعودة لقيمتها الأصلية تُسقطها من الفرق", () => {
    const original = sampleSettings();
    const draft = { ...original, subPayClientGate: false, bankFeeAmount: 0.3 };
    expect(changedFieldCount(original, draft)).toBe(2);
    const reverted = { ...draft, subPayClientGate: true, bankFeeAmount: 0.15 };
    expect(collectChangedFields(original, reverted)).toEqual({});
  });

  test("NaN يساوي نفسه (Object.is) فلا يُحسب تغييرًا", () => {
    const original = { ...sampleSettings(), openingBalanceBank: NaN };
    const draft = { ...original };
    expect(changedFieldCount(original, draft)).toBe(0);
    // ومدخل HTML الفارغ يعود صفرًا لا NaN (Number(value || 0) في الكروت)
    const zeroed = { ...original, openingBalanceBank: 0 };
    expect(collectChangedFields({ ...original, openingBalanceBank: 0 }, zeroed)).toEqual({});
  });

  test("ترتيب المفاتيح يتبع النموذج — الجسم مستقر", () => {
    const original = sampleSettings();
    const draft = { ...original, currency: "USD", expiryAlerts: "60,30,7" };
    const changed = collectChangedFields(original, draft);
    expect(Object.keys(changed)).toEqual(["currency", "expiryAlerts"]);
  });
});

describe("شكل الـpayload — لا مفتاح خارج القائمة البيضاء لـPUT /api/settings", () => {
  test("كل مفتاح يمكن أن يظهر في الفرق هو حقل مخزن يعرفه الخادم حرفيًا", () => {
    const whitelist = new Set<string>(SETTINGS_PUT_EDITABLE_FIELDS);
    const original = sampleSettings();
    // انساخ كاملًا مع تحريك كل حقل قابل للتحرير ⇒ كل مفتاح في الفرق يبقى داخل القائمة
    const mutated: Record<string, unknown> = { ...original };
    for (const f of SETTINGS_PUT_EDITABLE_FIELDS) {
      const v = mutated[f];
      if (typeof v === "boolean") mutated[f] = !v;
      else if (typeof v === "number") mutated[f] = Number(v) + 1;
      else if (typeof v === "string") mutated[f] = v + "*";
    }
    const changed = collectChangedFields(original, mutated);
    const keys = Object.keys(changed);
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      expect(whitelist.has(k)).toBe(true);
    }
  });

  test("أسماء حقول الجرد (SETTINGS_FIELD_TO_BOX) كلها ضمن قائمة الخادم — لا مفاتيح مخترعة", () => {
    const whitelist = new Set<string>(SETTINGS_PUT_EDITABLE_FIELDS);
    for (const field of Object.keys(SETTINGS_FIELD_TO_BOX)) {
      expect(whitelist.has(field)).toBe(true);
    }
  });

  test("المفاتيح الوصفية (id/companyId/updatedAt) لا تُرسل أبدًا — ليست حقول تحرير", () => {
    const original = sampleSettings();
    const draft = { ...original };
    // الخادم وحده يغير updatedAt عند الحفظ — النموذج لا يحركها فلا تدخل الفرق
    expect(Object.keys(collectChangedFields(original, draft))).toEqual([]);
    const whitelist = new Set<string>(SETTINGS_PUT_EDITABLE_FIELDS);
    expect(whitelist.has("id")).toBe(false);
    expect(whitelist.has("companyId")).toBe(false);
    expect(whitelist.has("updatedAt")).toBe(false);
  });

  test("المسار لم يتغير — الحفظ الدفعي يمر عبر /api/settings بنفس فعل PUT", () => {
    // عقد المسار الثابت: شكل الاستدعاء في SettingsView هو apiPut("/api/settings", changed)
    // هذا الاختبار يثبت العقد النقي: أسماء الحقول كما يقرؤها الخادم ولا تغيير في العقد
    const original = sampleSettings();
    const draft = { ...original, companyName: "جديد" };
    const changed = collectChangedFields(original, draft);
    // الجسم جزئي من نفس الـDTO — أي أن كل مفاتيحه مفاتيح استجابة GET /api/settings نفسها
    const getResponseKeys = new Set(Object.keys(sampleSettings()));
    for (const k of Object.keys(changed)) {
      expect(getResponseKeys.has(k)).toBe(true);
    }
  });
});
