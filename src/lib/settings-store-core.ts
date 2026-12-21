/**
 * settings-store-core.ts — نواة مخزن الإعدادات الموحدة النقية (الجولة S2-1).
 * بلا DB ولا React ولا server-only — قابل للاختبار (tests/s2-settings-store-core.test.ts).
 *
 * كل مفتاح إعداد معلن هنا بمخطط تحقق (النوع · القيمة الافتراضية · المجال · الدور المسموح):
 *   - القراءة: المفتاح المخزَّن يفوز، وما لم يُخزَّن يسقط على الافتراضي — فالشركة التي
 *     لم تلمس الإعدادات تحصل على السلوك الحالي حرفيًا (قرار المالك: «لا شيء بالصدفة»).
 *   - الكتابة: المفتاح غير المعلن يُرفض، والقيمة تُطبَّع على نوع المفتاح المعلن قبل التخزين.
 *   - التعايش: جدول settings القائم يبقى حرفيًا بمساره /api/settings — هذه النواة للمفاتيح
 *     الجديدة فقط (accounts.* · features.* · taxes.*) — docs/proposals/settings-store-proposal.md.
 *   - القراءة تعمل حتى لو جدول company_settings غير مُطبَّق بعد (ترجع الافتراضي) حتى لا
 *     ينكسر النشر قبل المايجريشن المقترح (prisma/migrations-proposed/) — والكتابة ترجع
 *     رسالة عربية صريحة (لا حفظ صامت) — settings-store-server.ts.
 */

import { DEFAULT_FISCAL_START_MONTH, FISCAL_START_MONTH_KEY, validFiscalStartMonth } from "./fiscal-calendar";
import { COMPANY_TIME_ZONE_KEY, DEFAULT_COMPANY_TIME_ZONE, validateCompanyTimeZone } from "./company-localization";

// ==================== أنواع المخطط ====================

export type CompanySettingType = "string" | "boolean" | "number";

/** مرآة نطاق دور صفحة الإعدادات (SettingsRoleScope) — بلا استيراد لكسر أي دورة */
export type StoreRoleScope = "all" | "manager" | "developer";

export interface CompanySettingDef {
  /** مفتاح فريد — نقطة للقسم ونقطة للمفتاح (accounts.receivable) */
  key: string;
  type: CompanySettingType;
  /** القيمة الافتراضية = السلوك الحالي حرفيًا قبل الجولة */
  defaultValue: string | boolean | number;
  /** مجال صفحة الإعدادات (نمط S1) — العرض في شاشة الإعدادات */
  domain: string;
  /** الدور المسموح له الحفظ — القراءة للجميع (الواجهة تحتاج الإفتراضيات) */
  allowedRole: StoreRoleScope;
  /** الاسم العربي للعرض ورسائل التدقيق */
  label: string;
  description: string;
  /**
   * نمط القيمة النصية المسموح (اختياري) — مفاتيح الحسابات: كود دليل رقمي.
   * التحقق الحقلي النهائي للحسابات (موجود/نشط/ورقة/نشر/نوع الدور) خادمي في
   * default-accounts-server.ts (S2-2) — هنا مخطط القيمة الشكلي فقط.
   */
  pattern?: string;
}

// ==================== أدوار الحسابات الافتراضية (S2-2) ====================

/** أدوار الحسابات الافتراضية الثمانية — مفاتيح accounts.* */
export const ACCOUNT_DEFAULT_ROLES = [
  "receivable",
  "customerAdvances",
  "cash",
  "bank",
  "chequesReceivable",
  "chequesPayable",
  "bankFees",
  "retainedEarnings",
] as const;

export type AccountDefaultRole = (typeof ACCOUNT_DEFAULT_ROLES)[number];

/** مفتاح المخزن لدور حساب */
export function accountSettingKey(role: AccountDefaultRole): string {
  return `accounts.${role}`;
}

/**
 * الكود الافتراضي لكل دور = الكود الثابت في الكود اليوم حرفيًا (جرد S2-0 §1):
 * بلا إعداد مخزَّن = نفس الكود القديم حرفيًا — اختبار لكل دور في tests/s2-settings-store-core.test.ts.
 */
