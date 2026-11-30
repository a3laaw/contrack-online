// ============================================================
// ConTrack Online — ق3: نواة نقية لاشتقاق سعر الباطن/الهامش لبند BOQ
// (docs/project-controls-design.md §8 — نقية بلا Prisma ولا React)
// النص الحرفي §3: «لكل بند سعر الباطن المشتق من SubContractItem المقابلة له
//   + الهامش = (سعرنا−الباطن)÷سعرنا» — صفر أعمدة قاعدة: عمودا شاشة + شارة.
// فجوة باتجاهين: الهامش السالب يظهر سالباً (بيع تحت الباطن يُرى لا يُقنَّع).
// ============================================================

import { r3 } from "./contrack-core";

export interface BoqMarginItem {
  qty: number;
  unitPrice: number;
}

export interface BoqMarginSubItem {
  qty: number;
  amount: number;
}

export interface BoqMarginResult {
  subQty: number; // Σ كميات بنود الباطن المرتبطة (غير الملغاة حصراً — الترشيح قبل النواة أو بعدها)
  subAmount: number; // Σ مبالغها
  subUnitPrice: number | null; // المتوسط المرجح بالكمية: Σamount ÷ Σqty — null عند كمية صفر
  marginPct: number | null; // (سعرنا − الباطن) ÷ سعرنا × 100 — السالب يظهر سالباً
  notAssigned: boolean; // لا بنود باطن مرتبطة ⇒ شارة «غير مفوَّض للباطن»
}

/**
 * اشتقاق الهامش لبند BOQ من أسطر عقود الباطن المقابلة له.
 * المتوسط المرجح بالكمية عند تعدد عقود الباطن على البند نفسه (لا متوسط حسابي مجرد).
 */
export function boqMarginOf(item: BoqMarginItem, subItems: BoqMarginSubItem[]): BoqMarginResult {
  const subQty = r3(subItems.reduce((s, it) => s + Math.max(0, Number(it.qty) || 0), 0));
  const subAmount = r3(subItems.reduce((s, it) => s + Math.max(0, Number(it.amount) || 0), 0));
  const notAssigned = subItems.length === 0;

  const ourPrice = Number(item.unitPrice) || 0;
  const subUnitPrice = subQty > 0 && subAmount > 0 ? r3(subAmount / subQty) : null;
  const marginPct = ourPrice > 0 && subUnitPrice !== null ? r3(((ourPrice - subUnitPrice) / ourPrice) * 100) : null;

  return { subQty, subAmount, subUnitPrice, marginPct, notAssigned };
}
