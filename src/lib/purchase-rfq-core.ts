/**
 * purchase-rfq-core.ts — النواة النقية لسلسلة المشتريات (جولة 10، docs/purchase-design.md ر10-2..ر10-5):
 * دوال خالصة بلا DB ولا React — تُختبَر bun قبل أي ربط (نمط purchase-core حرفيًا).
 * r3 هنا نسخة نقية محلية مطابقة للنواة القائمة.
 */

import { RFQ_MIN_SUPPLIERS } from "./purchase-constants";

/** تقريب 3 منازل عشرية — مطابقة r3 القائمة (مبالغ الكويت د.ك بثلاث) */
export function r3(n: number): number {
  return Math.round((Number(n) || 0) * 1000) / 1000;
}

// ==================== R10-2 — ملء RFQ من طلب معتمد ====================

/** سطر طلب الشراء كما تحتاجه آلية الملء (المبالغ أرقام) */
export interface RequestLineLike {
  itemId: number;
  qty: number;
}

/**
 * ملء أسطر RFQ آليًا من أسطر الطلب — «لا إدخال يدوي» (R10-2):
 * لكل سطر طلب × كل مورد مختار: صف اقتباس بكمية لقطة من الطلب وسعر فارغ (null).
 * التحقق: موردون اثنان فأكثر (قرار المالك)، بلا تكرار مورد، أسطر الطلب موجبة.
 * يعيد إما الأسطر أو رسالة عربية (أسلوب حارس النواة).
 */
export function buildRfqQuotesFromRequest(
  requestLines: RequestLineLike[],
  supplierIds: number[]
): { ok: true; quotes: { supplierId: number; itemId: number; qty: number }[] } | { ok: false; error: string } {
  const ids = [...new Set(supplierIds.map((s) => Math.trunc(Number(s)) || 0).filter((s) => s > 0))];
  if (ids.length < RFQ_MIN_SUPPLIERS) {
    return { ok: false, error: `اختيار موردين اثنين فأكثر إلزامي لطلب عروض الأسعار (${ids.length} مختار).` };
  }
  if (ids.length !== supplierIds.length) {
    return { ok: false, error: "لا يُكرر المورد نفسه في طلب عروض الأسعار." };
  }
  if (requestLines.length === 0) {
    return { ok: false, error: "الطلب بلا بنود — لا يمكن ملء طلب عروض الأسعار." };
  }
  for (const l of requestLines) {
    if (!l.itemId) return { ok: false, error: "سطر الطلب بلا صنف — لا يمكن ملء طلب عروض الأسعار." };
    if (!(Number(l.qty) > 0)) {
      return { ok: false, error: `كمية سطر الطلب للصنف #${l.itemId} يجب أن تكون أكبر من صفر.` };
    }
  }
  const quotes: { supplierId: number; itemId: number; qty: number }[] = [];
  // ترتيب حصر المورد × السطر — سطر طلب بالترتيب، ثم الموردون بترتيب إدخالهم
  for (const l of requestLines) {
    for (const sid of ids) {
      quotes.push({ supplierId: sid, itemId: l.itemId, qty: Number(l.qty) });
    }
  }
  return { ok: true, quotes };
}
