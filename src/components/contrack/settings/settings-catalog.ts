/**
 * كتالوج الإعدادات الموحد — الجولة S1 (هيكل صفحة الإعدادات على نمط Odoo).
 * الكتالوج وحده مصدر البحث والعرض: كل مربع إعداد = سجل واحد هنا، ولا يوجد
 * تعريف مربعات داخل الصفحات.
 *
 * نقي بلا React — قابل للاختبار (tests/s1-settings-catalog.test.ts).
 *
 * حدود الجولة S1 (قرار المالك): هيكل ونقل فقط — لا مفاتيح تشغيل وظيفية جديدة،
 * لا ضرائب (إعداد لكل شركة يمكن إيقافه — الكويت بلا VAT — وليست مفروضة في الكود)،
 * لا عملات، لا جدول إعدادات جديد (ذلك S2 — docs/proposals/settings-store-proposal.md).
 * كل مربع يغطي إعدادات قائمة اليوم بمسارها المخزن نفسه — الجرد الحرفي في
 * docs/proposals/settings-s1-map.md (الخطوة 0 المعتمدة).
 *
 * الأدوار كما هي حرفيًا (مرآة visibleSettingsTabs في tabs-catalog):
 *   السكرتير ⇒ الطباعة والعرض + كلمة المرور فقط.
 *   المدير   ⇒ كل المجالات بلا «الشركات» وأدوات المطور (Task 97).
 *   المطور   ⇒ كل شيء (is_admin يشمل المطور + الشركات وأدوات المطور).
 *
 * الجولة R1 — التوزيع على نمط Odoo طبق الأصل (per-app settings — هيكل فقط بلا حفظ ولا schema):
 *   • كل مجال له وحدة مالكة (ownerModule): إعدادات المحاسبة داخل وحدة المحاسبة،
 *     «العقود والمقاولات» داخل وحدة العقود وعروض الأسعار (qc)، «العمليات» داخل وحدة
 *     العملاء حيث شاشات الزيارات — وكلها تُعرض كقسم «الإعدادات» في شريط وحدتها.
 *   • «الإعدادات العامة» (وحدة settings) تحتفظ بمجالات: عام · المستخدمون · البيانات · المطور.
 *   • مجالا «الموارد البشرية» و«المخازن والمشتريات» مخفيان بخاصية hidden حتى تجهزا
 *     (Odoo لا يعرض وحدة غير مفعّلة) — لا يظهران في أي شريط ولا نتائج بحث لأي دور.
 *   • الروابط العميقة القديمة (LEGACY_SECTION_TO_DOMAIN) تظل تعمل وتحوّل للمكان الجديد
 *     داخل الوحدة المالكة، ومعرفات المجالات الصريحة (accounting/contracts/operations)
 *     تُقبل هي الأخرى لأقسام الوحدات الجديدة.
 */

// ==================== المجالات ====================

export type SettingsDomainId =
  | "general"
  | "accounting"
  | "contracts"
  | "hr"
  | "inventory"
  | "operations"
  | "users"
  | "data"
  | "developer";

/** معرفات وحدات الشل المالكة للمجالات المنتقلة — R1 (موافقة ModuleId في nav-structure) */
export type SettingsOwnerModuleId = "accounting" | "qc" | "clients";

export interface SettingsDomainDef {
  id: SettingsDomainId;
  label: string;
  description: string;
  /**
   * الوحدة المالكة للمجال على نمط Odoo (R1) — لوحته تُعرض كقسم «الإعدادات»
   * داخل شريط وحدتها؛ null = مجال صفحة «الإعدادات العامة» (وحدة settings).
   */
  ownerModule: SettingsOwnerModuleId | null;
  /**
   * مجال مخفي تمامًا من الشريط الجانبي ومن البحث حتى تجهز وحدته (R1 — Odoo لا يعرض
   * وحدة غير مفعّلة) — يبقى في الكتالوج بخاصيته حتى يُفعَّل لاحقًا.
   */
  hidden?: boolean;
}

