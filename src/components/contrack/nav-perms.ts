/**
 * منطق الصلاحيات النقي للتنقل (بلا React ولا "use client") — المرحلة 9 / بند 5:
 * مواءمة حرفية مع المكتبي contrack_v9.15.18 (قراءة فقط):
 *   • auth_service.py:485-501 has_permission:
 *       المدير/المطور → دائمًا نعم · المفاتيح غير المعروفة لا تقيّد شيئًا ·
 *       السكرتير → تخصيصه المحفوظ وإلا افتراضيات دوره.
 *   • main_window.py:616-632 PAGE_PERMS · :782-828 بناء الشل المشروط بhas_permission ·
 *     :1961-1988 حرس _navigate برسالة «هذه الشاشة غير متاحة لحسابك.» الحرفية.
 * شكل خريطة الصلاحيات الواصلة من /api/auth/me (permsForUser): كل مفاتيح الكتالوج
 * موجودة فيها (المسموح=true والممنوع=false) — فالمفتاح المفقود = مجهول لا يقيّد.
 */
import type { NavChild, NavModule } from "./nav-structure";
import type { ViewName } from "./contrack-types";
import { navModulesFor } from "@/lib/modules-catalog";

/** رسالة حرس التنقل — حرفية المكتبي style.toast في _navigate (main_window.py:1966/1987) */
export const NAVIGATE_DENIED_MSG = "هذه الشاشة غير متاحة لحسابك.";

/** خريطة صلاحيات المستخدم كما تعيدها /api/auth/me (null = لم تُحمّل بعد ⇒ السماح منعًا للوميض) */
export type PermsMap = Record<string, boolean> | null | undefined;

/**
 * قاعدة has_permission: الدور أولًا (المدير/المطور دائمًا) ثم الخريطة
 * (الممنوع صراحةً = false فقط يُرفض) والمفتاح المجهول/الخريطة غير المحمّلة لا يقيّدان.
 */
export function permAllows(perms: PermsMap, key: string, isManager = false): boolean {
  if (isManager) return true;
  if (!perms) return true;
  return perms[key] !== false;
}

/** مدخلات باب البند — الأربعة نفسها التي يفلتر بها AppShell (adminOnly ثم developerOnly ثم الميزة ثم الصلاحية) */
export interface ChildGateInput {
  adminOnly?: boolean;
  /** يظهر للمطور حصرًا (is_developer) — الجلسة 14: بندا «الشركات» و«أدوات المطور» في الشل */
  developerOnly?: boolean;
  flag?: string;
  perm?: string;
}

export interface ChildGate {
  isAdmin: boolean;
  isDeveloper?: boolean;
  flagOn: (f: string) => boolean;
  permOn: (k: string) => boolean;
}

/** مرآة فلتر الشل لبند واحد — بنفس ترتيب شروط visibleChildren المكتبية */
export function isChildVisible(child: ChildGateInput, gate: ChildGate): boolean {
  if (child.adminOnly && !gate.isAdmin) return false;
  if (child.developerOnly && !gate.isDeveloper) return false;
  if (child.flag && !gate.flagOn(child.flag)) return false;
  if (child.perm && !gate.permOn(child.perm)) return false;
  return true;
}

/** بنود وحدة معروصة بالصلاحيات والمزايا — نُقل من AppShell لنقية قابلة للاختبار (نفس السلوك).
 *  isDeveloper اختياري يفترض غيابه — بند developerOnly يُخفى عن غير المطور دائمًا. */
export function visibleChildren(
  module: NavModule,
  isAdmin: boolean,
  flagOn: (f: string) => boolean,
  permOn: (k: string) => boolean,
  isDeveloper = false
): NavChild[] {
  return module.children.filter((c) =>
    isChildVisible(c, { isAdmin, isDeveloper, flagOn, permOn })
  );
}

/**
 * باب فتح الشاشة مباشرة من مسارات جانبية (بحث شامل/رجوع/فتح كشف من عقد/ملف عميل)
 * — كحرس _navigate المكتبي. مرآة PAGE_PERMS مع انحرافات الويب الموثقة:
 *   screen_custody بديل حالة screen_payments المكتبية للعُهد/السلف ·
 *   screen_other_company بديل screen_gateway لتسديدات الشركة الأخرى ·
 *   الرئيسية (dashboard) بلا باب كالمكتبي (nav_tree[0] بلا شرط) ·
 *   الميزات (flag) لا تمنع فتح الشاشة في المكتبي — تخفي الزر فقط.
 */
export const VIEW_PERMS: Partial<Record<ViewName, string>> = {
  due: "screen_customers",
  customers: "screen_customers",
  "customer-file": "screen_customers",
  // وحدة «العقود وعروض الأسعار» المستقلة (قرار المالك) — قسم العروض بنفس باب العقود
  // (GET /api/quotes يحرس بشاشة العملاء — المرآة المكتبية نفسها)
  "quotes-contracts": "screen_customers",
  contracts: "screen_customers",
  // لوحة «أين وصلنا» — ربط العقود بمراحل العمل (قرار المالك 2026-11) — باب شاشة العقود نفسه
  "contract-progress": "screen_customers",
  "contract-groups": "screen_customers",
  // الشاشة الموحدة «المراحل والدفعات» — قرار المالك 2026-11: انتقلت إلى القوائم المرجعية
  // (adminOnly) — باب الفتح المباشر يبقى بمفتاح شاشة العقود لغير المدراء من مسارات جانبية
  "stage-payments": "screen_customers",
  forms: "screen_forms",
  contract: "screen_customers",
  comments: "screen_customers",
  tasks: "screen_tasks",
  visits: "screen_visits",
  followup: "screen_followup",
  subcontractors: "screen_subcontractors",
  projects: "screen_projects",
  consulting: "screen_consulting",
  hr: "screen_hr",
  warehouses: "screen_warehouses",
  sales: "screen_sales",
  maintenance: "screen_maintenance",
  // ر3 — فرص البيع + ر4 — الشراء (docs/opportunities-design.md د1 · docs/purchase-design.md د1)
  opportunities: "screen_opportunities",
  purchase: "screen_purchase",
  vouchers: "screen_vouchers",
  statement: "screen_statement",
  custody: "screen_custody",
  advances: "screen_custody",
  gateway: "screen_gateway",
  "other-company": "screen_other_company",
  claims: "screen_claims",
  invoices: "screen_invoices",
  "chart-of-accounts": "screen_chart_of_accounts",
  "journal-entries": "screen_journal_entries",
  ledger: "screen_ledger",
  "fiscal-close": "screen_fiscal_close",
  "financial-statements": "screen_financial_statements",
  "bank-recon": "screen_bank_recon",
  "zakat-xbrl": "screen_zakat_xbrl",
  reports: "screen_reports",
  "reports-home": "screen_reports",
  settings: "screen_settings",
  // القوائم المرجعية (الجلسة 11) — باب فتح مباشر بنفس مفتاح بند القائمة الجانبية
  "ref-lists": "screen_ref_lists",
};

