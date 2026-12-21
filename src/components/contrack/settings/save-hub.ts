/**
 * نواة الشريط الموحد للحفظ — الجولة R2 (المهمة 1).
 *
 * قبل R2 كان داخل الإعدادات ثلاثة نماذج حفظ: شريط /api/settings الدفعي (S1)،
 * وزر «حفظ القواعد» الخاص بلوحة قواعد الترحيل، وزر «حفظ الإعدادات» الخاص بلوحة
 * جدول الزيارات. R2 يوحّد الطبقة: كل لوحة ترفع مسودتها لشريط الحفظ/التجاهل الثابت
 * نفسه، و«حفظ» يوزّع على نقطة نهاية كل لوحة كما هي حرفيًا — بلا أي تغيير في
 * المسارات أو الحمولات:
 *   • /api/settings — نفس الجسم الجزئي من collectChangedFields (settings-diff.ts).
 *   • /api/posting-rules — نفس الجسم { rules: [...كل القواعد...] } كما كان الزر الخاص.
 *   • /api/visits/config — نفس الجسم { slotMinutes, startHour, endHour } كما كان الزر الخاص.
 *
 * هذا الملف نقي بلا React — قابل للاختبار (tests/r2-unified-save.test.ts)،
 * وطبقة الواجهة (SettingsView) تنفذ الخطة كما هي عبر apiPut.
 */

// ==================== معرفات اللوحات ونقاط النهاية — عقود ثابتة ====================

export const SAVE_PANEL_IDS = {
  settings: "settings",
  postingRules: "posting-rules",
  visitsConfig: "visits-config",
  companySettings: "company-settings",
  companyIdentifiers: "company-profile-identifiers",
} as const;

export type SavePanelId = (typeof SAVE_PANEL_IDS)[keyof typeof SAVE_PANEL_IDS];

/** نقاط النهاية كما هي حرفيًا قبل التوحيد وبعده — ممنوع تغيير أي مسار */
export const SAVE_ENDPOINTS: Record<SavePanelId, string> = {
  [SAVE_PANEL_IDS.settings]: "/api/settings",
  [SAVE_PANEL_IDS.postingRules]: "/api/posting-rules",
  [SAVE_PANEL_IDS.visitsConfig]: "/api/visits/config",
  [SAVE_PANEL_IDS.companySettings]: "/api/company-settings",
  [SAVE_PANEL_IDS.companyIdentifiers]: "/api/company-profile-identifiers",
};

/** عناوين فشل الحفظ لكل لوحة — حرفية كما كانت أزرار اللوحات قبل التوحيد */
export const SAVE_FAIL_TITLES: Record<SavePanelId, string> = {
  [SAVE_PANEL_IDS.settings]: "تعذر حفظ الإعدادات",
  [SAVE_PANEL_IDS.postingRules]: "تعذر حفظ القواعد",
  [SAVE_PANEL_IDS.visitsConfig]: "تعذر حفظ الإعدادات",
  [SAVE_PANEL_IDS.companySettings]: "تعذر حفظ إعدادات الشركة المحلية",
  [SAVE_PANEL_IDS.companyIdentifiers]: "تعذر حفظ أرقام تسجيل الشركة",
};

// ==================== مسودة قواعد الترحيل ====================

export interface PostingRuleDraft {
  debitCode: string;
  creditCode: string;
  enabled: boolean;
}

/** صف القاعدة كما يعيده GET /api/posting-rules (الحقول المشاركة في المسودة) */
export interface PostingRuleServerRow {
  ruleKey: string;
  debitCode: string;
  creditCode: string;
  enabled: boolean;
}

/** بناء المسودة من بيانات الخادم — نفس تهيئة التاب قبل R2 حرفيًا */
export function postingDraftFromData(
  rules: PostingRuleServerRow[] | null | undefined
): Record<string, PostingRuleDraft> {
  const next: Record<string, PostingRuleDraft> = {};
  for (const r of rules ?? []) {
    next[r.ruleKey] = { debitCode: r.debitCode, creditCode: r.creditCode, enabled: r.enabled };
  }
  return next;
}

