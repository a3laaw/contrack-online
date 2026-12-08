/**
 * purchase-rfq-core.ts — النواة النقية لسلسلة المشتريات (جولة 10، docs/purchase-design.md ر10-2..ر10-5):
 * دوال خالصة بلا DB ولا React — تُختبَر bun قبل أي ربط (نمط purchase-core حرفيًا).
 * r3 هنا نسخة نقية محلية مطابقة للنواة القائمة.
 */

import { RFQ_AWARDABLE_STATUSES, RFQ_MIN_SUPPLIERS, rfqTransitionAllowed } from "./purchase-constants";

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

// ==================== R10-4 — الترسية المجزأة ====================

/** اختيار الترسية لصنف واحد — المورد الفائز وسبب التجاوز إن لم يكن الأقل */
export interface AwardPick {
  itemId: number;
  supplierId: number;
  /** سبب اختيار غير الأقل — إلزامي إذا لم يكن المورد صاحب أقل سعر */
  reason?: string;
}

export interface AwardPickValidation {
  itemId: number;
  itemName: string;
  lowestSupplierId: number | null;
  pickedSupplierId: number;
  isLowest: boolean;
  /** الإجمالي المجمّد للسطر = r3(qty × سعر عرض الفائز) */
  lineTotal: number;
}

/**
 * أقل سعر افتراضي لكل صنف — الخلية الفارغة لا تُنافس؛ التعادل يختار أول مورد بالترتيب.
 */
export function defaultAwardPicks(quotes: QuoteCellLike[]): AwardPick[] {
  const { rows } = rfqComparison(quotes);
  const picks: AwardPick[] = [];
  for (const row of rows) {
    const lowestCell = row.cells.find((c) => c.isLowest);
    if (lowestCell) picks.push({ itemId: row.itemId, supplierId: lowestCell.supplierId });
  }
  return picks;
}

/**
 * تحقق الترسية المجزأة (R10-4) — النقي:
 * • كل صنف فائز واحد بالضبط، ومورده مسعّر للصنف (الخلية الفارغة لا تُرسّى)
 * • اختيار غير الأقل يتطلب سببًا نصيًا إلزاميًا (قرار المالك)
 * يعيد إما التحقق لكل صنف (للعرض قبل الاعتماد) أو رسالة عربية.
 */
export function validateAwardPicks(
  quotes: QuoteCellLike[],
  picks: AwardPick[]
): { ok: true; validated: AwardPickValidation[] } | { ok: false; error: string } {
  const { rows } = rfqComparison(quotes);
  if (rows.length === 0) return { ok: false, error: "لا بنود للترسية." };
  const validated: AwardPickValidation[] = [];
  for (const row of rows) {
    const pick = picks.find((p) => p.itemId === row.itemId);
    if (!pick) return { ok: false, error: `الصنف «${row.itemName}» بلا فائز — اختر المورد الفائز لكل صنف.` };
    if (!row.cells.some((c) => c.supplierId === pick.supplierId)) {
      return { ok: false, error: `المورد #${pick.supplierId} ليس ضمن موردي طلب العروض.` };
    }
    const cell = row.cells.find((c) => c.supplierId === pick.supplierId);
    if (!cell || cell.unitPrice == null) {
      return { ok: false, error: `المورد المختار للصنف «${row.itemName}» لم يسعّر هذا الصنف — لا ترسية بلا سعر.` };
    }
    const isLowest = cell.isLowest;
    if (!isLowest && !(String(pick.reason || "").trim())) {
      return { ok: false, error: `اختيار غير الأقل للصنف «${row.itemName}» يتطلب سببًا نصيًا إلزاميًا.` };
    }
    validated.push({
      itemId: row.itemId,
      itemName: row.itemName,
      lowestSupplierId: row.cells.find((c) => c.isLowest)?.supplierId ?? null,
      pickedSupplierId: pick.supplierId,
      isLowest,
      lineTotal: r3(row.qty * Number(cell.unitPrice)),
    });
  }
  return { ok: true, validated };
}

/** مجموعة الموردين الفائزين وأسطرهم بأسعار عروضهم (لقطة) — لأوامر الشراء المسودة */
export interface AwardSupplierGroup {
  supplierId: number;
  lines: { itemId: number; qty: number; unitPrice: number; amount: number }[];
  total: number;
}

/** توليد أوامر الشراء لكل مورد فائز: أسطره الأصناف المرسّاة عليه بأسعار عرضه (لقطة) */
export function groupAwardBySupplier(quotes: QuoteCellLike[], picks: AwardPick[]): AwardSupplierGroup[] {
  const groups = new Map<number, AwardSupplierGroup>();
  for (const pick of picks) {
    const cell = quotes.find((q) => q.itemId === pick.itemId && q.supplierId === pick.supplierId);
    if (!cell || cell.unitPrice == null) continue;
    const g = groups.get(pick.supplierId) ?? { supplierId: pick.supplierId, lines: [], total: 0 };
    const amount = r3(Number(cell.qty) * Number(cell.unitPrice));
    g.lines.push({ itemId: pick.itemId, qty: Number(cell.qty), unitPrice: Number(cell.unitPrice), amount });
    g.total = r3(g.total + amount);
    groups.set(pick.supplierId, g);
  }
  return [...groups.values()];
}

/**
 * حارس الترسية (R10-4) — الترسية مرة واحدة: فقط RFQ في حالة «مفتوح» أو «مُسعَّر».
 * «مرسّى» = أُولّدت الأوامر سابقًا (حماية النقر المزدوج)، «ملغى» = منتهٍ.
 */
