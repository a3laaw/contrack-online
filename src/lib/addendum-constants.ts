/**
 * ثوابت حالة الملاحق — جولة 12D-1 (نقي: بلا DB ولا React، على نمط subcontract-constants).
 *
 * لماذا ملف مستقل؟ addendum-server.ts فيه "server-only" + Prisma فلا يستورده العميل،
 * وAddendumsTab.tsx عميل يحتاج نفس القيمة — فالمكان المشترك لازم يكون نقيًا.
 *
 * مصدر القيمة (مسار الكتابة الفعلي في الكود لا التخمين):
 *  • الكتابة الابتدائية: إنشاء الملحق يكتب status: "مسودة" في
 *    app/api/contracts/[id]/addendums/route.ts (سطر 132: status: "مسودة")
 *    — القيمة المخزنة كما هي ولا تُغيَّر.
 *  • الانتقال: مسودة ⇒ تحت المراجعة عبر app/api/addendums/[id]/submit/route.ts
 *    (سطر 18 مقارنة الحالة + سطر 37 oldStatus في سجل التدقيق).
 *
 * تنبيه (بند 12D-1-ب): لا تخلط «مسودة» الملاحق بـ«مسودة» العقود
 * (CONTRACT_STATUS_DRAFT في contract-status-constants) ولا بـ«مسودة» الفواتير
 * (INV_STATE_DRAFT في invoice-state-core) — القيمة واحدة اليوم لكن كل وحدة
 * ثابتها المستقل بتعريفه ولا يُدمج ولا يُشتق من الآخر.
 */

/** ولاية «مسودة» للملحق — قيد الإعداد قبل الإرسال للمراجعة */
export const ADDENDUM_STATUS_DRAFT = "مسودة";
