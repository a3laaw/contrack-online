/** Label the chosen bounds without symbols that may be missing from the PDF font. */
export function reportPeriodText(from?: string, to?: string, all = "الكل"): string {
  if (from && to) return `من ${from} إلى ${to}`;
  if (from) return `من ${from} إلى آخر الفترة المتاحة`;
  if (to) return `من بداية الفترة المتاحة إلى ${to}`;
  return all;
}