/** المجالات التسعة بترتيب العرض — المخفيان (hr · inventory) في الكود ولا يُعرَضان */
export const SETTINGS_DOMAINS: SettingsDomainDef[] = [
  { id: "general", label: "عام", description: "هوية الشركة والطباعة والعرض", ownerModule: null },
  { id: "accounting", label: "المحاسبة", description: "الإعدادات المالية وأساليب الدفع وقواعد الترحيل", ownerModule: "accounting" },
  { id: "contracts", label: "العقود والمقاولات", description: "عتبات المتابعة والتنبيهات", ownerModule: "qc" },
  { id: "hr", label: "الموارد البشرية", description: "الدوام والحضور والإجازات — قريبًا", ownerModule: null, hidden: true },
  { id: "inventory", label: "المخازن والمشتريات", description: "المخازن وعروض الأسعار والشراء — قريبًا", ownerModule: null, hidden: true },
  // العمليات تُعرض داخل وحدة العملاء حيث شاشات الزيارات (جدول الزيارات view=visits) — R1
  { id: "operations", label: "العمليات", description: "جدول الزيارات وإعدادات الميدان", ownerModule: "clients" },
  { id: "users", label: "المستخدمون", description: "الأمان وكلمة المرور والصلاحيات", ownerModule: null },
  { id: "data", label: "البيانات", description: "النسخ الاحتياطي وإدارة البيانات", ownerModule: null },
  { id: "developer", label: "المطور", description: "الشركات وأدوات المطور", ownerModule: null },
];

// ==================== المربعات ====================

export type SettingsBoxKind = "toggle" | "field" | "link" | "group";

/**
 * نطاق الدور — مرآة أزواج (adminOnly · developerOnly) في tabs-catalog:
 *   all      ⇒ للجميع بلا استثناء (السكرتير يشمله)
 *   manager  ⇒ المدير والمطور (is_admin المكتبية) — السكرتير مستثنى
 *   developer⇒ المطور حصرًا (is_developer — البابان معًا Task 97)
 */
export type SettingsRoleScope = "all" | "manager" | "developer";

export interface SettingsBoxDef {
  /** مفتاح فريد — مفتاح الكتالوج وحده يحدد المربع في البحث والعرض */
  key: string;
  domain: SettingsDomainId;
  /** عنوان القسم داخل المجال — المربعات تتجمع تحته بترتيب الكتالوج */
  section: string;
  title: string;
  description: string;
  keywords: string[];
  roles: SettingsRoleScope;
  kind: SettingsBoxKind;
  /** تاب الإعدادات القديم الذي جاء منه (قيمة section في الشل) — للجرد والروابط */
  legacySection?: string;
  /** وجهة مربعات kind=link — view الشل (وقسمه اختياريًا) */
  linkView?: string;
  linkSection?: string;
  /** مربوط بنموذج /api/settings ⇒ يدخل شريط الحفظ الدفعي (تجميع المتغير فقط) */
  saveViaSettings?: boolean;
}

