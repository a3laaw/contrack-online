/**
 * اختبارات الجولة R2 — الشريط الموحد للحفظ (المهمة 1) على نواة save-hub النقية
 * (نقي بلا React rendering ولا قاعدة بيانات — أسلوب r1-odoo-shell وs1-settings-save).
 *
 * قبل R2 كان داخل الإعدادات ثلاثة نماذج حفظ: شريط /api/settings الدفعي (S1) وزرا
 * «حفظ القواعد» و«حفظ الإعدادات» الخاصان بلوحتي قواعد الترحيل وجدول الزيارات.
 * R2 يوحّد الطبقة: كل لوحة ترفع مسودتها للشريط نفسه، و«حفظ» يوزّع على نقطة نهاية
 * كل لوحة كما هي حرفيًا، و«تجاهل» يصفّر المسودات، والحفظ معطّل بلا تغييرات —
 * بلا أي تغيير في أي مسار أو حمولة: حمولة القواعد تبقى { rules: كل القواعد }،
 * وحمولة الزيارات تبقى { slotMinutes, startHour, endHour }، وحمولة الإعدادات
 * تبقى الجزئي من collectChangedFields (settings-diff).
 */

import { describe, expect, test } from "bun:test";

import {
  buildUnifiedSaveState,
  editFields,
  resolveFieldEdits,
  resolvePostingEdits,
  isVisitsConfigValid,
  SAVE_ENDPOINTS,
  SAVE_FAIL_TITLES,
  SAVE_PANEL_IDS,
  postingDraftFromData,
  postingRulesChangedCount,
  postingRulesPayload,
  visitsConfigChangedCount,
  visitsDraftFromData,
  type PostingRuleServerRow,
  type SavePanelContribution,
  type VisitsConfigDraft,
} from "@/components/contrack/settings/save-hub";
import { collectChangedFields } from "@/components/contrack/settings/settings-diff";

// ==================== عينات مطابقة لأشكال الخادم ====================

/** عينة قواعد كما يعيدها GET /api/posting-rules (الحقول المشاركة في المسودة) */
const RULES: PostingRuleServerRow[] = [
  { ruleKey: "receipt", debitCode: "", creditCode: "", enabled: true },
  { ruleKey: "payment_expense", debitCode: "", creditCode: "", enabled: true },
  { ruleKey: "salary_deduction", debitCode: "5210", creditCode: "114001", enabled: true },
  { ruleKey: "transfer", debitCode: "", creditCode: "", enabled: true },
];

/** عينة إعدادات الجدول كما تعيدها GET /api/visits/config */
const CFG: VisitsConfigDraft = { slotMinutes: 30, startHour: 8, endHour: 18 };

/** عينة إعدادات عامة — مرآة s1-settings-save المصغرة */
const SETTINGS_ORIGINAL = {
  companyName: "شركة TEST",
  bankFeeAmount: 0.15,
  evmSpiMin: 0.95,
};

// ==================== عقود ثابتة — نقاط النهاية وعناوين الفشل ====================

describe("R2 المهمة 1 — عقود نقاط النهاية والعناوين حرفية كما قبل التوحيد", () => {
  test("مسارات اللوحات القائمة كما هي، وأرقام التسجيل لها مسار مستقل", () => {
    expect(SAVE_ENDPOINTS[SAVE_PANEL_IDS.settings]).toBe("/api/settings");
    expect(SAVE_ENDPOINTS[SAVE_PANEL_IDS.postingRules]).toBe("/api/posting-rules");
    expect(SAVE_ENDPOINTS[SAVE_PANEL_IDS.visitsConfig]).toBe("/api/visits/config");
    expect(SAVE_ENDPOINTS[SAVE_PANEL_IDS.companySettings]).toBe("/api/company-settings");
    expect(SAVE_ENDPOINTS[SAVE_PANEL_IDS.companyIdentifiers]).toBe("/api/company-profile-identifiers");
    expect(Object.keys(SAVE_ENDPOINTS).sort()).toEqual(["company-profile-identifiers", "company-settings", "posting-rules", "settings", "visits-config"]);
  });

  test("عناوين فشل الحفظ حرفية كما كانت أزرار اللوحات — «تعذر حفظ القواعد» للقواعد", () => {
    expect(SAVE_FAIL_TITLES[SAVE_PANEL_IDS.settings]).toBe("تعذر حفظ الإعدادات");
    expect(SAVE_FAIL_TITLES[SAVE_PANEL_IDS.postingRules]).toBe("تعذر حفظ القواعد");
    expect(SAVE_FAIL_TITLES[SAVE_PANEL_IDS.visitsConfig]).toBe("تعذر حفظ الإعدادات");
  });
});

