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

// ==================== R10-3 — جدول المقارنة ====================

/** صف اقتباس كما تحتاجه المقارنة (الأسعار أرقام أو null للخلية الفارغة) */
export interface QuoteCellLike {
  supplierId: number;
  itemId: number;
  qty: number;
  unitPrice: number | null;
  supplierName?: string;
}

export interface ComparisonCell {
  supplierId: number;
  itemId: number;
  qty: number;
  unitPrice: number | null;
  amount: number | null; // = r3(qty × unitPrice) أو null للخلية الفارغة
  isLowest: boolean; // أقل سعر متاح للصنف — الخلية الفارغة لا تُنافس أبدًا
  supplierName: string;
}

export interface ComparisonRow {
  itemId: number;
  itemName: string;
  qty: number;
  cells: ComparisonCell[];
  lowestPrice: number | null; // أقل سعر وحدة متاح للصنف (null إذا لا أحد سعّر)
}

export interface ComparisonSupplierTotal {
  supplierId: number;
  supplierName: string;
  /** إجمالي لو رُسّيت عليه كل الأصناف = Σ سعره × كمية الصنف — null إن خلية فارغة واحدة */
  allItemsTotal: number | null;
  /** الفرق عن أقل إجمالي — null إن لم يُحسب إجماله، و0 للأقل نفسه */
  diffFromLowest: number | null;
  pricedCells: number; // عدد الخلايا المسعّرة (مؤشر اكتمال التسعير)
}

export interface ComparisonResult {
  rows: ComparisonRow[];
  supplierTotals: ComparisonSupplierTotal[];
  lowestTotalSupplierId: number | null;
  fullyPriced: boolean; // كل الخلايا مسعّرة — مؤشر جاهزية الترسية
}

/**
 * جدول المقارنة (R10-3): صفوف = الأصناف، أعمدة = الموردون، الخلية = سعر الوحدة × الكمية.
 * • الخلية الفارغة (مورد لم يسعّر) تظهر «—» ولا تُحسب أقل سعر ولا إجمالي كامل.
 * • تمييز أقل سعر لكل صنف (isLowest) — تعادل الأسعار يميّز كل المتعادلين.
 * • إجمالي كل مورد لو رُسّيت عليه كل الأصناف + الفرق عن أقل إجمالي (الأقل نفسه فرقه 0).
 */
export function rfqComparison(
  quotes: QuoteCellLike[],
  itemNames: Record<number, string> = {}
): ComparisonResult {
  const supplierIds: number[] = [];
  const supplierNames = new Map<number, string>();
  for (const q of quotes) {
    if (!supplierIds.includes(q.supplierId)) supplierIds.push(q.supplierId);
    if (!supplierNames.has(q.supplierId)) supplierNames.set(q.supplierId, q.supplierName || `مورد #${q.supplierId}`);
  }

  // ترتيب الأصناف بأول ظهور في الاقتباسات (نفس ترتيب أسطر الطلب)
  const itemIds: number[] = [];
  const itemQty = new Map<number, number>();
  for (const q of quotes) {
    if (!itemIds.includes(q.itemId)) itemIds.push(q.itemId);
    itemQty.set(q.itemId, Number(q.qty) || 0);
  }

  const rows: ComparisonRow[] = itemIds.map((itemId) => {
    const qty = itemQty.get(itemId) || 0;
    const cells: ComparisonCell[] = supplierIds.map((supplierId) => {
      const q = quotes.find((x) => x.supplierId === supplierId && x.itemId === itemId);
      const unitPrice = q && q.unitPrice != null && Number(q.unitPrice) >= 0 ? Number(q.unitPrice) : null;
      return {
        supplierId,
        itemId,
        qty,
        unitPrice,
        amount: unitPrice == null ? null : r3(qty * unitPrice),
        isLowest: false,
        supplierName: q?.supplierName || supplierNames.get(supplierId) || `مورد #${supplierId}`,
      };
    });
    // أقل سعر للصنف — الخلية الفارغة لا تُنافس أبدًا (R10-3)
    const priced = cells.filter((c) => c.unitPrice != null);
    const lowest = priced.length ? Math.min(...priced.map((c) => Number(c.unitPrice))) : null;
    if (lowest != null) {
      for (const c of cells) {
        if (c.unitPrice != null && r3(Number(c.unitPrice)) === r3(lowest)) c.isLowest = true;
      }
    }
    return {
      itemId,
      itemName: itemNames[itemId] || `الصنف #${itemId}`,
      qty,
      cells,
      lowestPrice: lowest,
    };
  });

  // إجمالي كل مورد لو رُسّيت عليه كل الأصناف — خلية فارغة واحدة تُسقط الإجمالي (null)
  const supplierTotals: ComparisonSupplierTotal[] = supplierIds.map((supplierId) => {
    let total = 0;
    let pricedCells = 0;
    let complete = true;
    for (const row of rows) {
      const cell = row.cells.find((c) => c.supplierId === supplierId);
      if (!cell || cell.amount == null) {
        complete = false;
      } else {
        total += cell.amount;
        pricedCells += 1;
      }
    }
    return {
      supplierId,
      supplierName: supplierNames.get(supplierId) || `مورد #${supplierId}`,
      allItemsTotal: complete ? r3(total) : null,
      diffFromLowest: null,
      pricedCells,
    };
  });

  // أقل إجمالي ثم الفرق عنه — الأقل نفسه فرقه 0
  const totals = supplierTotals.filter((t) => t.allItemsTotal != null);
  const lowestTotal = totals.length ? Math.min(...totals.map((t) => Number(t.allItemsTotal))) : null;
  const lowestSupplier =
    totals.find((t) => lowestTotal != null && r3(Number(t.allItemsTotal)) === r3(lowestTotal))?.supplierId ?? null;
  for (const t of supplierTotals) {
    if (t.allItemsTotal != null && lowestTotal != null) {
      t.diffFromLowest = r3(Number(t.allItemsTotal)) === r3(lowestTotal) ? 0 : r3(Number(t.allItemsTotal) - lowestTotal);
    }
  }

  const totalCells = rows.length * supplierIds.length;
  const filled = supplierTotals.reduce((s, t) => s + t.pricedCells, 0);

  return {
    rows,
    supplierTotals,
    lowestTotalSupplierId: lowestSupplier,
    fullyPriced: totalCells > 0 && filled === totalCells,
  };
}
