/**
 * modules-catalog.ts — كتالوج الموديولات (الأنشطة) — نقي 100% بلا DB ولا React:
 * • مصدر واحد للحقيقة تستهلكه الواجهة (بطاقات /join، لوحة المطور، فلترة الشل) والخادم (تحقق وبذر)
 * • core = عمود النظام (المحاسبة والخزينة): مشمول دائمًا مع أي نشاط ولا يُوقف أبدًا
 * • available=false ⇒ «قريبًا»: يظهر في البوابة واللوحة لكن تفعيله ممنوع حتى جاهزيته
 * • navModules = تبويبات الشل التي يملكها الموديول (تُخفى دفعة واحدة عند إيقافه)
 */

export interface ModuleDef {
  code: string;
  name: string;
  /** مفتاح أيقونة lucide — تُترجم في طبقة الواجهة (الكتالوج نقي بلا مكتبات) */
  icon: string;
  desc: string;
  /** false = قريبًا — لا يُفعَّل بعد */
  available: boolean;
  /** عمود النظام — مشمول دائمًا ولا يُوقف */
  core: boolean;
  /** تبويبات الشل المملوكة لهذا الموديول (ModuleId في nav-structure) */
  navModules: string[];
}

export const MODULE_CATALOG: ModuleDef[] = [
  {
    code: "accounting",
    name: "المحاسبة والخزينة",
    icon: "wallet",
    desc: "السندات والأستاذ والقوائم المالية والفواتير والتسوية — عمود النظام المشترك",
    available: true,
    core: true,
    // «refs» القوائم المرجعية (الجلسة 11) — مرجعيات مشتركة تخدم كل الأنشطة فتسير مع عمود النظام
    // «clients» وحدة العملاء في التنقل العادي (جولة الأساس — رجوع): إدارة العملاء وكشف
    //    حسابهم من الأساس المشترك لكل شركة حتى «الأساس فقط» — فالذمم والأرصدة ليست ملك مقاولات حصرًا
    // بند الدفعة 1 — وحدة التقارير من الأساس: مركز التقارير يستضيف تقارير الخزينة والمحاسبة
    // والعملاء (أرصدة/كشوف/أعمار) وهي محتوى أساسًا لا مقاولات حصرًا — كانت شركة «الأساس فقط»
    // تفقد الشاشة كلها رغم صلاحيات تقاريرها («الصلاحية وحدها ليست دليل ظهور الشاشة»).
    // تقارير المقاولات التشغيلية تظل محمية بمفاتيح صلاحياتها داخل الشاشة نفسها.
    navModules: ["accounting", "settings", "refs", "clients", "reports"],
  },
  {
    code: "contracting",
    name: "المقاولات",
    icon: "hardhat",
    desc: "العملاء والعقود وعروض الأسعار والباطن والمتابعة والزيارات والتقارير التشغيلية",
    available: true,
    core: false,
    // «qc» وحدة العقود وعروض الأسعار المستقلة (قرار المالك) — تُفتح تلقائيًا مع المقاولات
    navModules: ["qc", "clients", "projects", "subs", "reports"],
  },
  {
    code: "consulting",
    name: "الاستشارات الهندسية",
    icon: "compass",
    desc: "نشاط مستقل لا للمقاولات (قرار المالك): المشاريع الاستشارية بأتعابها للعملاء، الفريق الهندسي بتخصصاتهم وتراخيصهم، إسنادهم للمشاريع أو العقود، ساعاتهم، وإجازاتهم",
    available: true,
    core: false,
    navModules: ["consulting"],
  },
  {
    // HR-1 — الموارد البشرية (docs/hr-module-design.md): يُضاف لأي نشاط — الموظف الموحد يخدم الجميع
    code: "hr",
    name: "الموارد البشرية",
    icon: "users",
    desc: "الموظفون بأنواعهم ورواتبهم، الحضور اليدوي، الإجازات بالامتثال الكويتي، مسير الرواتب المرتبط بالخزينة، وسلف الموظفين",
    available: true,
    core: false,
    navModules: ["hr"],
  },
  {
    // المخازن (docs/warehouses-design.md) — أصناف ومستودعات وأذون إدخال/صرف/تحويل/جرد وربط المواد بالعقود
    code: "warehouses",
    name: "المخازن",
    icon: "package",
    desc: "الأصناف والمستودعات وأذون الإدخال والصرف والجرد وربط المواد بالعقود",
    available: true,
    core: false,
    navModules: ["warehouses"],
  },
  {
    // المبيعات (docs/sales-design.md) — نقاط البيع بمعاملة واحدة؛
    // قرار المالك: عروض الأسعار انتقلت إلى وحدة qc المستقلة فتسير مع المبيعات كي لا تفقدها شركة المبيعات وحدها
    code: "sales",
    name: "المبيعات",
    icon: "store",
    desc: "نقاط البيع السريع بفاتورة وسند وإذن صرف آلي بمعاملة واحدة — وعروض الأسعار في وحدة العقود وعروض الأسعار",
    available: true,
    core: false,
    navModules: ["qc", "sales"],
  },
  {
    // الصيانة والتشغيل (docs/maintenance-design.md) — عقود الصيانة بنوع موسوم وأوامر عمل MO وجدول وقائي مولِّد
    code: "maintenance",
    name: "الصيانة والتشغيل",
    icon: "wrench",
    desc: "عقود الصيانة الدورية بنوع موسوم، أوامر العمل بموادّها عبر المخازن وفوترتها بمحرك الفواتير، والجدول الوقائي المولّد",
    available: true,
    core: false,
    navModules: ["maintenance"],
  },
  {
    // ر3 — فرص البيع (docs/opportunities-design.md — اعتماد المالك «كليهما معًا»):
    // موديول مستقل لا يُقترح آليًا من Onboarding (د1) — التفعيل يدوي من الإعدادات حصرًا
    code: "crm",
    name: "فرص البيع",
    icon: "target",
    desc: "خط أنابيب الفرص التجارية قبل التسعير (جديدة ← مؤهَّلة ← عُرض عليها ← مقبولة/مفقودة) — إصدار عرض السعر من الفرصة عبر معالج العروض القائم ومزامنة آلية عند القبول والرفض",
    available: true,
    core: false,
    navModules: ["opportunities"],
  },
  {
    // ر4 — الموردون وأوامر الشراء (docs/purchase-design.md — اعتماد المالك «كليهما معًا»):
    // صفر محركات جديدة — الاستلام يولّد إذن إدخال آليًا عبر دالة المخازن، والسداد سند صرف مورد
    code: "purchase",
    name: "الشراء",
    icon: "shopping-cart",
    desc: "الموردون وأوامر شراء المواد — استلام جزئي أو كلي يولّد إذن إدخال آليًا بلقطة سعر الأمر، وسداد بسند صرف مورد، وطباعة الأمر PDF",
    available: true,
    core: false,
    navModules: ["purchase"],
  },
];