// ==================== مسودة قواعد الترحيل تفعّل الشريط الموحد ====================

describe("R2 المهمة 1 — مسودة قواعد الترحيل تفعّل الشريط الموحد", () => {
  test("بناء المسودة من بيانات الخادم — نفس تهيئة التاب قبل التوحيد: كل قاعدة بحقولها الثلاثة", () => {
    const draft = postingDraftFromData(RULES);
    expect(Object.keys(draft)).toEqual(["receipt", "payment_expense", "salary_deduction", "transfer"]);
    expect(draft.salary_deduction).toEqual({ debitCode: "5210", creditCode: "114001", enabled: true });
    expect(postingRulesChangedCount(RULES, draft)).toBe(0);
  });

  test("تعديل كود وتفعيل قاعدتين ⇒ عدّاد حقلين — الشريط يظهر بعدد التغييرات", () => {
    const draft = postingDraftFromData(RULES);
    draft.receipt.creditCode = "110101"; // حقل 1
    draft.transfer.enabled = false; // حقل 2
    expect(postingRulesChangedCount(RULES, draft)).toBe(2);
  });

  test("الرجوع للقيمة الأصلية يُسقط الحقل من العدّاد — Object.is مثل settings-diff", () => {
    const draft = postingDraftFromData(RULES);
    draft.salary_deduction.creditCode = "114001";
    expect(postingRulesChangedCount(RULES, draft)).toBe(0);
    // مفتاح مسودة زائد عن قواعد الخادم لا يُحسب — دلالة التاب قبل التوحيد
    const stale = { ...draft, rule_ghost: { debitCode: "x", creditCode: "y", enabled: false } };
    expect(postingRulesChangedCount(RULES, stale as Record<string, never> as typeof draft)).toBe(0);
  });

  test("حمولة /api/posting-rules نفس جسم الزر الخاص حرفيًا: { rules: كل القواعد } بترتيب ruleKey أولًا", () => {
    const draft = postingDraftFromData(RULES);
    draft.payment_expense.debitCode = "5120";
    const payload = postingRulesPayload(draft);
    expect(Object.keys(payload)).toEqual(["rules"]);
    expect(payload.rules.length).toBe(RULES.length); // كل القواعد لا المتغير منها
    expect(Object.keys(payload.rules[0])).toEqual(["ruleKey", "debitCode", "creditCode", "enabled"]);
    expect(payload.rules).toEqual([
      { ruleKey: "receipt", debitCode: "", creditCode: "", enabled: true },
      { ruleKey: "payment_expense", debitCode: "5120", creditCode: "", enabled: true },
      { ruleKey: "salary_deduction", debitCode: "5210", creditCode: "114001", enabled: true },
      { ruleKey: "transfer", debitCode: "", creditCode: "", enabled: true },
    ]);
  });
});

// ==================== مسودة جدول الزيارات تفعّل الشريط الموحد ====================