/** المربعات بترتيب العرض — الجرد الحرفي لكل حقل: docs/proposals/settings-s1-map.md */
export const SETTINGS_BOXES: SettingsBoxDef[] = [
  // ===== عام =====
  {
    key: "general.company-identity",
    domain: "general",
    section: "هوية الشركة",
    title: "بيانات الشركة",
    description: "الاسم والعملة والهاتف والبريد والعنوان ونص هيدر النظام — تُحفظ دفعة واحدة من شريط الحفظ",
    keywords: ["بيانات الشركة", "اسم الشركة", "العملة", "الهاتف", "البريد", "العنوان", "الهيدر", "هوية الشركة"],
    roles: "manager",
    kind: "group",
    legacySection: "company",
    saveViaSettings: true,
  },
  {
    key: "general.print-identity",
    domain: "general",
    section: "الطباعة والعرض",
    title: "هوية المطبوعات: الهيدر والفوتر والختم",
    description: "ارفع الهيدر والفوتر والتوقيع والختم وحدد موضع الختم — خاص بنسخة سطح المكتب",
    keywords: ["الطباعة", "المطبوعات", "الهيدر", "الفوتر", "التوقيع", "الختم"],
    roles: "all",
    kind: "group",
    legacySection: "appearance",
  },

  // ===== المحاسبة =====
  {
    key: "accounting.localization",
    domain: "accounting",
    section: "إعدادات الشركة المحلية",
    title: "المنطقة الزمنية والسنة المالية",
    description: "توقيت إصدار PDF دفتر الأستاذ وشهر بداية السنة المالية قبل بدء العمل",
    keywords: ["المنطقة الزمنية", "توقيت الشركة", "التوطين", "Asia/Kuwait", "السنة المالية", "بداية السنة المالية"],
    roles: "manager",
    kind: "group",
  },
  {
    key: "accounting.financial",
    domain: "accounting",
    section: "الإعدادات المالية",
    title: "الإعدادات المالية",
    description: "رسوم البنك وقيمتها وطريقتها وبوابة صرف الباطن والأرصدة الافتتاحية وتاريخها — تُحفظ دفعة واحدة",
    // S1-تتمة (ملاحظة المالك 2): «الرصيد الافتتاحي» لم تكن تجد شيئًا — كلمات مفتاحية
    // بصيغتي المفرد والجمع مع تطبيع «ال» التعريف في مطابقة البحث (stripDefiniteArticle)
    keywords: ["الإعدادات المالية", "رسوم البنك", "الأرصدة الافتتاحية", "الرصيد الافتتاحي", "رصيد افتتاحي", "رصيد البنك", "رصيد الصندوق", "بوابة الباطن", "الرصيد", "subPayClientGate"],
    roles: "manager",
    kind: "group",
    legacySection: "company",
    saveViaSettings: true,
  },
  {
    key: "accounting.payment-methods",
    domain: "accounting",
    section: "أساليب الدفع",
    title: "أساليب الدفع والرسوم",
    description: "إضافة وتعديل أساليب الدفع ونوع الرسم وقيمته وتفعيله — يُحفظ فورًا من نفس مساره",
    keywords: ["أساليب الدفع", "الرسوم", "مبلغ ثابت", "نسبة", "تحويل بنكي", "نقد", "الشبكة"],
    roles: "manager",
    kind: "group",
    legacySection: "company",
  },
  {
    key: "accounting.posting-rules",
    domain: "accounting",
    section: "قواعد الترحيل",
    title: "قواعد الترحيل",
    description: "قوالب القيد الآلي للسندات: طرفا المدين والدائن ومفاتيح التفعيل — القاعدة المعطلة ترجع للمدمج",
    keywords: ["قواعد الترحيل", "القيود", "السندات", "المدين", "الدائن", "الترحيل", "القوالب"],
    roles: "manager",
    kind: "group",
    legacySection: "posting-rules",
  },

  // ===== العقود والمقاولات =====
  {
    key: "contracts.evm",
    domain: "contracts",
    section: "عتبات المتابعة",
    title: "عتبات لوحة قيادة المشروع EVM",
    description: "أدنى SPI وCPI مقبول وأقصى تأخر بند بالأيام — تحت العتبة يُلوّن وينشئ تحذيرًا",
    keywords: ["EVM", "SPI", "CPI", "العتبات", "التأخر", "لوحة المشروع", "التحذيرات"],
    roles: "manager",
    kind: "group",
    legacySection: "company",
    saveViaSettings: true,
  },

  // ===== العمليات =====
  {
    key: "operations.visits",
    domain: "operations",
    section: "جدول الزيارات",
    title: "جدول الزيارات",
    description: "ساعات عمل جدول الزيارات وأعمدته من الموظفين — يُحفظ فورًا من نفس مساره",
    keywords: ["الزيارات", "ساعات العمل", "الموظفون", "الجدول", "مواعيد", "دخولي"],
    roles: "manager",
    kind: "group",
    legacySection: "visits",
  },

  // ===== المستخدمون =====
  {
    key: "users.password",
    domain: "users",
    section: "كلمة المرور",
    title: "تغيير كلمة المرور",
    description: "تغيير كلمة مرور حسابك الحالي — 6 أحرف على الأقل — يُنفّذ فورًا من نفس مساره",
    keywords: ["كلمة المرور", "الأمان", "تسجيل الدخول", "الحساب", "دخولي"],
    roles: "all",
    kind: "group",
    legacySection: "security",
  },
  {
    key: "users.management",
    domain: "users",
    section: "المستخدمون والصلاحيات",
    title: "إدارة المستخدمين والصلاحيات",
    description: "حسابات الدخول وكلمات المرور وصلاحيات الشاشات والإجراءات والتقارير — شاشة مستقلة",
    keywords: ["المستخدمون", "الصلاحيات", "الحسابات", "الأدوار", "المدير", "السكرتير"],
    roles: "manager",
    kind: "link",
    legacySection: "security",
    linkView: "users",
  },

  // ===== البيانات =====
  {
    key: "data.auto-backup",
    domain: "data",
    section: "النسخ الاحتياطي",
    title: "النسخ الاحتياطي التلقائي والتنبيهات",
    description: "تفعيل النسخ التلقائي وفاصلته بالساعة وتنبيهات انتهاء العقود والتحصيل المتأخر — تُحفظ دفعة واحدة",
    keywords: ["النسخ الاحتياطي", "النسخ التلقائي", "تنبيهات انتهاء العقود", "التحصيل المتأخر", "الفترة"],
    roles: "manager",
    kind: "group",
    legacySection: "backup",
    saveViaSettings: true,
  },
  {
    key: "data.management",
    domain: "data",
    section: "النسخ اليدوي والاستعادة",
    title: "النسخ اليدوي والاستعادة",
    description: "إنشاء النسخ الاحتياطية واستعادتها وسجل التدقيق — أدوات قاعدة البيانات فقط — شاشة إدارة البيانات",
    keywords: ["النسخ اليدوي", "الاستعادة", "إدارة البيانات", "سجل التدقيق", "المحو"],
    roles: "manager",
    kind: "link",
    legacySection: "backup",
    linkView: "data-mgmt",
    linkSection: "backup",
  },

  // ===== المطور =====
  {
    key: "developer.companies",
    domain: "developer",
    section: "الشركات",
    title: "الشركات",
    description: "قائمة الشركات وإنشاؤها وتعديلها وتفعيلها والدخول إليها (SaaS) — للمطور حصرًا",
    keywords: ["الشركات", "SaaS", "الدخول", "التفعيل", "عزل الشركات"],
    roles: "developer",
    kind: "group",
    legacySection: "companies",
  },
  {
    key: "developer.tools",
    domain: "developer",
    section: "أدوات المطور",
    title: "أدوات المطور",
    description: "المزايا · الهوية والترخيص · الترحيل والاستيراد · الشبكة والنسخ · ✱ تنظيف البيانات — للمطور حصرًا",
    keywords: ["أدوات المطور", "المزايا", "الترخيص", "الترحيل", "الاستيراد", "التنظيف", "الشبكة"],
    roles: "developer",
    kind: "group",
    legacySection: "developer",
  },
];

