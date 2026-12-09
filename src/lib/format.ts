/** تنسيق المبالغ بالدينار الكويتي — 3 خانات عشرية */
export function formatKWD(n: number | string | null | undefined): string {
  const v = Number(n || 0);
  return v.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function fmtDate(s: string | null | undefined): string {
  if (!s) return "—";
  return s.slice(0, 10);
}

export function fmtDateTime(s: string | null | undefined): string {
  if (!s) return "—";
  return s.slice(0, 16).replace("T", " ");
}

const STATUS_STYLES: Record<string, string> = {
  // ===== جدول الحالات المعتمد — قيمه من الهوية الجديدة (docs/color-audit.md §6):
  // مكتمل/منفّذ/مُرحَّل ⇒ أخضر النجاح الناعم (خلفية 12% + نص غامق)
  // قيد التنفيذ/بانتظار ⇒ أزرق معلوماتي ناعم (#0678B4 على #E1F3FC)
  // تحذير/مسودة/متبقٍ ⇒ أصفر/كهرماني ناعم (#B45309 على #FFF9E5)
  // متأخر/خطر ⇒ أحمر الخطر (#8C1D18 على #F1E4E3 — ملاحظة المالك: تعميق لون الخطر)
  // عقد
  "نشط": "bg-status-info-bg text-status-info",
  "مسودة": "bg-status-warn-bg text-status-warn",
  "تحت المراجعة": "bg-status-info-bg text-status-info",
  "معتمد": "bg-status-done-bg text-status-done",
  "متوقف": "bg-status-warn-bg text-status-warn",
  "منتهي": "bg-status-done-bg text-status-done",
  "مغلق": "bg-status-done-bg text-status-done",
  "ملغى": "bg-status-danger-bg text-status-danger",
  "معتمد (سند)": "bg-status-done-bg text-status-done",
  "مُرحَّل": "bg-status-done-bg text-status-done",
  "مكتمل": "bg-status-done-bg text-status-done",
  "منفّذ": "bg-status-done-bg text-status-done",
  // مطالبات
  registered: "bg-status-info-bg text-status-info",
  in_review: "bg-status-info-bg text-status-info",
  approved: "bg-status-done-bg text-status-done",
  refused: "bg-status-danger-bg text-status-danger",
  collected: "bg-status-done-bg text-status-done",
  paid: "bg-status-done-bg text-status-done",
  cancelled: "bg-status-danger-bg text-status-danger",
  postponed: "bg-status-warn-bg text-status-warn",
  partial: "bg-status-warn-bg text-status-warn",
  overdue: "bg-status-danger-bg text-status-danger",
  due: "bg-status-warn-bg text-status-warn",
  upcoming: "bg-status-info-bg text-status-info",
  awaiting_stage: "bg-status-info-bg text-status-info",
  skipped: "bg-status-done-bg text-status-done",
  // تعليقات
  "مفتوح": "bg-status-info-bg text-status-info",
  "تم": "bg-status-done-bg text-status-done",
  "مؤجل": "bg-status-warn-bg text-status-warn",
  // مهام
  "عاجل": "bg-status-danger-bg text-status-danger",
  "متأخر": "bg-status-danger-bg text-status-danger",
  "قيد التنفيذ": "bg-status-info-bg text-status-info",
  "بانتظار": "bg-status-info-bg text-status-info",
  "متبقٍ": "bg-status-warn-bg text-status-warn",
};

/** الحالات المكتملة — تُعرض بعلامة ✓ داخل الشارة (جدول الحالات: أخضر النجاح مع ✓) */
export const DONE_STATUSES = new Set([
  "مكتمل", "منفّذ", "مُرحَّل", "منتهي", "مغلق", "معتمد", "معتمد (سند)",
  "تم", "approved", "collected", "paid", "done",
]);

export function statusBadgeClass(status: string): string {
  return STATUS_STYLES[status] || "bg-secondary text-secondary-foreground";
}

export const CLAIM_STATUS_LABEL: Record<string, string> = {
  registered: "مسجلة",
  sent: "مُرسلة",
  in_review: "تحت المراجعة",
  approved: "معتمدة",
  refused: "مرفوضة",
  collected: "مُحصّلة",
  paid: "مدفوعة",
  postponed: "مؤجلة",
  cancelled: "ملغاة",
  archived: "مؤرشفة",
};

export const CLAIM_NEXT: Record<string, { label: string; next: string }[]> = {
  out: [
    { label: "إرسال للعميل", next: "sent" },
    { label: "اعتماد", next: "approved" },
    { label: "تحصيل", next: "collected" },
  ],
  in: [
    { label: "إحالة للمراجعة", next: "in_review" },
    { label: "اعتماد", next: "approved" },
    { label: "دفع", next: "paid" },
  ],
};

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  paid: "مدفوعة",
  partial: "جزئية",
  overdue: "متأخرة",
  due: "مستحقة",
  upcoming: "قادمة",
  awaiting_stage: "بانتظار المرحلة",
  skipped: "متخطاة",
  advance: "دفعة مقدمة",
};