/** هل يفتح هذا المستخدم هذا الـview؟ — users/data-mgmt إدارة ويبية للمدير/المطور فقط،
 *  وdev-console لوحة المطور للمطور حصرًا (Task 98) */
export function canOpenView(
  view: ViewName,
  gate: { isAdmin: boolean; isDeveloper?: boolean; permOn: (k: string) => boolean }
): boolean {
  if (view === "dev-console") return !!gate.isDeveloper;
  if (view === "users" || view === "data-mgmt" || view === "numbering-sequences" || view === "annual-obligations") return gate.isAdmin;
  const key = VIEW_PERMS[view];
  if (!key) return true; // الرئيسية بلا باب كالمكتبي
  return gate.permOn(key);
}

/**
 * جولة الأساس — دور «القراءة فقط» (حزمة المراجع):
 * مدير/مطور لا يقرآن أبدًا، وخريطة الصلاحيات المحمّلة كاملةً تعبر عن «قراءة فقط»
 * حين لا يملك المستخدم أي مفتاح إجراء فعّال (action_* = true) — فحزمة المراجع
 * شاشات وتقارير بلا إجراءات، والمفتاح المجهول/الخريطة غير المحمّلة لا تقيّدان
 * (نفس قاعدة permAllows) فلا يُحجب شيء قبل اكتمال التحميل.
 */
export function isReadOnlyPerms(perms: PermsMap, isManager = false): boolean {
  if (isManager) return false;
  if (!perms) return false;
  return !Object.keys(perms).some((k) => k.startsWith("action_") && perms[k] === true);
}

/**
 * جولة الأساس — من يستطيع إضافة عميل؟
 * المدير/المطور دائمًا، ومن يملك صلاحية إنشاء المستندات المالية (حزمة المحاسب
 * action_add_voucher) — أما «القراءة فقط» (المراجع) فلا يضيف ولا يعدل.
 * مبنية فوق isReadOnlyPerms وتشترك معها في القاعدة نفسها.
 */
export function canAddCustomerPerms(perms: PermsMap, isManager = false): boolean {
  if (isManager) return true;
  if (!perms) return false;
  return perms["action_add_voucher"] === true;
}

/**
 * جولة الهوية/الصلاحيات (بند ب) — من يكتب في المحاسبة عمومًا (دليل حسابات/قيد يدوي/
 * سند جديد/فاتورة جديدة)؟ المدير/المطور دائمًا، ومن يملك صلاحية إنشاء المستندات
 * المالية (action_add_voucher — حزمة المحاسب) — والمراجع (القراءة فقط) لا.
 * مبنية فوق نمط canAddCustomerPerms نفسه.
 */
export function canWriteAccountingPerms(perms: PermsMap, isManager = false): boolean {
  if (isManager) return true;
  if (!perms) return false;
  return perms["action_add_voucher"] === true;
}

/** من يعكس/يلغي المستندات المالية؟ صلاحية الإلغاء صراحةً (action_cancel_voucher) — المراجع لا */
export function canCancelAccountingPerms(perms: PermsMap, isManager = false): boolean {
  if (isManager) return true;
  if (!perms) return false;
  return perms["action_cancel_voucher"] === true;
}

/** من يطبع/يصدّر كشف الحساب؟ (action_print_statement — معرف بالكتالوج وكان بلا استخدام) */
export function canPrintStatementPerms(perms: PermsMap, isManager = false): boolean {
  if (isManager) return true;
  if (!perms) return false;
  return perms["action_print_statement"] === true;
}

/**
 * جولة الهوية/الصلاحيات (بند ج) — هل وحدة المقاولات مفعّلة للشركة؟
 * user.modules تأتي من الجلسة (/api/auth/me عبر enabledModuleCodes): null = المطور
 * أو جلسة قديمة بلا خطة ⇒ يرى كل شيء (نفس قاعدة navModulesFor)، وإلا يلزم الكود صراحةً.
 */
export function contractingEnabledPerms(userModules: string[] | null | undefined): boolean {
  if (userModules == null) return true;
  return userModules.includes("contracting");
}

/** هل وحدة المشاريع مفعّلة؟ — projects ليست كود موديول بل navModule تابعًا لوحدة
 *  المقاولات في الكتالوج، فيُحكم بنفس منطق فلترة قائمة التطبيقات: navModulesFor(modules) */
export function projectsEnabledPerms(userModules: string[] | null | undefined): boolean {
  if (userModules == null) return true;
  return navModulesFor(userModules)?.has("projects") === true;
}
