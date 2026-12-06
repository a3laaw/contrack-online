// sub-remaining.ts — التعريف الموحّد لمتبقيات مقاول الباطن (إصلاح م2-الجولة الثانية).
// الجذر: «المتبقي» كان يحمل تعريفين تحت اسم واحد — القائمة (قيمة العقد − المدفوع)
// والكشف (المستحق المُطلق − المدفوع فينزل سالبًا إن لم تُطلق سطور الخطة) —
// والسقف في voucher-server ثالثًا بمبلغ خام قد يسالب.
// القرار الموحّد — رقمان باسمان مختلفان في كل مكان (القائمة/الكشف/السقف/الطباعة):
//  1) «متبقي من العقد»  = قيمة العقد − المدفوع (لا سالب — الصرف الزائد يظهر
//     كـ«دفعة مقدمة» وليس رقمًا غامضًا).
//  2) «المستحق غير المسدد» = max(0, المستحق المُطلق من الخطة − المدفوع).
// الدالة نقية (بلا قاعدة بيانات) — المواضع تمرر القيم المحسوبة أصلاً عندها.

export interface SubRemainingInput {
  /** قيمة عقد الباطن (أو مجموع عقود المقاول النشطة في عرض القائمة) */
  contractAmount: number;
  /** المدفوع للمقاول (سندات صرف غير ملغاة) */
  paid: number;
  /** المستحق المُطلق من الخطة (Σ سطور الخطة triggeredAt ≠ فارغ) */
  triggeredDue: number;
}

export interface SubRemainingResult {
  /** «متبقي من العقد» — لا ينزل تحت الصفر */
  contractRemaining: number;
  /** الصرف الزائد فوق قيمة العقد — يُعرض دفعةً مقدمة */
  advance: number;
  /** «المستحق غير المسدد» — ما أطلقته الخطة ولم يُدفع بعد */
  unbilledDue: number;
}

export function r3x(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
}

export function computeSubRemaining(input: SubRemainingInput): SubRemainingResult {
  const contractAmount = r3x(Number(input.contractAmount) || 0);
  const paid = r3x(Number(input.paid) || 0);
  const triggeredDue = r3x(Number(input.triggeredDue) || 0);
  const rawContractRemaining = r3x(contractAmount - paid);
  return {
    contractRemaining: Math.max(0, rawContractRemaining),
    advance: rawContractRemaining < 0 ? r3x(-rawContractRemaining) : 0,
    unbilledDue: Math.max(0, r3x(triggeredDue - paid)),
  };
}