export function rfqAwardGuard(rfqStatus: string): { ok: true } | { ok: false; error: string } {
  if (rfqStatus === "مرسّى") {
    return { ok: false, error: "الترسية تمت سابقًا على طلب العروض هذا — لا ترسية ثانية." };
  }
  if (rfqStatus === "ملغى") {
    return { ok: false, error: "طلب العروض ملغى — لا ترسية عليه." };
  }
  if (!rfqTransitionAllowed(rfqStatus, "مرسّى")) {
    return { ok: false, error: `انتقال حالة طلب عروض الأسعار غير مسموح (من ${rfqStatus} إلى مرسّى).` };
  }
  return { ok: true };
}

// ==================== R11-3 — سباق الترسية (القفل الذري على مستوى القاعدة) ====================

/** رسالة تعارض الترسية — 409 في مسار الترسية (نفس نص البرومبت حرفيًا) */
export const AWARD_CONFLICT_MESSAGE = "الترسية تمت بالفعل أو الطلب غير قابل للترسية.";

/**
 * قرار القفل الذري (R11-3) — النقي مع اختباراته:
 * نتيجة updateMany داخل المعاملة تحسم السباق: أول طلب يوصل يحجز الحالة (count=1)،
 * والطلب المتزامن الثاني أو الحالة النهائية تفشل (count=0) ⇒ 409 ولا أمر شراء يُولَّد
 * (المعاملة كلها تتراجع). شرط الحجز نفسه: status ∈ RFQ_AWARDABLE_STATUSES
 * (نفس قائمة rfqAwardGuard) مع id وcompany_id (الغلاف يحصر تلقائيًا).
 */
export function awardLockResult(count: number): { ok: true } | { ok: false; status: number; error: string } {
  if (count === 1) return { ok: true };
  return { ok: false, status: 409, error: AWARD_CONFLICT_MESSAGE };
}

// ==================== R10-5 — تنبيه تاريخ الأسعار ====================

/** سطر تاريخ شراء سابق — من أسطر PO غير الملغاة (unitPrice + qty للترجيح) */
export interface PriceHistoryRow {
  unitPrice: number;
  qty: number;
}

export type PriceAlertResult =
  | { alert: false; reason: "no-history" | "not-above" | "invalid-price"; avgQtyWeighted: number | null; lastPrice: number | null }
  | {
      alert: true;
      pctAbove: number; // نسبة الزيادة عن المتوسط — منزلتان
      avgQtyWeighted: number; // المتوسط المرجّح بالكمية
      lastPrice: number | null; // آخر سعر (أحدث صف بالترتيب الذي مرره المستدعي)
      thresholdPct: number;
    };

/**
 * تنبيه تاريخ الأسعار (R10-5) — النقي مع اختباراته:
 * • المتوسط «مرجّح بالكمية»: Σ(سعر × كمية) / Σكمية على أسطر PO سابقة غير ملغاة لنفس الصنف —
 *   (قرار الموثق: المرجّح بالكمية لأنه يعكس أثر الكميات الكبيرة على متوسط الشراء الفعلي).
 * • آخر سعر = صف التاريخ الأخير بالترتيب الذي مرره المستدعي (يرتبه المستدعي الأحدث أولًا).
 * • التحذير فقط عندما يتجاوز المُدخل المتوسط بأكثر من الحد — 15.0 بالظبط لا يحذّر و15.01 يحذّر.
 * • لا بيانات سابقة للصنف ⇒ لا تحذير أبدًا.
 * • تحذير فقط — لا يمنع الحفظ (قرار المالك).
 */
export function priceVsHistoryAlert(input: {
  unitPrice: number;
  history: PriceHistoryRow[];
  thresholdPct?: number; // افتراضي 15 — قابل للحقن للاختبار
}): PriceAlertResult {
  const thresholdPct = input.thresholdPct ?? 15;
  const price = Number(input.unitPrice);
  const history = (input.history || []).filter((h) => Number(h.unitPrice) > 0 && Number(h.qty) > 0);
  if (!Number.isFinite(price) || price <= 0) {
    return { alert: false, reason: "invalid-price", avgQtyWeighted: null, lastPrice: null };
  }
  if (history.length === 0) {
    return { alert: false, reason: "no-history", avgQtyWeighted: null, lastPrice: null };
  }
  const totalQty = history.reduce((s, h) => s + Number(h.qty), 0);
  const weightedSum = history.reduce((s, h) => s + Number(h.unitPrice) * Number(h.qty), 0);
  const avg = totalQty > 0 ? weightedSum / totalQty : 0;
  const lastPrice = Number(history[0].unitPrice); // الأحدث أولًا بحسب ترتيب المستدعي
  if (avg <= 0) {
    return { alert: false, reason: "not-above", avgQtyWeighted: avg, lastPrice };
  }
  const pctAbove = ((price - avg) / avg) * 100;
  if (pctAbove > thresholdPct) {
    return {
      alert: true,
      pctAbove: Math.round(pctAbove * 100) / 100,
      avgQtyWeighted: avg,
      lastPrice,
      thresholdPct,
    };
  }
  return { alert: false, reason: "not-above", avgQtyWeighted: avg, lastPrice };
}

/** نص التحذير الموحد — يستهلكه التسعير في RFQ وسطر PO (نفس الرسالة في المكانين) */
export function priceAlertMessage(result: Extract<PriceAlertResult, { alert: true }>): string {
  const avg = result.avgQtyWeighted.toFixed(3);
  const last = result.lastPrice != null ? result.lastPrice.toFixed(3) : "—";
  return `السعر أعلى من متوسط الشراء السابق بنسبة ${result.pctAbove.toFixed(1)}% (المتوسط ${avg}، آخر سعر ${last})`;
}