// ==================== الدور ====================

export interface SettingsRoles {
  /** المدير — is_admin المكتبية تشمل المطور */
  manager: boolean;
  /** المطور — is_developer */
  developer: boolean;
}

export function roleAllows(scope: SettingsRoleScope, roles: SettingsRoles): boolean {
  if (scope === "all") return true;
  if (scope === "developer") return roles.developer;
  return roles.manager;
}

/** المربعات المرئية للدور — بترتيب الكتالوج */
export function visibleBoxes(roles: SettingsRoles): SettingsBoxDef[] {
  return SETTINGS_BOXES.filter((b) => roleAllows(b.roles, roles));
}

/** المجالات التي بلا مربعات في الكتالوج أصلًا — تعرض «قريبًا» ولا تُخفى لأي دور */
export function emptyDomainIds(): Set<SettingsDomainId> {
  const withBoxes = new Set(SETTINGS_BOXES.map((b) => b.domain));
  return new Set(SETTINGS_DOMAINS.map((d) => d.id).filter((id) => !withBoxes.has(id)));
}

export interface VisibleDomainGroup {
  domain: SettingsDomainDef;
  boxes: SettingsBoxDef[];
  /** مجال بلا مربعات في الكتالوج — يعرض «قريبًا» بوصف */
  empty: boolean;
}