export const ACCOUNT_FALLBACK_CODES: Record<AccountDefaultRole, string> = {
  receivable: "1121", // ذمم العملاء — subsidiary-core AR_PARENT_CODE
  customerAdvances: "2140", // دفعات مقدمة من العملاء — invoice-server
  cash: "1111", // الصندوق — journal-server توحيد النقد
  bank: "1112", // البنك — journal-server توحيد النقد
  chequesReceivable: "1130", // أوراق القبض — cheque-constants
  chequesPayable: "2130", // أوراق الدفع — cheque-constants
  bankFees: "5260", // رسوم وعمولات بنكية — cheque-constants/voucher-server
  retainedEarnings: "3300", // الأرباح المحتجزة — fiscal-close-server
};

/** النوع المحاسبي المناسب لكل دور — أساس تحقق الحفظ الخادمي (S2-2: نوعه مناسب للدور) */
export const ACCOUNT_ROLE_EXPECTED_TYPE: Record<AccountDefaultRole, "asset" | "liability" | "expense" | "equity"> = {
  receivable: "asset",
  customerAdvances: "liability",
  cash: "asset",
  bank: "asset",
  chequesReceivable: "asset",
  chequesPayable: "liability",
  bankFees: "expense",
  retainedEarnings: "equity",
};

/** الاسم العربي لكل دور — رسائل الواجهة والتدقيق */
export const ACCOUNT_ROLE_LABELS: Record<AccountDefaultRole, string> = {
  receivable: "ذمم العملاء (الأب)",
  customerAdvances: "دفعات مقدمة من العملاء",
  cash: "الصندوق (النقدية)",
  bank: "البنك",
  chequesReceivable: "أوراق القبض",
  chequesPayable: "أوراق الدفع",
  bankFees: "رسوم وعمولات بنكية",
  retainedEarnings: "الأرباح المحتجزة",
};

/** كود حساب الدور الافتراضي من قيم مخزنة — السقوط على الكود القديم حرفيًا */
export function resolveAccountCodeFromStore(
  role: AccountDefaultRole,
  stored: Record<string, unknown>
): { code: string; source: "stored" | "default" } {
  const key = accountSettingKey(role);
  const v = stored[key];
  if (typeof v === "string" && v.trim() !== "") return { code: v.trim(), source: "stored" };
  return { code: ACCOUNT_FALLBACK_CODES[role], source: "default" };
}

// ==================== تعريفات المفاتيح — مخطط التحقق المعلن ====================

/** نمط كود حساب الدليل — أكواد البذرة الكويتية (1121 · 114001 · 530001 …) */
const ACCOUNT_CODE_PATTERN = "^\\d{3,8}$";

/**
 * كل مفاتيح الجولة S2 معلنة هنا حصرًا — مفتاح جديد بلا تعريف يُرفض 400.
 * القيم الافتراضية = السلوك الحالي حرفيًا:
 *   - features.cheques = تشغيل (الشيكات ظاهرة اليوم حيث توجد).
 *   - taxes.enabled = إيقاف لكل شركة (الكويت بلا VAT — قرار المالك؛ ليست hardcoded).
 *   - accounts.* = الأكواد الثابتة الحالية (ACCOUNT_FALLBACK_CODES).
 */
