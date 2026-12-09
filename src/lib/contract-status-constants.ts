/**
 * ثوابت حالات العقود (وحدة العقود/ملف العميل) — نقية بلا DB ولا React،
 * على نمط subcontract-constants.ts: قيم الكتابة الفعلية كما يجريها الكود، لا تخمين.
 *
 * متحقق من مسارات الكتابة قبل التثبيت (جولة 12C-1):
 *  • «ملغى»   ← PATCH /api/contracts/[id] — guards الإلغاء (سطرا 126/216) والانتقال عبر changeContractStatus.
 *  • «مسودة»  ← انتقالات الحالة (CONTRACT_STATUSES في [id]/route.ts) + إنشاء الملحق (addendums/route.ts:132).
 *  • «مغلق»   ← POST /api/contracts/[id]/settle (data: { status: "مغلق" } سطرا 50/73).
 *
 * لا تخلط مع مصفوفات الفلاتر في report-server.ts (STATUS_CANCELLED/STATUS_DRAFT/STATUS_CLOSED):
 *  تلك قوائم استبعاد للقراءة الخادمية فقط (وSTATUS_CANCELLED فيها الصيغتان ملغى/ملغي دفاعيًا)
 *  ولا يمكن استيرادها من مكونات العميل. القراءة الدفاعية للصيغتين تبقى على
 *  status-constants.ts (isCancelledStatus / CANCELLED_STATUS_VARIANTS).
 *
 * قاعدة 12A: هذه الثوابت للمقارنة والاستبدال الحرفي فقط — لا تغيّر القيمة المخزّنة.
 */

/** حالة العقد الملغى كما تُكتب في مسار الإلغاء (PATCH /api/contracts/[id]). */
export const CONTRACT_STATUS_CANCELLED = "ملغى";

/** حالة المسودة كما تُكتب عند إنشاء الملحق ولانتقالات الحالة الموحدة. */
export const CONTRACT_STATUS_DRAFT = "مسودة";

/** حالة العقد المغلق كما تُكتب في مسار التسوية (settle). */
export const CONTRACT_STATUS_CLOSED = "مغلق";