/** تعريفات مجالات صفحة «الإعدادات العامة» — بلا وحدة مالكة وغير مخفية (R1) */
export function generalDomainDefs(): SettingsDomainDef[] {
  return SETTINGS_DOMAINS.filter((d) => !d.ownerModule && !d.hidden);
}

/** الوحدة المالكة لمجال — null للمجالات العامة وغير المعروفة (R1) */
export function domainOwnerModule(id: SettingsDomainId): SettingsOwnerModuleId | null {
  return SETTINGS_DOMAINS.find((d) => d.id === id)?.ownerModule ?? null;
}

/**
 * المجالات المرئية للدور في صفحة «الإعدادات العامة» بترتيبها (R1):
 *   - مجال له مربعات مرئية ⇒ boxes ممتلئة.
 *   - مجال فارغ أصلًا بلا وحدة مالكة ⇒ empty=true يظهر للجميع (لا يوجد اليوم بعد
 *     إخفاء الموارد البشرية والمخازن — تبقى الآلية للجولات القادمة).
 *   - مجال مربعاته كلها محجوبة للدور (كالمحاسبة للسكرتير) ⇒ لا يظهر — كالقديم حرفيًا.
 *   - المجالات المنتقلة لوحداتها والمخفيان لا يظهران هنا أصلًا (moduleSettingsPanel
 *     وsearchableDomains لكلٍّ منهما).
 */
export function visibleDomains(roles: SettingsRoles): VisibleDomainGroup[] {
  const boxes = visibleBoxes(roles);
  const emptyIds = emptyDomainIds();
  const out: VisibleDomainGroup[] = [];
  for (const domain of generalDomainDefs()) {
    const domainBoxes = boxes.filter((b) => b.domain === domain.id);
    if (domainBoxes.length > 0) {
      out.push({ domain, boxes: domainBoxes, empty: false });
    } else if (emptyIds.has(domain.id)) {
      out.push({ domain, boxes: [], empty: true });
    }
  }
  return out;
}

/**
 * لوحة مجال وحدة منتقلة (R1) — للمجال ذي الوحدة المالكة وغير المخفي إن كان له
 * مربعات مرئية للدور؛ غير ذلك null (القسم لا يُعرض للدور — وحرس الروابط العميقة
 * يرجع للمجال الافتراضي بدل فتح مربع محجوب).
 */
export function moduleSettingsPanel(
  domainId: SettingsDomainId,
  roles: SettingsRoles
): VisibleDomainGroup | null {
  const domain = SETTINGS_DOMAINS.find((d) => d.id === domainId);
  if (!domain || domain.hidden || !domain.ownerModule) return null;
  const boxes = visibleBoxes(roles).filter((b) => b.domain === domainId);
  if (boxes.length === 0) return null;
  return { domain, boxes, empty: false };
}

/**
 * كل مجالات الإعدادات غير المخفية التي لها مربعات مرئية للدور — عامة ووحداتٍ على
 * السواء بترتيب الكتالوج (R1): نطاق البحث الموحد عبر كل لوحات الإعدادات (سلوك Odoo
 * الحرفي — addons/web settings_app.xml: اللوحة تُركّب عند اختيارها أو عند وجود
 * استعلام بحث) وحرس الروابط العميقة للدور.
 */