/** طرق الدفع الافتراضية (كقائمة المكتب — تُستخدم في حوارات السندات) */
export const PAYMENT_METHODS = ["نقدًا", "تحويل بنكي", "KNET", "شيك", "أخرى"] as const;

const VOUCHER_TYPE_LABEL: Record<string, string> = {
  payment: "سند صرف",
  receipt: "سند قبض",
  transfer: "سند تحويل",
  custody_return: "إرجاع عهدة",
  salary_deduction: "خصم راتب",
};

/** تسمية عربية لنوع السند */
export function voucherTypeLabel(vtype: string): string {
  return VOUCHER_TYPE_LABEL[vtype] ?? vtype;
}

/** اسم بديل متوافق مع حوارات الطباعة */
export const formatDate = fmtDate;

/** تاريخ اليوم المحلي بصيغة YYYY-MM-DD (آمن للعميل — بدون انزياح UTC) */
export function todayStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** (م6-ج) عرض وقت آسيا/الكويت الموحّد — كل اللوحات والسجلات تقرأ ISO خادميًا (UTC)
 *  وتعرضه بتوقيت الكويت بدل slice(0,16) الخام. الصيغة YYYY-MM-DD HH:MM */
export function fmtKwDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuwait",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .format(d)
    .replace(",", "");
}

/** (جولة 4 — P1-4) تاريخ اليوم بتوقيت آسيا/الكويت بصيغة YYYY-MM-DD —
 *  تواريخ القيود الآلية (اعتماد المسير ونظيره) لا تقرأ ساعة الخادم UTC
 *  فتخطئ التاريخ بعد منتصف الليل بالكويت (فارق 3 ساعات). */
export function kwTodayStr(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuwait" }).format(new Date());
}

// ==================== جولة 12A-1 — توحيد دوال التنسيق (الإضافات فقط — بلا مساس بالموجود) ====================

/** رقم بأرقام لاتينية وفواصل آلاف حتى 3 خانات — توحيد المرآة الثلاثية المتطابقة
 *  (MaintenanceView/WarehousesView/HRView بنفس الوسيطات حرفيًا) */
const KW_NUM_FMT = new Intl.NumberFormat("ar-KW-u-nu-latn", { maximumFractionDigits: 3 });

export function fmtNum(n: number): string {
  return KW_NUM_FMT.format(Number.isFinite(n) ? n : 0);
}

/** مبلغ «1,234.5 د.ك» — توحيد المرآة الثلاثية المتطابقة (مرآة fmtNum أعلاه) */
export function fmtMoney(n: number): string {
  return `${fmtNum(n)} د.ك`;
}

/** منسق الكميات — حتى 3 خانات وإزالة الأصفار الزائدة (0.500 ⇒ «0.5») — توحيد التعريفين
 *  المتطابقين في warehouses-constants/sales-constants (بلا فواصل آلاف — كميات) */
export function fmtQty(n: number): string {
  const v = round3(n);
  if (Object.is(v, -0)) return "0";
  return String(v);
}

/** تاريخ قصير بلا قرن «26-02-28» — توحيد التعريفين المتطابقين
 *  (ScheduleSection/ScheduleImportDialog) — مختلف عمدًا عن fmtDate (بلا قرن) */
export function fmtDateYY(s: string): string {
  return s ? s.slice(2) : "—";
}

/** تاريخ ووقت بتوقيت بيئة العرض «YYYY-MM-DD HH:MM» — توحيد التعريفين المتطابقين
 *  في e-sign (SignPageView/ContractSignSection) — مختلف عمدًا عن fmtDateTime الخام
 *  (slice على نص ISO بلا تحويل توقيت): هنا مكوّنات التاريخ المحلية بيئة التشغيل */
export function fmtLocalDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** مبلغ منسق ملحقًا برمز العملة — توحيد تعريفات money الثلاثة المتطابقة
 *  (ContractDetailView ×2 وcontracts/[id]/pay-export) */
export function moneyWithCurrency(n: number | string | null | undefined, cur: string): string {
  return `${formatKWD(n)} ${cur}`;
}
