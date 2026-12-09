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
 * المجالات الفارغة حاليًا (الموارد البشرية · المخازن والمشتريات) تعرض «قريبًا»
 * بوصف ولا تُخفى.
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

export interface SettingsDomainDef {
  id: SettingsDomainId;
  label: string;
  description: string;
}

/** المجالات التسعة بترتيب العرض — الفارغة تبقى في القائمة بشارة «قريبًا» */
export const SETTINGS_DOMAINS: SettingsDomainDef[] = [
  { id: "general", label: "عام", description: "هوية الشركة والطباعة والعرض" },
  { id: "accounting", label: "المحاسبة", description: "الإعدادات المالية وأساليب الدفع وقواعد الترحيل" },
  { id: "contracts", label: "العقود والمقاولات", description: "عتبات المتابعة والتنبيهات" },
  { id: "hr", label: "الموارد البشرية", description: "الدوام والحضور والإجازات — قريبًا" },
  { id: "inventory", label: "المخازن والمشتريات", description: "المخازن وعروض الأسعار والشراء — قريبًا" },
  { id: "operations", label: "العمليات", description: "جدول الزيارات وإعدادات الميدان" },
  { id: "users", label: "المستخدمون", description: "الأمان وكلمة المرور والصلاحيات" },
  { id: "data", label: "البيانات", description: "النسخ الاحتياطي وإدارة البيانات" },
  { id: "developer", label: "المطور", description: "الشركات وأدوات المطور" },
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
  {
    key: "general.print-options",
    domain: "general",
    section: "الطباعة والعرض",
    title: "خيارات الطباعة والعرض",
    description: "وضع الطباعة الاقتصادي والوضع السريع — غير متاح في نسخة الويب الحالية",
    keywords: ["الطباعة", "العرض", "الاقتصادي", "الوضع السريع", "توفير الحبر"],
    roles: "all",
    kind: "group",
    legacySection: "appearance",
  },

  // ===== المحاسبة =====
  {
    key: "accounting.financial",
    domain: "accounting",
    section: "الإعدادات المالية",
    title: "الإعدادات المالية",
    description: "رسوم البنك وقيمتها وطريقتها وبوابة صرف الباطن والأرصدة الافتتاحية وتاريخها — تُحفظ دفعة واحدة",
    keywords: ["الإعدادات المالية", "رسوم البنك", "الأرصدة الافتتاحية", "بوابة الباطن", "الرصيد", "subPayClientGate"],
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

/**
 * المجالات المرئية للدور بترتيبها:
 *   - مجال له مربعات مرئية ⇒ boxes ممتلئة.
 *   - مجال فارغ أصلًا (الموارد البشرية · المخازن والمشتريات) ⇒ empty=true يظهر للجميع.
 *   - مجال مربعاته كلها محجوبة للدور (مثل المحاسبة للسكرتير) ⇒ لا يظهر — كالقديم حرفيًا.
 */
export function visibleDomains(roles: SettingsRoles): VisibleDomainGroup[] {
  const boxes = visibleBoxes(roles);
  const emptyIds = emptyDomainIds();
  const out: VisibleDomainGroup[] = [];
  for (const domain of SETTINGS_DOMAINS) {
    const domainBoxes = boxes.filter((b) => b.domain === domain.id);
    if (domainBoxes.length > 0) {
      out.push({ domain, boxes: domainBoxes, empty: false });
    } else if (emptyIds.has(domain.id)) {
      out.push({ domain, boxes: [], empty: true });
    }
  }
  return out;
}

/** المجال الافتراضي عند الدخول — أول مجال مرئي له مربعات (كالمكتبي: أول تاب) */
export function defaultDomain(roles: SettingsRoles): SettingsDomainId {
  return visibleDomains(roles).find((g) => g.boxes.length > 0)?.domain.id ?? "general";
}

// ==================== الروابط المباشرة القديمة ====================

/**
 * القيم القديمة لـ section في الشل تظل تعمل وتحوّل للمكان الجديد —
 * المرآة الحرفية لجدول §3 في docs/proposals/settings-s1-map.md.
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
 * تحويل قسم الشل القديم إلى مجال صالح للدور — القسم المجهول أو المجال
 * المرئي بلا مربعات للدور يرجع للمجال الافتراضي بدل فتح مربع محجوب.
 */
export function resolveDomainFromLegacySection(
  section: string | undefined,
  roles: SettingsRoles
): SettingsDomainId {
  if (section) {
    const domain = LEGACY_SECTION_TO_DOMAIN[section];
    if (domain) {
      const group = visibleDomains(roles).find((g) => g.domain.id === domain);
      if (group && group.boxes.length > 0) return domain;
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
 * حدود المطابقة داخل النص الأصلي — للتظليل في الواجهة بلا انزياح فهرسة:
 * يطبع كل حرف أصل ويسجل مداه المطبَّع ثم يعيد [بداية، نهاية) على النص الأصلي،
 * فالتشكيل داخل المطابقة يظلل معه لا يكسرها. بلا مطابقة ⇒ null.
 */
export function matchRange(text: string, query: string): [number, number] | null {
  const q = normalizeArabic(query);
  if (!q) return null;
  const normParts = Array.from(text).map((c) => normalizeArabic(c));
  const haystack = normParts.join("");
  const idx = haystack.indexOf(q);
  if (idx < 0) return null;
  const endIdx = idx + q.length;
  let start = -1;
  let end = -1;
  let pos = 0;
  for (let i = 0; i < normParts.length; i++) {
    const len = normParts[i].length;
    if (len === 0) continue; // حرف ساقط (تشكيل/تطويل)
    if (start === -1 && pos + len > idx) start = i;
    if (pos < endIdx && pos + len > idx) end = i + 1;
    pos += len;
    if (pos >= endIdx) break;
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
 * البحث عبر كل المجالات المرئية للدور — يطابق العنوان والوصف والكلمات المفتاحية
 * بعد التطبيع العربي. غير المطابق يُخفى والمطابق يُظلَّل بمحارفه الأصلية.
 * سلسلة فارغة ⇒ لا نتائج (العرض يعود للتصفح بالمجالات).
 */
export function searchSettingsCatalog(query: string, roles: SettingsRoles): SettingsSearchGroup[] {
  const q = normalizeArabic(query.trim());
  if (!q) return [];
  const groups: SettingsSearchGroup[] = [];
  for (const g of visibleDomains(roles)) {
    const hits: SettingsSearchHit[] = [];
    for (const box of g.boxes) {
      const titleRange = matchRange(box.title, q);
      const descRange = matchRange(box.description, q);
      const matchedKeywords = box.keywords.filter((k) => {
        const nk = normalizeArabic(k);
        return nk.includes(q) || matchRange(k, q) !== null;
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
