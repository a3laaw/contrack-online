/**
 * تطبيع النص العربي للبحث: توحيد الهمزات والألف والهاء/التاء المربوطة والياء، وإزالة
 * التشكيل والتطويل والألف الخنجرية، وتوحيد المسافات — تستخدمه قوائم الاختيار والبحث.
 */
export function normalizeArabic(input: string): string {
  return (input ?? "")
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "") // التشكيل + الألف الخنجرية + التطويل
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}
