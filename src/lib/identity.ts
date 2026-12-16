/**
 * identity.ts — الصيغة الموحدة (canonical) لهوية التسجيل — قرار المالك 16 ديسمبر:
 *   اسم المستخدم والإيميل والتليفون لا تتكرر على مستوى النظام كله، والمقارنة على الصيغة الموحدة.
 * دوال نقية بلا I/O — تُحسب قبل المقارنة وقبل التخزين (عمود canonical منفصل بجانب النص المعروض،
 * فيبقى العرض كما أدخله المستخدم والمقارنة على الموحد) — اختباراتها: scripts/test-identity-round.ts.
 *
 * قرار التخزين (موثق للمراجعة): تخزين الصيغة الموحدة في عمود مخصص بفهرس فريد جزئي
 * (WHERE NOT NULL) بدل تخزين lowercase في العمود الأصلي — حفاظًا على العرض الأصلي
 * ولأن الفهرس الجزئي هو ما يجعل الصفوف القديمة الفاضية (بلا canonical) خارج المنع.
 */

/** توحيد اسم المستخدم للمقارنة: trim ثم lowercase — العرض يبقى النص الأصلي بعد trim */
export function canonicalUsername(raw: string): string {
  return String(raw || "").trim().toLowerCase();
}

/** توحيد البريد: trim ثم lowercase */
export function canonicalEmail(raw: string): string {
  return String(raw || "").trim().toLowerCase();
}

/**
 * توحيد الهاتف: الأرقام العربية-الهندية (٠-٩ U+0660.. و۰-۹ U+06F0..) تتحول لاتينيًا،
 * ثم يُحذف كل ما ليس رقمًا (يبتلع + و00 والمسافات والشرطات تلقائيًا)،
 * ثم تُعالج البادئات: «00» الدولية ثم البادئة الوطنية 965 (الكويت — بيئة التطبيق) فتعود
 * للصيغة المحلية، وتُحفظ أرقام باقي الدول بأرقامها كما هي — صيغة موحدة واحدة: أرقام فقط.
 */
export function canonicalPhone(raw: string): string {
  let s = String(raw || "").trim();
  // الأرقام العربية-الهندية → لاتيني
  s = s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  s = s.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
  // كل ما ليس رقمًا يُحذف (+ و00 المتبقية تُعالج ضمنيًا مع البادئات أدناه)
  const digits = s.replace(/\D/g, "");
  if (!digits) return "";
  // «00» الدولية ثم «965» الوطنية — 965 + محلي 8 خانات على الأقل حتى نُبقي رقماً محليًا قصيراً محفوظًا
  let d = digits.replace(/^00+/, "");
  if (d.startsWith("965") && d.length > 8) d = d.slice(3);
  return d;
}

/** هل الصيغة الموحدة للهاتف صالحة؟ 6-15 رقمًا (ITU-T E.164 بلا علامة زائد) */
export function isValidCanonicalPhone(canonical: string): boolean {
  return /^\d{6,15}$/.test(canonical);
}

/** تحقق بريد بسيط على الصيغة الموحدة — الإجبارية قرار المالك (كان اختياريًا) */
export function isValidCanonicalEmail(canonical: string): string {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(canonical) ? "" : "البريد الإلكتروني مطلوب وصيغته غير صالحة";
}

/** رسالة فحص الهاتف على الصيغة الموحدة — فارغة = سليم */
export function phoneValidationError(raw: string): string {
  const c = canonicalPhone(raw);
  if (!c) return "رقم الهاتف مطلوب";
  if (!isValidCanonicalPhone(c)) return "رقم الهاتف غير صالح (6-15 رقمًا بعد التوحيد)";
  return "";
}

/**
 * كشف تعارض تفرد قاعدة البيانات (P2002) على أعمدة canonical — تحت التزامن
 * يرفع الفهرس الفريد الخطأ وترجع الرسالة المفهومة بدل سجل مكرر.
 * meta.target قد يأتي باسم العمود snake_case أو اسم الحقل camelCase أو اسم الفهرس — يُطبَّع أولاً.
 * تصحيح المالك: تعارض فهارس جدول الطلبات (الجزئية على المعلق) يعني حجزًا بطلب قيد المراجعة
 * حصرًا — فالرسالة تبقى دقيقة ولا تُلزم «مستخدم مسبقًا في النظام» وهي خاطئة عن المعلق.
 */
export function uniquenessConflictMessage(e: unknown): string | null {
  const err = e as { code?: string; message?: string; meta?: { target?: string[] } };
  if (err?.code !== "P2002") return null;
  const raw = (err.meta?.target || []).join(",") + "," + String(err.message ?? "");
  const t = raw.replace(/[_\s]/g, "").toLowerCase();
  if (t.includes("registrationrequests")) {
    // الفهارس الجزئية على جدول الطلبات تحمي المعلق حصرًا — التعارض من طلب قيد المراجعة
    if (t.includes("requestedusernamecanonical") || t.includes("username"))
      return "اسم المستخدم محجوز لطلب قيد المراجعة — عدّله ثم أعد المحاولة";
    if (t.includes("emailcanonical") || t.includes("email"))
      return "البريد الإلكتروني محجوز لطلب قيد المراجعة";
    if (t.includes("phonecanonical") || t.includes("phone"))
      return "رقم الهاتف محجوز لطلب قيد المراجعة";
    return "القيمة محجوزة لطلب قيد المراجعة";
  }
  if (t.includes("requestedusernamecanonical") || t.includes("usernamecanonical") || t.includes("username"))
    return "اسم المستخدم محجوز الآن — عدّله ثم أعد المحاولة";
  if (t.includes("emailcanonical") || t.includes("email")) return "البريد الإلكتروني مستخدم مسبقًا في النظام";
  if (t.includes("phonecanonical") || t.includes("phone")) return "رقم الهاتف مستخدم مسبقًا في النظام";
  return "قيمة مكررة — القيمة نفسها مستخدمة مسبقًا في النظام";
}

/**
 * رسالة تعارض حجز الطلب المعلق — تصحيح المالك: أي P2002 عند إدراج طلب تسجيل =
 * تعارض على فهارس المعلق الجزئية حصرًا (فهارس الجدول بشرط status='pending')،
 * بينما Prisma يُبلغ اسم العمود فقط بلا اسم الجدول — فالسياق هنا هو المُميِّز
 * والرسالة تبقى دقيقة «محجوز لطلب قيد المراجعة» لا «مستخدم مسبقًا في النظام».
 */
export function pendingRequestConflictMessage(e: unknown): string | null {
  const err = e as { code?: string; message?: string; meta?: { target?: string[] } };
  if (err?.code !== "P2002") return null;
  const t = ((err.meta?.target || []).join(",") + "," + String(err.message ?? ""))
    .replace(/[_\s]/g, "")
    .toLowerCase();
  if (t.includes("requestedusernamecanonical") || t.includes("username"))
    return "اسم المستخدم محجوز لطلب قيد المراجعة — عدّله ثم أعد المحاولة";
  if (t.includes("emailcanonical") || t.includes("email"))
    return "البريد الإلكتروني محجوز لطلب قيد المراجعة";
  if (t.includes("phonecanonical") || t.includes("phone"))
    return "رقم الهاتف محجوز لطلب قيد المراجعة";
  return "القيمة محجوزة لطلب قيد المراجعة";
}