/**
 * عدد الحقول المتغيرة في مسودة القواعد مقابل بيانات الخادم — بمرور على قواعد
 * الخادم فقط (نفس دلالة التاب قبل R2: مفتاح مسودة زائد عن الخادم لا يُحسب).
 * كل حقل من (debitCode/creditCode/enabled) المختلف يعدّ حقلًا واحدًا لعدّاد الشريط.
 */
export function postingRulesChangedCount(
  rules: PostingRuleServerRow[] | null | undefined,
  draft: Record<string, PostingRuleDraft>
): number {
  let n = 0;
  for (const r of rules ?? []) {
    const d = draft[r.ruleKey];
    if (!d) continue;
    if (d.debitCode !== r.debitCode) n++;
    if (d.creditCode !== r.creditCode) n++;
    if (d.enabled !== r.enabled) n++;
  }
  return n;
}

/** حمولة PUT /api/posting-rules — نفس شكل الزر الخاص قبل R2 حرفيًا: كل القواعد */
export function postingRulesPayload(draft: Record<string, PostingRuleDraft>): {
  rules: Array<PostingRuleDraft & { ruleKey: string }>;
} {
  return { rules: Object.entries(draft).map(([ruleKey, d]) => ({ ruleKey, ...d })) };
}

// ==================== مسودة إعدادات جدول الزيارات ====================

export interface VisitsConfigDraft {
  slotMinutes: number;
  startHour: number;
  endHour: number;
}

/** القيم المسموحة لمدة الحصة — القواعد الحرفية من visits_service.py كما في الخادم */
export const VISITS_ALLOWED_SLOTS: readonly number[] = [15, 20, 30, 60, 90, 120];

/** بناء مسودة الجدول من بيانات الخادم — نفس تهيئة التاب قبل R2 حرفيًا */
export function visitsDraftFromData(cfg: VisitsConfigDraft | null | undefined): VisitsConfigDraft | null {
  if (!cfg) return null;
  return { slotMinutes: cfg.slotMinutes, startHour: cfg.startHour, endHour: cfg.endHour };
}

/**
 * صلاحية مسودة الجدول — نفس cfgValid في التاب قبل R2 حرفيًا، وهي مرآة تحقق
 * خادم PUT /api/visits/config: slot ∈ المسموح، start ∈ [0,23]، end ∈ [1,24]، end>start.
 */
export function isVisitsConfigValid(cfg: VisitsConfigDraft): boolean {
  return (
    VISITS_ALLOWED_SLOTS.includes(cfg.slotMinutes) &&
    Number.isInteger(cfg.startHour) && cfg.startHour >= 0 && cfg.startHour <= 23 &&
    Number.isInteger(cfg.endHour) && cfg.endHour >= 1 && cfg.endHour <= 24 &&
    cfg.endHour > cfg.startHour
  );
}

/** عدد الحقول المتغيرة في مسودة الجدول — من الحقول الثلاثة المخزنة */
export function visitsConfigChangedCount(
  server: VisitsConfigDraft | null | undefined,
  draft: VisitsConfigDraft | null
): number {
  if (!server || !draft) return 0;
  let n = 0;
  if (draft.slotMinutes !== server.slotMinutes) n++;
  if (draft.startHour !== server.startHour) n++;
  if (draft.endHour !== server.endHour) n++;
  return n;
}

/** Only track fields the user actually changed. Reconcile against the latest server data. */
export type FieldEdits<T> = { [K in keyof T]?: { before: T[K]; after: T[K] } };

export function editFields<T extends object, K extends keyof T>(
  server: T, previous: FieldEdits<T>, key: K, value: T[K]
): FieldEdits<T> {
  const next = { ...previous };
  if (Object.is(server[key], value)) delete next[key];
  else next[key] = { before: previous[key]?.before ?? server[key], after: value };
  return next;
}