export const COMPANY_SETTING_DEFS: CompanySettingDef[] = [
  {
    key: FISCAL_START_MONTH_KEY, type: "number", defaultValue: DEFAULT_FISCAL_START_MONTH,
    domain: "accounting", allowedRole: "manager", label: "شهر بداية السنة المالية",
    description: "تهيئة أولية فقط للشركات التي لم تبدأ العمل.",
  },
  {
    key: COMPANY_TIME_ZONE_KEY,
    type: "string",
    defaultValue: DEFAULT_COMPANY_TIME_ZONE,
    domain: "accounting",
    allowedRole: "manager",
    label: "المنطقة الزمنية للشركة",
    description: "تُستخدم حاليًا في توقيت إصدار PDF دفتر الأستاذ فقط. لا تغيّر تواريخ القيود أو الفترات.",
  },
  // ===== الحسابات الافتراضية — المحاسبة (S2-2/S2-3) =====
  ...ACCOUNT_DEFAULT_ROLES.map((role) => ({
    key: accountSettingKey(role),
    type: "string" as const,
    defaultValue: ACCOUNT_FALLBACK_CODES[role],
    domain: "accounting",
    allowedRole: "manager" as const,
    label: `الحساب الافتراضي: ${ACCOUNT_ROLE_LABELS[role]}`,
    description: `كود الحساب المستخدم افتراضيًا لدور «${ACCOUNT_ROLE_LABELS[role]}» — التحقق: موجود ونشط وورقة يقبل الترحيل ونوعه ${ACCOUNT_ROLE_EXPECTED_TYPE[role]}.`,
    pattern: ACCOUNT_CODE_PATTERN,
  })),
  // ===== مفاتيح التشغيل (S2-4) — الإطار عام يخدم مفاتيح لاحقة «قريبًا» معطلة =====
  {
    key: "features.cheques",
    type: "boolean",
    defaultValue: true,
    domain: "accounting",
    allowedRole: "manager",
    label: "تشغيل الشيكات",
    description: "إيقافه يخفي تبويب الشيكات وطريقة «شيك» في نموذج السند — والشركة ذات شيكات قائمة يُمنع الإيقاف برسالة تشرح السبب.",
  },
  // مفاتيح لاحقة معلنة معطلة «قريبًا» — لا قراءة لها من الوحدات بعد
  {
    key: "features.ledgers",
    type: "boolean",
    defaultValue: false,
    domain: "accounting",
    allowedRole: "manager",
    label: "دفاتر مساعدة (قريبًا)",
    description: "معلن للإطار العام لمفاتيح التشغيل — بلا أي أثر في هذه الجولة.",
  },
  // «الضرائب» في مفاتيح الإطار العام = taxes.enabled نفسه (محرك الاحتساب جولة S4) — لا مفتاح مكرر
  {
    key: "features.currencies",
    type: "boolean",
    defaultValue: false,
    domain: "accounting",
    allowedRole: "manager",
    label: "عملات متعددة (قريبًا)",
    description: "معلن للإطار العام لمفاتيح التشغيل — بلا أي أثر في هذه الجولة.",
  },
  {
    key: "features.analytics",
    type: "boolean",
    defaultValue: false,
    domain: "accounting",
    allowedRole: "manager",
    label: "محاور تحليلية (قريبًا)",
    description: "معلن للإطار العام لمفاتيح التشغيل — بلا أي أثر في هذه الجولة.",
  },
  // ===== مفتاح الضرائب (S2-6) — افتراضي إيقاف لكل شركة =====
  {
    key: "taxes.enabled",
    type: "boolean",
    defaultValue: false,
    domain: "accounting",
    allowedRole: "manager",
    label: "تشغيل الضرائب",
    description: "إيقافه يخفي كل حقول ونسب وأعمدة الضريبة من الواجهة والتقارير والنماذج بلا أي تغيير في الحسابات أو القيود — الكويت بلا VAT.",
  },
];

/** فهرس المفاتيح المعلنة — مرجع التحقق */
export const COMPANY_SETTING_DEFS_BY_KEY: ReadonlyMap<string, CompanySettingDef> = new Map(
  COMPANY_SETTING_DEFS.map((d) => [d.key, d])
);

// ==================== القراءة — مخزن يفوز وإلا الافتراضي ====================

export interface ResolvedStoreValue {
  key: string;
  value: string | boolean | number;
  source: "stored" | "default";
  def: CompanySettingDef;
}

export interface CompanySettingsResolved {
  applied: boolean;
  fiscal?: { value: number; editable: boolean; reason: string };
  settings: (ResolvedStoreValue & { updatedBy: string; updatedAt: string | null })[];
}

/** حسم قيمة مفتاح من صفوف مخزنة — المفتاح غير المعلن لا يعود أبدًا (نقي) */
export function resolveStoreValue(key: string, stored: Record<string, unknown>): ResolvedStoreValue | null {
  const def = COMPANY_SETTING_DEFS_BY_KEY.get(key);
  if (!def) return null;
  const v = stored[key];
  if (key === COMPANY_TIME_ZONE_KEY) {
    const zone = validateCompanyTimeZone(v);
    if (zone) return { key, value: zone, source: "stored", def };
    return { key, value: def.defaultValue, source: "default", def };
  }
  if (v !== undefined && v !== null && typeof v === def.type) {
    return { key, value: v as string | boolean | number, source: "stored", def };
  }
  return { key, value: def.defaultValue, source: "default", def };
}