describe("R2 المهمة 1 — مسودة جدول الزيارات تفعّل الشريط الموحد", () => {
  test("بناء المسودة من بيانات الخادم — الحقول الثلاثة المخزنة حصرًا", () => {
    const draft = visitsDraftFromData({ ...CFG, editable: true, note: "ملاحظة" });
    expect(draft).toEqual({ slotMinutes: 30, startHour: 8, endHour: 18 });
    expect(visitsConfigChangedCount(CFG, draft)).toBe(0);
    // بلا بيانات خادم (لم يُجلب الجدول بعد) ⇒ لا مسودة ولا عدّاد
    expect(visitsDraftFromData(null)).toBeNull();
    expect(visitsConfigChangedCount(null, { slotMinutes: 15, startHour: 8, endHour: 18 })).toBe(0);
  });

  test("تعديل الحقول ⇒ عدّادها بالحقل — والرجوع للقيمة يُسقطها", () => {
    expect(visitsConfigChangedCount(CFG, { ...CFG, slotMinutes: 60 })).toBe(1);
    expect(visitsConfigChangedCount(CFG, { slotMinutes: 60, startHour: 9, endHour: 20 })).toBe(3);
    expect(visitsConfigChangedCount(CFG, { ...CFG, slotMinutes: 60, startHour: 8 })).toBe(1);
  });

  test("حمولة /api/visits/config نفس جسم الزر الخاص حرفيًا: مسودة الحقول الثلاثة كما هي", () => {
    const draft: VisitsConfigDraft = { slotMinutes: 15, startHour: 7, endHour: 21 };
    // الخطة تمرر المسودة نفسها كحمولة — لا تحويل ولا تجميع
    const contribution: SavePanelContribution = {
      id: SAVE_PANEL_IDS.visitsConfig,
      ready: isVisitsConfigValid(draft),
      changedCount: visitsConfigChangedCount(CFG, draft),
      payload: draft,
    };
    const state = buildUnifiedSaveState([contribution]);
    expect(state.plan[0].payload).toEqual({ slotMinutes: 15, startHour: 7, endHour: 21 });
  });

  test("صلاحية المسودة مرآة تحقق الخادم حرفيًا — والغير صالحة تُعرض بعدّادها ولا تُرسل", () => {
    expect(isVisitsConfigValid(CFG)).toBe(true);
    expect(isVisitsConfigValid({ slotMinutes: 25, startHour: 8, endHour: 18 })).toBe(false); // slot خارج المسموح
    expect(isVisitsConfigValid({ slotMinutes: 30, startHour: 18, endHour: 8 })).toBe(false); // end قبل start
    expect(isVisitsConfigValid({ slotMinutes: 30, startHour: 8, endHour: 8 })).toBe(false); // متساويان
    expect(isVisitsConfigValid({ slotMinutes: 30, startHour: 24, endHour: 24 })).toBe(false); // start خارج 0..23
    expect(isVisitsConfigValid({ slotMinutes: 30, startHour: 8, endHour: 25 })).toBe(false); // end خارج 1..24
    // مسودة غير صالحة وحدها: الشريط يظهر بالتغيير لكن لا ما يُرسل — الحفظ معطّل
    const invalid: VisitsConfigDraft = { slotMinutes: 25, startHour: 8, endHour: 18 };
    const state = buildUnifiedSaveState([
      { id: SAVE_PANEL_IDS.visitsConfig, ready: isVisitsConfigValid(invalid), changedCount: visitsConfigChangedCount(CFG, invalid), payload: invalid },
    ]);
    expect(state.dirty).toBe(true);
    expect(state.changedCount).toBe(1);
    expect(state.savable).toBe(false);
    expect(state.plan).toEqual([]);
  });
});

// ==================== خطة التوزيع — الحفظ يرسل لنقطة نهاية كل لوحة ====================