/** كود موديول الأساس (المحاسبة) — مشمول دائمًا حتى بلا صفوف company_modules */
export const CORE_MODULE_CODE = "accounting";

/**
 * تسمية الاختيار الصريح «الأساس فقط» — شركة تختار عمود النظام وحده بلا أنشطة إضافية.
 * (تصحيح جولة التطابق) التمييز عن الطرق القديمة صار مخزنًا لا مشتقًا: الاختيار الصريح
 * يُخزَّن بالرمز المحجوز BASE_ONLY_CODE أدناه، أما غياب الحقل أو "[]" فهو الطلب القديم
 * بلا خطة ⇒ مقاولات افتراضيًا كما كان — ولا يُخلّ أحدهما بالآخر.
 */
export const BASE_ONLY_LABEL = "الأساس فقط";

/** الرمز المحجوز المخزَّن في عمود modules عند الاختيار الصريح «الأساس فقط» —
 *  مميز عن افتراضي الطلبات القديمة "[]" (بلا تعديل مخطط ولا بيانات قديمة).
 *  لا يظهر للواجهة إطلاقًا: parseRequestModules تعيده [] والشاشات تقرأ عبرها،
 *  وseedCompanyModules كان سيتجاهله فحسب — لكن المسارين لا يمرران به خامًا أصلًا. */
