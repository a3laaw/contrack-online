/**
 * cheque-core.ts — نواة جولة 12 «دورة حياة الشيك» النقية (بلا DB ولا React ولا server-only).
 * بناء سطور قيود انتقالات الشيك المتوازنة (مدين = دائن حصرًا) — والخادم (cheque-server)
 * يحسم الحسابات بالكود (1130/2130/البنك/العمولات) ثم ينشر عبر postJournalEntry
 * (postNamedEntry/عكس مربوط reversalOfId) — لا مسار كتابة آخر للأستاذ.
 * الرصد: r3 محلية مطابقة لتقريب الأستاذ (Math.round(n*1000)/1000) بلا استيراد لكسر أي دورة.
 */

function r3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

// ==================== أنواع السطور ====================

export interface ChequeCoreLine {
  accountId: number;
  debit: number;
  credit: number;
  description: string;
}

export interface ChequeCoreCheck {
  ok: boolean;
  error?: string;
}

// ==================== سطور انتقالات التحصيل/الصرف ====================

export interface ChequeTransitionLinesInput {
  /** قيمة الشيك */
  amount: number;
  /** 1130 أوراق القبض (للقبض) — محسوم بالكود في الخادم */
  receivableAccId: number;
  /** 2130 أوراق الدفع (للصرف) — محسوم بالكود في الخادم */
  payableAccId: number;
  /** حساب البنك المختار/حساب الإيداع */
  bankAccId: number;
  /** اسم حساب البنك لوصف السطر */
  bankLabel?: string;
  /** رقم الشيك للوصف */
  chequeNumber?: string;
  /** رقم سند الشيك للوصف */
  voucherNumber?: string;
}

/**
 * سطور القيد المالي لانتقالات الشيك المالية فقط:
 *  • قبض «محصَّل»: مدين البنك / دائن 1130 أوراق القبض (يُخرج الورقة ويدخل النقد البنكي).
 *  • صرف «مصروف»: مدين 2130 أوراق الدفع / دائن البنك (يُخرج الورقة ويخرج النقد البنكي).
 * الإيداع «مودَع» انتقال حالي بلا قيد (isChequeStateOnlyTransition) — والارتجاع عكسيات
 * مربوطة يبنيها الخادم عبر reverseJournalEntry لا هذه الدالة.
 * أي زوج (direction,to) آخر ⇒ رفض — المتسلسلة الصحيحة: receipt+محصَّل وpayment+مصروف.
 */
export function buildChequeTransitionLines(
  direction: "receipt" | "payment",
  to: string,
  p: ChequeTransitionLinesInput
): { ok: false; error: string } | { ok: true; lines: ChequeCoreLine[] } {
  const amount = r3(p.amount);
  if (!(amount > 0)) return { ok: false, error: "قيمة الشيك يجب أن تكون أكبر من صفر." };
  if (!p.bankAccId || p.bankAccId <= 0) return { ok: false, error: "حدد حساب البنك لحساب انتقال الشيك." };
  const who = p.chequeNumber ? `الشيك ${p.chequeNumber}` : "الشيك";
  const ref = p.voucherNumber ? ` — سند ${p.voucherNumber}` : "";
  const bankLabel = p.bankLabel || "البنك";

  if (direction === "receipt" && to === "محصَّل") {
    if (!p.receivableAccId || p.receivableAccId <= 0) return { ok: false, error: "حساب أوراق القبض (1130) غير محسوم." };
    const lines: ChequeCoreLine[] = [
      { accountId: p.bankAccId, debit: amount, credit: 0, description: `${who}${ref} — تحصيل في ${bankLabel}` },
      { accountId: p.receivableAccId, debit: 0, credit: amount, description: `${who}${ref} — إخراج أوراق القبض` },
    ];
    return { ok: true, lines };
  }
  if (direction === "payment" && to === "مصروف") {
    if (!p.payableAccId || p.payableAccId <= 0) return { ok: false, error: "حساب أوراق الدفع (2130) غير محسوم." };
    const lines: ChequeCoreLine[] = [
      { accountId: p.payableAccId, debit: amount, credit: 0, description: `${who}${ref} — إخراج أوراق الدفع` },
      { accountId: p.bankAccId, debit: 0, credit: amount, description: `${who}${ref} — صرف من ${bankLabel}` },
    ];
    return { ok: true, lines };
  }
  // أي زوج آخر: انتقال بلا قيد مالي من هذه الدالة (الإيداع حالي، والارتجاع عكسيات مربوطة)
  return { ok: false, error: "لا قيد مالي مباشر لهذا الانتقال — الإيداع انتقال حالي والارتجاع قيد عكسي مربوط." };
}

// ==================== سطور رسوم الارتجاع ====================

export interface ChequeReturnFeeInput {
  /** رسوم الارتجاع من البنك (≥ 0) */
  fee: number;
  /** حساب رسوم وعمولات بنكية (5260) */
  feeAccId: number;
  /** حساب البنك الذي يحمل الرسم (من حسم الخادم) */
  bankAccId: number;
  bankLabel?: string;
  chequeNumber?: string;
}

/** سطرا رسوم الارتجاع: مدين عمولات بنكية / دائن البنك — تُرفض الرسوم غير الموجبة بلا سطور */
export function buildChequeReturnFeeLines(
  p: ChequeReturnFeeInput
): { ok: false; error: string } | { ok: true; lines: ChequeCoreLine[] } {
  const fee = r3(p.fee);
  if (!(fee > 0)) return { ok: false, error: "رسوم الارتجاع غير موجبة — لا قيد." };
  if (!p.feeAccId || p.feeAccId <= 0) return { ok: false, error: "حساب رسوم وعمولات بنكية (5260) غير محسوم." };
  if (!p.bankAccId || p.bankAccId <= 0) return { ok: false, error: "حدد حساب البنك لحساب رسوم الارتجاع." };
  const who = p.chequeNumber ? `الشيك ${p.chequeNumber}` : "الشيك";
  return {
    ok: true,
    lines: [
      { accountId: p.feeAccId, debit: fee, credit: 0, description: `رسوم ارتجاع ${who}` },
      { accountId: p.bankAccId, debit: 0, credit: fee, description: `رسوم ارتجاع ${who} — على ${p.bankLabel || "البنك"}` },
    ],
  };
}

// ==================== قرار العكسيات عند الارتجاع ====================

/**
 * أي قيود تُعكس عند «مرتجع» — قرار نقي يحسمه الخادم على القيود الفعلية:
 *  • من تحت التحصيل أو مودَع: عكس قيد السند فقط (مدين طرف العميل/الدفعات المقدمة / دائن 1130).
 *  • من محصَّل: عكس قيد التحصيل ثم قيد السند — صافي الأثر مدين العميل / دائن البنك.
 *  • غير ذلك: لا عكس (الانتقال غير مسموح أصلًا بخريطة الثوابت).
 */
export function chequeReturnReversalKinds(from: string): ("collection" | "voucher")[] {
  if (from === "محصَّل") return ["collection", "voucher"];
  if (from === "تحت التحصيل" || from === "مودَع") return ["voucher"];
  return [];
}

// ==================== فحص التوازن ====================

/** مجموع المدين = مجموع الدائن ضمن فلس والمجموع موجب — حارس النواة قبل أي نشر */
export function chequeLinesBalanced(lines: ChequeCoreLine[]): boolean {
  const debit = r3(lines.reduce((s, l) => s + r3(l.debit), 0));
  const credit = r3(lines.reduce((s, l) => s + r3(l.credit), 0));
  return Math.abs(debit - credit) < 0.001 && debit > 0;
}