describe("R2 المهمة 1 — «حفظ» يوزّع لنقاط النهاية الصحيحتين بترتيب ثابت", () => {
  test("مسودتا القواعد والزيارات متسختان والإعدادات نظيفة ⇒ بندا /api/posting-rules ثم /api/visits/config", () => {
    const postingDraft = postingDraftFromData(RULES);
    postingDraft.salary_deduction.creditCode = "114002";
    const visitsDraft: VisitsConfigDraft = { ...CFG, startHour: 9 };
    const state = buildUnifiedSaveState([
      { id: SAVE_PANEL_IDS.settings, ready: true, changedCount: 0, payload: {} },
      { id: SAVE_PANEL_IDS.postingRules, ready: true, changedCount: postingRulesChangedCount(RULES, postingDraft), payload: postingRulesPayload(postingDraft) },
      { id: SAVE_PANEL_IDS.visitsConfig, ready: isVisitsConfigValid(visitsDraft), changedCount: visitsConfigChangedCount(CFG, visitsDraft), payload: visitsDraft },
    ]);
    expect(state.dirty).toBe(true);
    expect(state.changedCount).toBe(2); // حقل قواعد + حقل زيارات
    expect(state.savable).toBe(true);
    expect(state.plan.map((p) => p.id)).toEqual([SAVE_PANEL_IDS.postingRules, SAVE_PANEL_IDS.visitsConfig]);
    expect(state.plan.map((p) => p.endpoint)).toEqual(["/api/posting-rules", "/api/visits/config"]);
    expect(state.plan[0].payload).toEqual(postingRulesPayload(postingDraft));
    expect(state.plan[1].payload).toEqual({ slotMinutes: 30, startHour: 9, endHour: 18 });
    expect(state.plan.map((p) => p.changedCount)).toEqual([1, 1]);
  });

  test("الإعدادات العامة تدخل الخطة بنفس الجزئي من collectChangedFields — لا إرسال غير المتغير", () => {
    const draft = { ...SETTINGS_ORIGINAL, bankFeeAmount: 0.3 };
    const changed = collectChangedFields(SETTINGS_ORIGINAL, draft);
    expect(changed).toEqual({ bankFeeAmount: 0.3 });
    const state = buildUnifiedSaveState([
      { id: SAVE_PANEL_IDS.settings, ready: true, changedCount: Object.keys(changed).length, payload: changed },
    ]);
    expect(state.plan[0].endpoint).toBe("/api/settings");
    expect(state.plan[0].payload).toEqual({ bankFeeAmount: 0.3 });
    expect(state.changedCount).toBe(1);
  });

  test("العدّاد موحد عبر اللوحات الثلاث: حقل إعدادات + حقلا قواعد + حقل زيارات = 4 — والخطة بالترتيب الثابت", () => {
    const draft = { ...SETTINGS_ORIGINAL, evmSpiMin: 0.9 };
    const postingDraft = postingDraftFromData(RULES);
    postingDraft.receipt.debitCode = "1101";
    postingDraft.receipt.creditCode = "110101";
    const visitsDraft: VisitsConfigDraft = { ...CFG, endHour: 20 };
    const changed = collectChangedFields(SETTINGS_ORIGINAL, draft);
    const state = buildUnifiedSaveState([
      { id: SAVE_PANEL_IDS.settings, ready: true, changedCount: Object.keys(changed).length, payload: changed },
      { id: SAVE_PANEL_IDS.postingRules, ready: true, changedCount: postingRulesChangedCount(RULES, postingDraft), payload: postingRulesPayload(postingDraft) },
      { id: SAVE_PANEL_IDS.visitsConfig, ready: true, changedCount: visitsConfigChangedCount(CFG, visitsDraft), payload: visitsDraft },
    ]);
    expect(state.changedCount).toBe(4);
    expect(state.plan.map((p) => p.endpoint)).toEqual(["/api/settings", "/api/posting-rules", "/api/visits/config"]);
    // اللوحة غير الصالحة تدخل العدّاد ولا تدخل الخطة — وبقية اللوحات تُحفظ
    const invalidVisits: VisitsConfigDraft = { ...CFG, endHour: 8 };
    const mixed = buildUnifiedSaveState([
      { id: SAVE_PANEL_IDS.settings, ready: true, changedCount: 1, payload: { evmSpiMin: 0.9 } },
      { id: SAVE_PANEL_IDS.visitsConfig, ready: false, changedCount: 1, payload: invalidVisits },
    ]);
    expect(mixed.dirty).toBe(true);
    expect(mixed.changedCount).toBe(2);
    expect(mixed.plan.map((p) => p.endpoint)).toEqual(["/api/settings"]);
    expect(mixed.savable).toBe(true);
  });
});

// ==================== التجاهل يصفّر المسودتين — والحفظ معطّل بلا تغييرات ====================

