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

import { cancelledVariantsMutable } from "./status-constants";

/** حالة الإلغاء المخزَّنة فعليًا — القيمة التي يكتبها الـAPI حرفيًا (12A-2-ب) */
export const SUBCONTRACT_STATUS_CANCELLED = "ملغى";

/**
 * صيغ الإلغاء المقبولة في القراءة القاعدية — المصفوفة نفسها التي كانت حرفيًا في
 * notIn (قراءة دفاعية تقبل الصيغتين؛ «ملغي» لا تُكتب في هذه الوحدة لكنها قيمة
 * مخزنة ممكنة تاريخيًا تُحتاط لها عند القراءة فقط).
 *
 * مصدرها المشترك: status-constants.ts (جولة 12B-2) — نفس القيم حرفيًا.
 */
export const SUBCONTRACT_CANCELLED_DB_STATUSES: string[] = cancelledVariantsMutable();

/**
 * إعادة تصدير من المكان المشترك (12B-2) — نفس التوقيع والسلوك حرفيًا حتى لا
 * يتكسر أي استيراد أو تست موجود (tests/round12a-constants.test.ts).
 */
export { isCancelledStatus } from "./status-constants";