export function searchableDomains(roles: SettingsRoles): VisibleDomainGroup[] {
  const boxes = visibleBoxes(roles);
  const out: VisibleDomainGroup[] = [];
  for (const domain of SETTINGS_DOMAINS) {
    if (domain.hidden) continue;
    const domainBoxes = boxes.filter((b) => b.domain === domain.id);
    if (domainBoxes.length > 0) out.push({ domain, boxes: domainBoxes, empty: false });
  }
  return out;
}

/** المجال الافتراضي عند الدخول — أول مجال مرئي له مربعات في صفحة الإعدادات العامة */
export function defaultDomain(roles: SettingsRoles): SettingsDomainId {
  return visibleDomains(roles).find((g) => g.boxes.length > 0)?.domain.id ?? "general";
}

// ==================== الروابط المباشرة القديمة ====================

/**
 * القيم القديمة لـ section في الشل تظل تعمل وتحوّل للمكان الجديد —
 * المرآة الحرفية لجدول §3 في docs/proposals/settings-s1-map.md.
 * R1: المكان الجديد للمجالين المنتقلين داخل الوحدة المالكة — visits ⇒ لوحة
 * «العمليات» داخل وحدة العملاء حيث شاشات الزيارات، وposting-rules ⇒ لوحة
 * «المحاسبة» داخل وحدة المحاسبة؛ والبقية داخل «الإعدادات العامة» كما هي.
 */
export const LEGACY_SECTION_TO_DOMAIN: Record<string, SettingsDomainId> = {
  company: "general",
  companies: "developer",
  appearance: "general",
  security: "users",
  visits: "operations",
  "posting-rules": "accounting",
  backup: "data",
  developer: "developer",
};

/**
 * تحويل قسم الشل إلى مجال صالح للدور — يقبل قسمين (R1):
 *   • معرف مجال صريح (أقسام «الإعدادات» الجديدة داخل الوحدات: accounting/contracts/operations).
 *   • قسمًا قديمًا من LEGACY_SECTION_TO_DOMAIN — كلاهما يتحول للمجال الصحيح.
 * والقسم المجهول أو المجال المخفي أو المجال المرئي بلا مربعات للدور يرجع للمجال
 * الافتراضي بدل فتح مربع محجوب (searchableDomains تشمل العامة والوحدات معًا).
 */
export function resolveDomainFromLegacySection(
  section: string | undefined,
  roles: SettingsRoles
): SettingsDomainId {
  if (section) {
    const direct = SETTINGS_DOMAINS.find((d) => d.id === section && !d.hidden)?.id;
    const domain = direct ?? LEGACY_SECTION_TO_DOMAIN[section];
    if (domain) {
      const group = searchableDomains(roles).find((g) => g.domain.id === domain);
      if (group) return domain;
    }
  }
  return defaultDomain(roles);
}

// ==================== البحث — تطبيع عربي ونتائج ====================

const TASHKEEL_RE = /[\u064B-\u0652\u0670\u0640]/g;

/**
 * تطبيع البحث العربي — يتجاهل التشكيل والهمزات (قرار المالك في الجولة S1):
 *   أ إ آ ٱ ⇒ ا   ·   ى ⇒ ي   ·   ؤ ⇒ و   ·   ئ ⇒ ي   ·   ة ⇒ ه   ·   إسقاط التشكيل والتطويل
 * والحروف اللاتينية إلى الصغيرة.
 */
