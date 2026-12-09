/**
 * cheque-constants.ts — ثوابت جولة 12 «دورة حياة الشيك» (12-1):
 * نقي 100% بلا DB ولا React ولا server-only — على نمط purchase-constants حرفيًا.
 * الحالات العربية حرفيات مخزنة كما هي — لا اشتقاق ولا دمج بين وحدات الحالة.
 */

// ==================== الحالات ====================

/** استلام شيك عميل — الحالة الابتدائية لسند القبض بطريقة «شيك» */
export const CHEQUE_UNDER_COLLECTION = "تحت التحصيل";
/** إيداع الشيك لدى البنك للتحصيل — انتقال حالي بلا قيد (الحركة عند التحصيل/الارتجاع) */
export const CHEQUE_DEPOSITED = "مودَع";
/** تحصّلت قيمة الشيك فعليًا في البنك */
export const CHEQUE_COLLECTED = "محصَّل";
/** صرف شيك لطرف — الحالة الابتدائية لسند الصرف بطريقة «شيك» */
export const CHEQUE_ISSUED = "صادر";
/** صُرف الشيك من البنك فعليًا */
export const CHEQUE_SPENT = "مصروف";
/** ارتجع الشيك (بلا كفاية رصيد أو لأي سبب) */
export const CHEQUE_RETURNED = "مرتجع";
/** ملغى مع إلغاء السند المرتبط — نهائي */
export const CHEQUE_CANCELLED = "ملغى";

export const CHEQUE_RECEIPT_STATUSES = [
  CHEQUE_UNDER_COLLECTION,
  CHEQUE_DEPOSITED,
  CHEQUE_COLLECTED,
  CHEQUE_RETURNED,
  CHEQUE_CANCELLED,
] as const;

export const CHEQUE_PAYMENT_STATUSES = [
  CHEQUE_ISSUED,
  CHEQUE_SPENT,
  CHEQUE_CANCELLED,
] as const;

export const CHEQUE_DIRECTIONS = ["receipt", "payment"] as const;
export type ChequeDirection = (typeof CHEQUE_DIRECTIONS)[number];

/** الحالات المالية المستقرّة — تمنع إلغاء السند وتمنع تعديله (الشيك مرحّل محاسبيًا) */
export const CHEQUE_SETTLED_STATUSES = [CHEQUE_COLLECTED, CHEQUE_SPENT, CHEQUE_RETURNED] as const;

// ==================== خريطة الانتقالات المغلقة ====================

/**
 * الانتقالات المسموحة حصرًا — أي شيء خارجها مرفوض بالواجهة والـAPI (409 عربي).
 *  • القبض: تحت التحصيل → مودَع | مرتجع | ملغى — ثم مودَع → محصَّل | مرتجع | ملغى —
 *    ومحصَّل → مرتجع (ارتجاع بعد التحصيل). «ممنوع تخطي حالة»: التحصيل من مودَع حصرًا.
 *  • الصرف: صادر → مصروف | ملغى.
 *  • الإلغاء (ملغى) = إلغاء السند المرتبط بقيد عكسي مربوط ثم تعليم الشيك.
 */
export const CHEQUE_TRANSITIONS: Record<ChequeDirection, Record<string, readonly string[]>> = {
  receipt: {
    [CHEQUE_UNDER_COLLECTION]: [CHEQUE_DEPOSITED, CHEQUE_RETURNED, CHEQUE_CANCELLED],
    [CHEQUE_DEPOSITED]: [CHEQUE_COLLECTED, CHEQUE_RETURNED, CHEQUE_CANCELLED],
    [CHEQUE_COLLECTED]: [CHEQUE_RETURNED],
    [CHEQUE_RETURNED]: [],
    [CHEQUE_CANCELLED]: [],
  },
  payment: {
    [CHEQUE_ISSUED]: [CHEQUE_SPENT, CHEQUE_CANCELLED],
    [CHEQUE_SPENT]: [],
    [CHEQUE_CANCELLED]: [],
  },
};

export function chequeAllowedTargets(direction: string, from: string): readonly string[] {
  return CHEQUE_TRANSITIONS[direction as ChequeDirection]?.[from] ?? [];
}

export function chequeTransitionAllowed(direction: string, from: string, to: string): boolean {
  return chequeAllowedTargets(direction, from).includes(to);
}

/** رسالة الرفض العربية الموحدة — الـAPI يعيدها بكود 409 */
export function chequeTransitionBlockedMessage(from: string, to: string): string {
  return `انتقال حالة الشيك غير مسموح (من ${from} إلى ${to}) — الانتقالات المسموحة فقط بأزرار اللوحة.`;
}

/** الانتقالات الحالية فقط (بلا قيد مالي) — الإيداع تغيير حالة معلومي لا حركة أستاذ */
export function isChequeStateOnlyTransition(to: string): boolean {
  return to === CHEQUE_DEPOSITED;
}

