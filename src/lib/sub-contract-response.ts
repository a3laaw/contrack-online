// ============================================================
// sub-contract-response.ts — عقد استجابة قائمة عقود الباطن (الجلسة 42 — إصلاح م1)
// الجذر المُثبت: المسار كان يرجّع { subContracts: items } بينما الواجهة كلها
// تقرأ items من النوع SubContractsResponse (contrack-types.ts) فتظهر القائمة
// فارغة في سند الصرف ويقدح VoucherPage:235 find على undefined.
// هذا الملف نقية بلا خادمية — يستهلكه المسار GET /api/sub-contracts واختبار
// العقد tests/sub-contracts-shape.test.ts الذي يفشل لو انحرف أحد الطرفين.
// ============================================================

import type { SubContractsResponse, SubContractListItem } from "@/components/contrack/contrack-types";

/** بناة الاستجابة الموحد: items حكمًا وsubContracts نسخة توافق مؤقتة للقارئ القديم */
export function subContractsResponse(items: SubContractListItem[]): SubContractsResponse & {
  subContracts: SubContractListItem[];
} {
  return { items, subContracts: items };
}
