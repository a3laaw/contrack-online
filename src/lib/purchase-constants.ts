/**
 * purchase-constants.ts — ثوابت ر4 «الموردون وأوامر الشراء» (docs/purchase-design.md):
 * نقي 100% بلا DB ولا React — تستهلكه مسارات الـAPI والواجهة بنمط quotes-core حرفيًا.
 */

/** حالات أمر الشراء المغلقة الانتقالات (د3) — «مستلم» و«ملغى» نهائيتان */
export const PO_STATUSES = ["مسودة", "مرسل للمورد", "جزئي", "مستلم", "ملغى"] as const;
export type PurchaseOrderStatus = (typeof PO_STATUSES)[number];

/** حالات الأمر المسموح بإنشائه مباشرة (الإنشاء لا يدخل «جزئي/مستلم» أبدًا — الاستلام يرفعها آليًا) */
export const PO_CREATE_STATUSES = ["مسودة", "مرسل للمورد"] as const;

/** خريطة الانتقالات المغلقة (د3) */
export const PO_TRANSITIONS: Record<string, readonly string[]> = {
  "مسودة": ["مرسل للمورد", "ملغى"],
  "مرسل للمورد": ["جزئي", "مستلم", "ملغى"],
  "جزئي": ["مستلم", "ملغى"],
  "مستلم": [],
  "ملغى": [],
};

/** نوع إذن الإدخال الآلي عند الاستلام — دائمًا ائتماني (السداد عبر سند صرف المورد د6) */
export const PO_RECEIVE_ENTRY_SOURCE = "credit";

/** مفاتيح الترقيم الذري (د7) */
export const PO_NUMBER_KEY = "purchase_order:number";
export const PO_NUMBER_PREFIX = "PO";
export const SUPPLIER_NUMBER_KEY = "supplier:number";
export const SUPPLIER_NUMBER_PREFIX = "SUP";

// ==================== جولة 10 R10-1 — طلبات الشراء ====================
/** حالات طلب الشراء المغلقة (R10-1) — «مرفوض» و«مرسّى» و«ملغى» نهائيات */
export const PR_STATUSES = ["مسودة", "مقدّم", "معتمد", "مرفوض", "تمت الترسية", "ملغى"] as const;
export type PurchaseRequestStatus = (typeof PR_STATUSES)[number];

/**
 * خريطة انتقالات طلب الشراء (R10-1):
 *  • مسودة → مقدّم (تقديم) | ملغى (إلغاء بسبب)
 *  • مقدّم → معتمد (اعتماد صريح) | مرفوض (برفض بسبب إلزامي) | ملغى
 *  • معتمد → تمت الترسية (تُضبط آليًا من الترسية R10-4 حصرًا) | ملغى
 *  • الاعتماد/الرفض المكرر مستحيلان بالبنية: الحالة النهائية بلا أهداف (مصفوفة مغلقة)
 */
export const PR_TRANSITIONS: Record<string, readonly string[]> = {
  "مسودة": ["مقدّم", "ملغى"],
  "مقدّم": ["معتمد", "مرفوض", "ملغى"],
  "معتمد": ["تمت الترسية", "ملغى"],
  "مرفوض": [],
  "تمت الترسية": [],
  "ملغى": [],
};

/** الأسباب الإلزامية نصيًا (R10-1) — الرفض والإلغاء بلا سبب مرفوضان */
export const PR_REASON_REQUIRED = "سبب الإلغاء/الرفض إلزامي.";
export const PR_INVALID_STATUS = "حالة طلب الشراء غير صحيحة.";
export const PR_ITEMS_REQUIRED = "يجب إضافة بند واحد على الأقل لطلب الشراء.";
export const PR_NUMBER_KEY = "purchase_request:number";
export const PR_NUMBER_PREFIX = "PR";

export function prAllowedTargets(from: string): readonly string[] {
  return PR_TRANSITIONS[from] ?? [];
}

export function prTransitionAllowed(from: string, to: string): boolean {
  return prAllowedTargets(from).includes(to);
}

export function prTransitionBlockedMessage(from: string, to: string): string {
  return `انتقال حالة طلب الشراء غير مسموح (من ${from} إلى ${to}).`;
}

export function isPurchaseRequestStatus(status: unknown): status is PurchaseRequestStatus {
  return PR_STATUSES.includes(status as PurchaseRequestStatus);
}

/** ألوان شارات طلب الشراء — نفس لوحة حالات PO (مسودة رمادي · مقدّم كهرماني · معتمد أخضر · مرفوض/ملغى خطر · مرسّى أزرق) */
export function prStatusBadgeClass(status: string): string {
  switch (status) {
    case "مسودة":
      return "bg-secondary text-secondary-foreground";
    case "مقدّم":
      return "bg-status-warn-bg text-warn-ink";
    case "معتمد":
      return "bg-status-done-bg text-status-done";
    case "مرفوض":
    case "ملغى":
      return "bg-status-danger-bg text-status-danger";
    case "تمت الترسية":
      return "bg-status-info-bg text-status-info";
    default:
      return PO_STATUS_FALLBACK_CLASS;
  }
}

export const PO_INVALID_STATUS = "حالة أمر الشراء غير صحيحة.";
export const PO_EDIT_ONLY_DRAFT = "التعديل متاح على الأمر في حالة «مسودة» فقط.";
export const PO_DELETE_ONLY_DRAFT = "الحذف متاح على الأمر في حالة «مسودة» فقط.";
export const PO_ITEMS_REQUIRED = "يجب إضافة بند واحد على الأقل لأمر الشراء.";
export const PO_SUPPLIER_REQUIRED = "يجب اختيار المورد.";
export const PO_CANCEL_BLOCKED_RECEIVED =
  "لا يمكن إلغاء الأمر المستلم منه جزئيًا — أكمل الاستلام أو راجع الإدخالات المولدة.";

/** الأهداف المسموحة من حالة — قائمة الواجهة تعرضها حصرًا (نمط قائمة حالة العرض) */
export function poAllowedTargets(from: string): readonly string[] {
  return PO_TRANSITIONS[from] ?? [];
}

export function poTransitionBlockedMessage(from: string, to: string): string {
  return `انتقال حالة أمر الشراء غير مسموح (من ${from} إلى ${to}).`;
}

export function poTransitionAllowed(from: string, to: string): boolean {
  return poAllowedTargets(from).includes(to);
}

export function isPurchaseOrderStatus(status: unknown): status is PurchaseOrderStatus {
  return PO_STATUSES.includes(status as PurchaseOrderStatus);
}

/** ألوان الشارات — لوحة NOVA حصرًا: مسودة رمادي · مرسل للمورد كهرماني · جزئي أزرق ملكي معلوماتي · مستلم رمادي مكتمل · ملغى أحمر خطر */
export const PO_STATUS_FALLBACK_CLASS = "bg-secondary text-secondary-foreground";

export function poStatusBadgeClass(status: string): string {
  switch (status) {
    case "مسودة":
      return "bg-secondary text-secondary-foreground";
    case "مرسل للمورد":
      return "bg-status-warn-bg text-warn-ink";
    case "جزئي":
      return "bg-status-info-bg text-status-info";
    case "مستلم":
      return "bg-status-done-bg text-status-done";
    case "ملغى":
      return "bg-status-danger-bg text-status-danger";
    default:
      return PO_STATUS_FALLBACK_CLASS;
  }
}