// ==================== أزرار الواجهة ====================

/** تسمية زر الانتقال لكل حالة هدف */
export const CHEQUE_ACTION_LABELS: Record<string, string> = {
  [CHEQUE_DEPOSITED]: "إيداع",
  [CHEQUE_COLLECTED]: "تحصيل",
  [CHEQUE_SPENT]: "صرف",
  [CHEQUE_RETURNED]: "ارتجاع",
  [CHEQUE_CANCELLED]: "إلغاء",
};

/** ألوان الشارات — لوحة NOVA حصرًا (نمط poStatusBadgeClass) */
export const CHEQUE_STATUS_FALLBACK_CLASS = "bg-secondary text-secondary-foreground";

export function chequeStatusBadgeClass(status: string): string {
  switch (status) {
    case CHEQUE_UNDER_COLLECTION:
    case CHEQUE_ISSUED:
      return "bg-secondary text-secondary-foreground";
    case CHEQUE_DEPOSITED:
      return "bg-status-warn-bg text-warn-ink";
    case CHEQUE_COLLECTED:
    case CHEQUE_SPENT:
      return "bg-status-done-bg text-status-done";
    case CHEQUE_RETURNED:
    case CHEQUE_CANCELLED:
      return "bg-status-danger-bg text-status-danger";
    default:
      return CHEQUE_STATUS_FALLBACK_CLASS;
  }
}

// ==================== الحسابات القياسية للشيكات ====================

/** 1130 أوراق القبض — مدين قيد سند القبض بشيك ويُضمن idempotent بالكود */
export const CHEQUE_RECEIVABLE_CODE = "1130";
export const CHEQUE_RECEIVABLE_NAME = "أوراق القبض";
/** 2130 أوراق الدفع — دائن قيد سند الصرف بشيك ويُضمن idempotent بالكود */
export const CHEQUE_PAYABLE_CODE = "2130";
export const CHEQUE_PAYABLE_NAME = "أوراق الدفع";
/** 5260 رسوم وعمولات بنكية — حساب مصروف رسوم الارتجاع */
export const CHEQUE_BANK_COMMISSION_CODE = "5260";
export const CHEQUE_BANK_COMMISSION_NAME = "رسوم وعمولات بنكية";

// ==================== طرق الدفع ====================

/** هل الطريقة «شيك»؟ (حرفية طريقة الدفع كما تُخزن في السند) */
export function isChequeMethod(method: string): boolean {
  return String(method || "").includes("شيك");
}

// ==================== مصدر قيود انتقالات الشيك ====================

/** sourceType لقيود الانتقالات — خارج VOUCHER_JOURNAL_SOURCES فلا تتخلط بعكس السندات */
export const CHEQUE_ENTRY_SOURCE = "cheque";

// ==================== رسائل الأخطاء ====================

export const CHEQUE_NOT_FOUND = "الشيك غير موجود.";
export const CHEQUE_ACCOUNT_REQUIRED = "حدد حساب البنك لحساب انتقال الشيك.";
export const CHEQUE_ACCOUNT_INVALID = "حساب البنك المحدد غير صالح للترحيل (يجب أصلًا نشطًا يقبل النشر).";
export const CHEQUE_CANCEL_VIA_VOUCHER = "إلغاء الشيك يتم بإلغاء السند المرتبط — استخدم زر إلغاء الشيك في اللوحة.";
export const CHEQUE_INVALID_DIRECTION = "اتجاه الشيك غير صحيح.";
export const CHEQUE_AMOUNT_REQUIRED = "قيمة الشيك يجب أن تكون أكبر من صفر.";
export const CHEQUE_DUE_DATE_REQUIRED = "تاريخ استحقاق الشيك مطلوب بصيغة YYYY-MM-DD.";
export const CHEQUE_RETURN_FEE_INVALID = "رسوم الارتجاع يجب أن تكون صفرًا أو أكبر.";
export const CHEQUE_VOUCHER_CANCELLED = "سند الشيك ملغى — لا انتقالات.";

// ==================== الحالات الابتدائية ====================

/** الحالات الابتدائية — التعديل متاح فيها حصرًا (القبض «تحت التحصيل» والصرف «صادر») */
export const CHEQUE_INITIAL_STATUSES = [CHEQUE_UNDER_COLLECTION, CHEQUE_ISSUED] as const;

export function isChequeInitialStatus(status: string): boolean {
  return (CHEQUE_INITIAL_STATUSES as readonly string[]).includes(status);
}

/** حالة مستقرة ماليًا — تمنع إلغاء السند وتمنع تعديله (الشيك مرحّل محاسبيًا) */
export function isChequeSettledStatus(status: string): boolean {
  return (CHEQUE_SETTLED_STATUSES as readonly string[]).includes(status);
}
