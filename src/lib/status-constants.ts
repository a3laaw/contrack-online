/**
 * status-constants.ts — المكان المشترك لصيغ الإلغاء العربية (جولة 12B-2):
 * نقي 100% بلا DB ولا React — يُستورد من الخادم والعميل على السواء.
 *
 * التزام الجولة: القيم حرفيًا كما هي مخزّنة اليوم — «ملغى» وحدة العقود وعقود
 * الباطن والملحقات والتعليقات والمشتريات، و«ملغي» وحدتا شهادات الباطن
 * (SUBCERT_CANCELLED في phase-a-core) والاستشارات (consulting-constants).
 * لا ترحيل بيانات ولا تحويل صيغة لأخرى — هذه المصفوفة للقراءة والمقارنة فقط.
 */

/** صيغا الإلغاء المقروءتان — الترتيب مثبَّت بالتست (tests/round12b-status.test.ts) */
export const CANCELLED_STATUS_VARIANTS = ["ملغى", "ملغي"] as const;

/**
 * نسخة string[] جديدة في كل استدعاء — للتمرير إلى Prisma notIn/in دون مشاركة
 * المصفوفة الثابتة نفسها (تعديل النسخة لا يمس الثابت).
 */
export function cancelledVariantsMutable(): string[] {
  return [...CANCELLED_STATUS_VARIANTS];
}

/**
 * قراءة ومقارنة فقط (تقبل الصيغتين) — ممنوع استخدامها في أي مسار كتابة؛
 * كل وحدة تكتب صيغتها الثابتة الخاصة كما هي اليوم («ملغى»/«ملغي»).
 */
export function isCancelledStatus(s: string): boolean {
  return s === "ملغى" || s === "ملغي";
}