export function normalizeArabic(input: string): string {
  return input
    .replace(TASHKEEL_RE, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase();
}

/**
 * إسقاط أداة التعريف «ال» من بداية كل كلمة — S1-تتمة (ملاحظة المالك 2):
 * «الرصيد» = «رصيد» فتجد عبارة «الرصيد الافتتاحي» مربع الأرصدة الافتتاحية.
 * تُطبَّق بعد التطبيع العربي، وكلمة «ال» وحدها تبقى كما هي حتى يظل البحث بها ممكنًا.
 * استبدال (idempotent): تطبيع نص مُطبَّع ثم إسقاطه يعيد النص نفسه.
 */
export function stripDefiniteArticle(input: string): string {
  return input
    .split(/(\s+)/)
    .map((w, i) => (i % 2 === 0 && w.length > 2 && w.startsWith("ال") ? w.slice(2) : w))
    .join("");
}

/** تطبيع البحث الكامل: تطبيع عربي (تشكيل/همزات/ة-ه/ى-ي) + إسقاط «ال» التعريف */
export function normalizeSearchText(input: string): string {
  return stripDefiniteArticle(normalizeArabic(input));
}

/**
 * حدود المطابقة داخل النص الأصلي — للتظليل في الواجهة بلا انزياح فهرسة:
 * يطبع كل حرف أصل ويسجل مداه المطبَّع، ثم يبني قناع إسقاط «ال» التعريف من بداية
 * كل كلمة (S1-تتمة) فيطابق على النص المُسقَط ويرجع بحدوده إلى المحارف الأصلية —
 * وبداية المطابقة تمتد رجوعًا فوق «ال» المُسقَطة فتظلل الكلمة كاملة («القيد»).
 * بلا مطابقة ⇒ null.
 */
export function matchRange(text: string, query: string): [number, number] | null {
  const q = normalizeSearchText(query);
  if (!q) return null;
  const normParts = Array.from(text).map((c) => normalizeArabic(c));
  const full = normParts.join("");
  // قناع الإبقاء: إسقاط «ال» من بداية كل كلمة (كلمة «ال» وحدها تبقى)
  const keep: boolean[] = new Array(full.length).fill(true);
  for (let i = 0; i < full.length; i++) {
    const atWordStart = i === 0 || full[i - 1] === " ";
    if (atWordStart && full.length - i > 2 && full[i] === "ا" && full[i + 1] === "ل" && full[i + 2] !== " ") {
      keep[i] = false;
      keep[i + 1] = false;
    }
  }
  let haystack = "";
  const map: number[] = []; // فهرس كل محرف محفوظ في full
  for (let i = 0; i < full.length; i++) {
    if (keep[i]) {
      haystack += full[i];
      map.push(i);
    }
  }
  const idx = haystack.indexOf(q);
  if (idx < 0) return null;
  let startFull = map[idx];
  const endFull = map[idx + q.length - 1] + 1;
  // امتداد رجوعًا فوق «ال» المُسقَطة الملاصقة لبداية المطابقة — تظليل الكلمة كاملة
  while (startFull > 0 && !keep[startFull - 1]) startFull--;
  let start = -1;
  let end = -1;
  let pos = 0;
  for (let i = 0; i < normParts.length; i++) {
    const len = normParts[i].length;
    if (len === 0) continue; // حرف ساقط (تشكيل/تطويل)
    if (start === -1 && pos + len > startFull) start = i;
    if (pos < endFull && pos + len > startFull) end = i + 1;
    pos += len;
    if (pos >= endFull) break;
  }
  return start >= 0 && end > start ? [start, end] : null;
}

export interface SettingsSearchHit {
  box: SettingsBoxDef;
  /** حدود التظليل في العنوان الأصلي — إن طابق العنوان */
  titleRange: [number, number] | null;
  /** حدود التظليل في الوصف الأصلي — إن طابق الوصف */
  descRange: [number, number] | null;
  /** الكلمات المفتاحية المطابقة — تُعرض بشارة ظليلة */
  matchedKeywords: string[];
}

export interface SettingsSearchGroup {
  domain: SettingsDomainDef;
  hits: SettingsSearchHit[];
}

/**
 * البحث الموحد عبر كل لوحات الإعدادات (R1 — سلوك Odoo الحرفي، addons/web
 * settings_app.xml: اللوحة تُركّب عند اختيارها أو عند وجود استعلام بحث) —
 * نطاقه كل مربعات الكتالوج بما فيها المنتقلة لوحداتها (searchableDomains:
 * العامة + المحاسبة والعقود والعمليات) ويطابق العنوان والوصف والكلمات المفتاحية
 * بعد التطبيع العربي. البحث لا يشمل سجلات الدليل/اليوميات/الضرائب — لوحات
 * الإعدادات فقط. غير المطابق يُخفى والمطابق يُظلَّل بمحارفه الأصلية، ونتيجة
 * المجال المنتقل تحمل domain.ownerModule لعرض الوحدة المالكة والانتقال إليها.
 * سلسلة فارغة ⇒ لا نتائج (العرض يعود للتصفح بالمجالات).
 */
export function searchSettingsCatalog(query: string, roles: SettingsRoles): SettingsSearchGroup[] {
  const trimmed = query.trim();
  const q = normalizeSearchText(trimmed);
  if (!q) return [];
  const groups: SettingsSearchGroup[] = [];
  for (const g of searchableDomains(roles)) {
    const hits: SettingsSearchHit[] = [];
    for (const box of g.boxes) {
      // matchRange تُطبَّع وتُسقِط «ال» داخليًا — تُمرَّر النص الخام لا المُطبَّع
      const titleRange = matchRange(box.title, trimmed);
      const descRange = matchRange(box.description, trimmed);
      const matchedKeywords = box.keywords.filter((k) => {
        const nk = normalizeSearchText(k);
        return nk.includes(q) || matchRange(k, trimmed) !== null;
      });
      if (titleRange || descRange || matchedKeywords.length > 0) {
        hits.push({ box, titleRange, descRange, matchedKeywords });
      }
    }
    if (hits.length > 0) groups.push({ domain: g.domain, hits });
  }
  return groups;
}

// ==================== الجرد — ربط حقول /api/settings بمربعاتها ====================

/**
 * كل حقل يُحرَّر اليوم داخل صفحة الإعدادات (كارتا بيانات الشركة والنسخ الاحتياطي
 * وعتبات EVM) يربط بمربعه — المرآة الحرفية لجدول §1 في docs/proposals/settings-s1-map.md.
 * الاختبار النقي (S1-3) يثبت: لا حقل من هذه القائمة بلا مربع، ولا مفتاح مخترع خارجها.
 * الأعمدة المخزنة التي تُدار خارج صفحة الإعدادات موثقة في §2 من الوثيقة نفسها.
 */
export const SETTINGS_FIELD_TO_BOX: Record<string, string> = {
  // كارت بيانات الشركة → عام / هوية الشركة
  companyName: "general.company-identity",
  currency: "general.company-identity",
  companyPhone: "general.company-identity",
  companyEmail: "general.company-identity",
  companyAddress: "general.company-identity",
  headerTitle: "general.company-identity",
  // كارت الإعدادات المالية → المحاسبة / الإعدادات المالية
  bankFeeEnabled: "accounting.financial",
  bankFeeAmount: "accounting.financial",
  bankFeeMethod: "accounting.financial",
  subPayClientGate: "accounting.financial",
  openingBalanceBank: "accounting.financial",
  openingBalanceCash: "accounting.financial",
  openingBalanceDate: "accounting.financial",
  // كارت عتبات EVM → العقود والمقاولات / عتبات المتابعة
  evmSpiMin: "contracts.evm",
  evmCpiMin: "contracts.evm",
  evmMaxDelayDays: "contracts.evm",
  // كارت النسخ الاحتياطي والتنبيهات → البيانات / النسخ الاحتياطي
  autoBackupEnabled: "data.auto-backup",
  autoBackupInterval: "data.auto-backup",
  expiryAlerts: "data.auto-backup",
  collectionAlertDays: "data.auto-backup",
};
