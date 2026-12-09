/**
 * subcontract-constants.ts — ثوابت وحدة عقود الباطن (جولة 12A-2) بنمط purchase-constants.ts:
 * نقي 100% بلا DB ولا React — تستهلكه مسارات الـAPI والواجهة.
 *
 * التزام الجولة: القيم تثبّت الحرفي الحالي حرفيًا — أي تغيير لاحق يكسر التست
 * (tests/round12a-constants.test.ts) وينبه الجميع. الكتابة عند الإلغاء «ملغى» حصرًا
 * (المصدر: sub-contracts/[id]/route.ts وSubContractDialog) — لا ترحيل بيانات ولا
 * تغيير قيم مخزنة في هذه الجولة.
 *
 * انتقالات الحالة موجودة في lib/lifecycle-transitions.ts (SUB_CONTRACT_TRANSITIONS)
 * ولا تُكرَّر هنا — مصدر واحد لكل خريطة.
 */

/** حالة الإلغاء المخزَّنة فعليًا — القيمة التي يكتبها الـAPI حرفيًا (12A-2-ب) */
export const SUBCONTRACT_STATUS_CANCELLED = "ملغى";

/**
 * صيغ الإلغاء المقبولة في القراءة القاعدية — المصفوفة نفسها التي كانت حرفيًا في
 * notIn (قراءة دفاعية تقبل الصيغتين؛ «ملغي» لا تُكتب في هذه الوحدة لكنها قيمة
 * مخزنة ممكنة تاريخيًا تُحتاط لها عند القراءة فقط).
 */
export const SUBCONTRACT_CANCELLED_DB_STATUSES: string[] = ["ملغى", "ملغي"];

/**
 * قراءة ومقارنة فقط: تقبل الصيغتين («ملغى» و«ملغي») — ممنوع استخدامها في أي
 * مسار كتابة (الكتابة SUBCONTRACT_STATUS_CANCELLED حصرًا). تُستخدم حيث تختلط
 * الصيغتان في مقارنة واحدة — باغ المقارنة الصامت.
 */
export function isCancelledStatus(s: string): boolean {
  return s === "ملغى" || s === "ملغي";
}