/** كل المفاتيح المعلنة بحسمها من صفوف مخزنة — شكل استجابة GET */
export function resolveAllStoreValues(stored: Record<string, unknown>): ResolvedStoreValue[] {
  return COMPANY_SETTING_DEFS.map((def) => resolveStoreValue(def.key, stored)!);
}

// ==================== التحقق — الكتابة بمخطط ====================

export type ValidateResult =
  | { ok: true; value: string | boolean | number }
  | { ok: false; error: string };

/**
 * تحقق شكلي بقيمة مفتاح — المفتاح غير المعلن يُرفض والقيمة تُطبَّع على النوع المعلن
 * بلا أي تحويل صامت («true» نصًا لا يصير boolean). التحقق المحاسبي الحقلي
 * (الحساب موجود/نشط/ورقة/نشر/نوع الدور) خادمي في S2-2 فوق هذا المخطط.
 */
export function validateStoreValue(key: string, value: unknown): ValidateResult {
  const def = COMPANY_SETTING_DEFS_BY_KEY.get(key);
  if (!def) return { ok: false, error: `مفتاح إعدادات غير معلن: «${key}» — المفاتيح المعلنة فقط تُحفظ.` };
  if (key === FISCAL_START_MONTH_KEY) {
    return validFiscalStartMonth(value) ? { ok: true, value } : { ok: false, error: "اختر شهر بداية صحيحًا من 1 إلى 12." };
  }
  if (key === COMPANY_TIME_ZONE_KEY) {
    const zone = validateCompanyTimeZone(value);
    return zone
      ? { ok: true, value: zone }
      : { ok: false, error: "أدخل اسم منطقة زمنية صالحًا مثل Asia/Kuwait أو UTC، وليس فرق ساعات." };
  }
  if (def.type === "boolean") {
    if (typeof value !== "boolean") {
      return { ok: false, error: `قيمة «${def.label}» يجب أن تكون تشغيل/إيقاف (boolean) — الوارد ليس ذلك.` };
    }
    return { ok: true, value };
  }
  if (def.type === "number") {
    const n = Number(value);
    if (typeof value === "boolean" || !Number.isFinite(n)) {
      return { ok: false, error: `قيمة «${def.label}» يجب أن تكون رقمًا صحيحًا/عشريًا.` };
    }
    return { ok: true, value: n };
  }
  // string
  if (typeof value !== "string") {
    return { ok: false, error: `قيمة «${def.label}» يجب أن تكون نصًا.` };
  }
  const trimmed = value.trim();
  if (!trimmed) return { ok: false, error: `قيمة «${def.label}» لا تكون فارغة.` };
  if (trimmed.length > 64) return { ok: false, error: `قيمة «${def.label}» أطول من الحد (64 محرفًا).` };
  if (def.pattern && !new RegExp(def.pattern).test(trimmed)) {
    return { ok: false, error: `قيمة «${def.label}» لا تطابق النمط المعلن (${def.pattern}) — كود حساب رقمي من الدليل.` };
  }
  return { ok: true, value: trimmed };
}

// ==================== شكل سجل التدقيق ====================

/** صف تدقيق كتابة واحد — يُكتب داخل معاملة الكتابة نفسها لا بعدها */
export interface SettingsAuditRecord {
  companyId: number;
  key: string;
  /** القيمة المخزنة السابقة — null = أول ضبط للمفتاح */
  before: string | boolean | number | null;
  /** القيمة الجديدة المطبَّقة */
  after: string | boolean | number;
  by: string;
  at: string; // ISO
}

/** بناء سجل تدقيق من قيمة قبل/بعد — نقي للاختبار */
export function buildAuditRecord(
  companyId: number,
  key: string,
  before: unknown,
  after: string | boolean | number,
  by: string,
  at = new Date()
): SettingsAuditRecord {
  const knownBefore =
    before === null || before === undefined ? null : (before as string | boolean | number);
  return { companyId, key, before: knownBefore, after, by, at: at.toISOString() };
}
