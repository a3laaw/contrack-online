/**
 * نواة الحفظ الدفعي — الجولة S1 (شريط الحفظ/تجاهل الثابت).
 * «الحفظ دفعة واحدة» و«تجميع التغييرات فقط، لا إرسال غير المتغير»:
 * يقارن النموذج الحالي باللقطة المجلوبة من /api/settings ويعيد الحقول المتغيرة
 * وحدها بنفس أسمائها — فشكل الـpayload جزئي من نفس الـDTO ولا يتغير المسار.
 * خادم PUT /api/settings يعالج الجسم الحقليًا (if body[f] !== undefined) فالإرسال
 * الجزئي سلوك معتمد من الخادم منذ البداية.
 *
 * نقي بلا React — قابل للاختبار (tests/s1-settings-save.test.ts).
 */

/**
 * حقول draft التي تختلف عن original فقط — مقارنة سطحية بالمفاتيح الموحدة
 * (Object.is: الأعداد والنصوص والقيم المنطقية كما هي، وNaN يساوي نفسه).
 * يُحفظ ترتيب مفاتيح draft حتى يبقى الجسم مستقرًا.
 */
export function collectChangedFields<T extends object>(original: T, draft: T): Partial<T> {
  const out: Partial<T> = {};
  const keys = new Set([...Object.keys(original), ...Object.keys(draft)] as (keyof T)[]);
  for (const k of keys) {
    const a = (original as Record<string, unknown>)[k as string];
    const b = (draft as Record<string, unknown>)[k as string];
    if (!Object.is(a, b)) {
      (out as Record<string, unknown>)[k as string] = b;
    }
  }
  return out;
}

/** عدد الحقول المتغيرة — لعرضها على شريط الحفظ */
export function changedFieldCount(original: object, draft: object): number {
  return Object.keys(collectChangedFields(original, draft)).length;
}