describe("R2 المهمة 1 — «تجاهل» يصفّر مسودات اللوحات و«حفظ» معطّل بلا تغييرات", () => {
  test("التجاهل = إعادة بناء المسودتين من بيانات الخادم ⇒ صفر تغييرات ولا خطة", () => {
    // مسودتان متسختان كما في الشريط الموحد
    const dirtyPosting = postingDraftFromData(RULES);
    dirtyPosting.receipt.creditCode = "110101";
    dirtyPosting.transfer.enabled = false;
    const dirtyVisits: VisitsConfigDraft = { slotMinutes: 90, startHour: 6, endHour: 22 };
    expect(postingRulesChangedCount(RULES, dirtyPosting)).toBe(2);
    expect(visitsConfigChangedCount(CFG, dirtyVisits)).toBe(3);

    // «تجاهل» — نفس ما ينفذه discard في SettingsView: إعادة البناء من بيانات الخادم
    const resetPosting = postingDraftFromData(RULES);
    const resetVisits = visitsDraftFromData(CFG);
    const state = buildUnifiedSaveState([
      { id: SAVE_PANEL_IDS.settings, ready: true, changedCount: 0, payload: {} },
      { id: SAVE_PANEL_IDS.postingRules, ready: true, changedCount: postingRulesChangedCount(RULES, resetPosting), payload: postingRulesPayload(resetPosting) },
      { id: SAVE_PANEL_IDS.visitsConfig, ready: isVisitsConfigValid(resetVisits!), changedCount: visitsConfigChangedCount(CFG, resetVisits), payload: resetVisits },
    ]);
    expect(state.dirty).toBe(false);
    expect(state.changedCount).toBe(0);
    expect(state.savable).toBe(false);
    expect(state.plan).toEqual([]);
    // والمسودة المرجعة مطابقة للخادم حرفيًا
    expect(resetPosting).toEqual(postingDraftFromData(RULES));
    expect(resetVisits).toEqual(CFG);
  });

  test("بلا تغييرات في كل اللوحات ⇒ الشريط لا يتغير والحفظ معطّل بلا خطة إرسال", () => {
    const clean = buildUnifiedSaveState([
      { id: SAVE_PANEL_IDS.settings, ready: true, changedCount: 0, payload: {} },
      { id: SAVE_PANEL_IDS.postingRules, ready: true, changedCount: 0, payload: postingRulesPayload(postingDraftFromData(RULES)) },
      { id: SAVE_PANEL_IDS.visitsConfig, ready: true, changedCount: 0, payload: visitsDraftFromData(CFG) },
    ]);
    expect(clean.dirty).toBe(false);
    expect(clean.savable).toBe(false);
    expect(clean.plan).toEqual([]);
    // ولا حتى لوحة لم تهيأ مسودتها بعد (تحميل) — لا عدّاد ولا إرسال
    const loading = buildUnifiedSaveState([
      { id: SAVE_PANEL_IDS.postingRules, ready: false, changedCount: 0, payload: postingRulesPayload({}) },
      { id: SAVE_PANEL_IDS.visitsConfig, ready: false, changedCount: 0, payload: null },
    ]);
    expect(loading.dirty).toBe(false);
    expect(loading.savable).toBe(false);
    expect(loading.plan).toEqual([]);
  });
});


describe("R2 regression: refresh and explicit edits", () => {
  test("fresh server values alone are not user edits", () => {
    const rows = RULES.map((r) => r.ruleKey === "receipt" ? { ...r, creditCode: "110101" } : r);
    const fresh = resolvePostingEdits(rows, {});
    expect(fresh.count).toBe(0);
    expect(fresh.drafts.receipt.creditCode).toBe("110101");
    expect(resolveFieldEdits({ ...CFG, endHour: 20 }, {}).count).toBe(0);
  });

  test("posting PUT includes fresh unrelated fields, not an old snapshot", () => {
    const edits = { receipt: editFields(RULES[0], {}, "debitCode", "110102") };
    const freshRows = RULES.map((r) => ({ ...r, creditCode: "110101" }));
    const pending = resolvePostingEdits(freshRows, edits);
    expect(pending.conflict).toBe(false);
    expect(pending.count).toBe(1);
    const payload = postingRulesPayload(pending.drafts);
    expect(payload.rules).toHaveLength(freshRows.length);
    expect(payload.rules[0]).toEqual({ ruleKey: "receipt", debitCode: "110102", creditCode: "110101", enabled: true });
    expect(payload.rules[1].creditCode).toBe("110101");
  });

  test("a competing update to the same field blocks the affected panel, including a missing rule", () => {
    const edits = { receipt: editFields(RULES[0], {}, "debitCode", "110102") };
    expect(resolvePostingEdits([{ ...RULES[0], debitCode: "110103" }], edits).conflict).toBe(true);
    expect(resolvePostingEdits(RULES.slice(1), edits).conflict).toBe(true);
    expect(resolvePostingEdits([{ ...RULES[0], debitCode: "110102" }], edits).count).toBe(0);
  });

  test("visits merges untouched fresh fields and drops reverted edits", () => {
    const edits = editFields(CFG, {}, "startHour", 9);
    expect(resolveFieldEdits({ ...CFG, endHour: 20 }, edits)).toEqual({
      value: { ...CFG, startHour: 9, endHour: 20 }, count: 1, conflict: false,
    });
    expect(resolveFieldEdits({ ...CFG, startHour: 10 }, edits).conflict).toBe(true);
    expect(editFields(CFG, edits, "startHour", 8)).toEqual({});
  });
});