export function resolveFieldEdits<T extends object>(server: T, edits: FieldEdits<T>) {
  const value = { ...server };
  let count = 0;
  let conflict = false;
  for (const key of Object.keys(edits) as (keyof T)[]) {
    const edit = edits[key];
    if (!edit || Object.is(server[key], edit.after)) continue;
    value[key] = edit.after;
    count++;
    conflict ||= !Object.is(server[key], edit.before);
  }
  return { value, count, conflict };
}

export type PostingRuleEdits = Record<string, FieldEdits<PostingRuleDraft>>;

export function resolvePostingEdits(rows: PostingRuleServerRow[], edits: PostingRuleEdits) {
  const drafts = postingDraftFromData(rows);
  let count = 0;
  let conflict = false;
  for (const [ruleKey, fields] of Object.entries(edits)) {
    if (!Object.hasOwn(drafts, ruleKey)) {
      const missing = Object.keys(fields).length;
      count += missing;
      conflict ||= missing > 0;
      continue;
    }
    const result = resolveFieldEdits(drafts[ruleKey], fields);
    drafts[ruleKey] = result.value;
    count += result.count;
    conflict ||= result.conflict;
  }
  return { drafts, count, conflict };
}

// ==================== الشريط الموحد — التجميع وخطة التوزيع ====================

/** إسهام لوحة واحدة في الشريط الموحد — يُحسب من مسودتها وبياناتها */
export interface SavePanelContribution {
  id: SavePanelId;
  /** المسودة مهيأة وصالحة وقابلة للإرسال فورًا (غير الصالحة تُعرض ولا تُرسل) */
  ready: boolean;
  /** عدد الحقول المتغيرة في اللوحة — يدخل عدّاد الشريط دائمًا */
  changedCount: number;
  /** حمولة نقطة النهاية كما هي حرفيًا — تُرسل فقط عند دخول اللوحة في الخطة */
  payload: unknown;
}

/** بند خطة الحفظ — نقطة نهاية وحمولة لوحة واحدة */
export interface SavePlanEntry {
  id: SavePanelId;
  endpoint: string;
  payload: unknown;
  changedCount: number;
}

export interface UnifiedSaveState {
  /** يوجد تغيير غير محفوظ في أي لوحة — يفعّل الشريط وحارس الخروج */
  dirty: boolean;
  /** مجموع الحقول المتغيرة عبر اللوحات — عدّاد الشريط «N حقل» */
  changedCount: number;
  /** يوجد ما يُرسل فعلًا — زر الحفظ معطّل بدونه (بلا تغييرات أو كلها غير صالحة) */
  savable: boolean;
  /** خطة التوزيع بترتيب اللوحات الثابت — تنفَّذ بندًا بندًا عبر apiPut كما هي */
  plan: SavePlanEntry[];
}

/**
 * تجميع إسهامات اللوحات في حالة الشريط الموحد:
 *  • كل تغيير (حتى في لوحة مسودتها غير صالحة) يدخل العدّاد — فالشريط يظهر ما لم يُحفظ.
 *  • الخطة تشمل اللوحات الصالحة المتغيرة حصرًا — فالحفظ يرسل لكل نقطة نهاية
 *    حمولتها كما هي، واللوحة غير الصالحة تُترك لتنبيهها الداخلي حتى تُصحّح.
 */
export function buildUnifiedSaveState(panels: SavePanelContribution[]): UnifiedSaveState {
  let changedCount = 0;
  const plan: SavePlanEntry[] = [];
  for (const p of panels) {
    if (p.changedCount > 0) {
      changedCount += p.changedCount;
      if (p.ready) {
        plan.push({ id: p.id, endpoint: SAVE_ENDPOINTS[p.id], payload: p.payload, changedCount: p.changedCount });
      }
    }
  }
  return { dirty: changedCount > 0, changedCount, savable: plan.length > 0, plan };
}