export const BASE_ONLY_CODE = "base_only";

export function moduleByCode(code: string): ModuleDef | undefined {
  return MODULE_CATALOG.find((m) => m.code === code);
}

/** الموديولات المتاحة للاختيار (بلا core — فهو مشمول تلقائيًا، وبلا «قريبًا») */
export function selectableModules(): ModuleDef[] {
  return MODULE_CATALOG.filter((m) => m.available && !m.core);
}

/** تنظيف قائمة أكواد مختارة من عميل (طلب انضمام/إنشاء يدوي): يصحح ويستبعد ويعيد خطأ واضح.
 *  تمييز جولة الأساس (بلا تغيير الطرق القديمة):
 *  • codes == null (غياب الحقل كليًا) ⇒ طلب قديم ما قبل الكتالوج — افتراضي مقاولات كما كان حرفيًا.
 *  • codes = [] صريحة (أو ["accounting"] وحدها) ⇒ «الأساس فقط» اختيار واعٍ — صالح بلا أنشطة إضافية. */
export function validateModuleSelection(
  codes: unknown
): { ok: true; codes: string[] } | { ok: false; error: string } {
  // غياب الاختيار = افتراضي مقاولات (توافق مع الطرق القديمة)
  if (codes == null) return { ok: true, codes: ["contracting"] };
  if (!Array.isArray(codes)) return { ok: false, error: "قائمة الأنشطة غير صالحة" };
  const clean: string[] = [];
  for (const c of codes) {
    const def = moduleByCode(String(c));
    if (!def) return { ok: false, error: `نشاط غير معروف: ${String(c)}` };
    if (def.core) continue; // الكور مشمول تلقائيًا — يُتجاهل إن أُرسل
    if (!def.available) return { ok: false, error: `نشاط «${def.name}» غير متاح بعد — قريبًا` };
    if (!clean.includes(def.code)) clean.push(def.code);
  }
  // قائمة صريحة بلا أنشطة إضافية = «الأساس فقط» — اختيار صالح لا يُرفض (والكور مشمول دائمًا)
  return { ok: true, codes: clean };
}

/** تسمية عربية لقائمة أكواد (تُخزن في حقل activity للعرض والتوافق):
 * قائمة فارغة صريحة = «الأساس فقط» (اختيار واعٍ لعمود النظام وحده — جولة الأساس)،
 * والقوائم المعروفة تُسمّى بأسمائها، والسقوط النهائي يبقى «مقاولات» للطرق القديمة. */
export function moduleSelectionLabel(codes: string[]): string {
  if (codes.length === 0) return BASE_ONLY_LABEL;
  const names = codes
    .map((c) => moduleByCode(c)?.name)
    .filter((n): n is string => !!n);
  return names.join(" + ") || "مقاولات";
}

/**
 * تبويبات الشل المسموحة لأكواد مفعّلة:
 * - null ⇒ الكل (مطور، أو جلسة قديمة بلا معلومة موديولات — قاعدة «لا تحذف ميزة قائمة بلا دليل»)
 * - غير ذلك: core دائمًا مشمول + ما يملكه كل كود فعّال ومتاح في الكتالوج
 */
export function navModulesFor(enabledCodes: string[] | null | undefined): Set<string> | null {
  if (enabledCodes == null) return null;
  const allowed = new Set<string>(moduleByCode(CORE_MODULE_CODE)!.navModules);
  for (const c of enabledCodes) {
    const def = moduleByCode(c);
    if (def && def.available) for (const nav of def.navModules) allowed.add(nav);
  }
  return allowed;
}
