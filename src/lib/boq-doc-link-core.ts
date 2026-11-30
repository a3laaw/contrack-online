/**
 * نواة ب+ج «الربط والعرض» — وثيقة BOQ المستقلة (docs/boq-doc-design.md §9):
 * النسخ لحظة الربط لا ربط مرجعي (العقد الموقّع ثابت)، وكل بند منسوخ يحمل مرجع
 * أصله sourceDocItemId لتتبع الفروق، والتعديلات اللاحقة على الأصل لا تلمس العقد
 * (تمر بأوامر التغيير). النواة نقية حصراً — بلا Prisma ولا IO.
 */

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** بند في وثيقة BOQ المستقلة (الأرقام محوَّلة من Decimal قبل التمرير) */
export interface DocItemLike {
  id: number;
  itemNo: string;
  divisionCode: string;
  divisionName: string;
  description: string;
  qty: number;
  unit: string;
  unitPrice: number;
  amount: number;
  sortOrder: number;
}

/** قاعدة الإجمالي الموحدة (§4 — ذاتها من مسار boq-docs): المستورد (له رقم بند)
 *  يأخذ مبلغ الملف الأصلي حصراً — واليدوي كمية×سعر. البنود المشمولة INCLUDED
 *  (صفر) تبقى صفراً كما في الملف وملخصه. تُطبق لحظة النسخ لضمان اتساق الحي. */
export function copyAmount(itemNo: string, amount: number, qty: number, unitPrice: number): number {
  return itemNo ? r3(amount) : r3(qty * unitPrice);
}

/** بند عقد منسوخ — مخرَج buildBoqItemCreates (payload الإنشاء بلا contractId:
 *  المُنشئ يضيفه ضمن معاملة العقد ذاتها كالمكتبي). */
export interface BoqItemCreate {
  itemNo: string;
  divisionCode: string;
  divisionName: string;
  description: string;
  qty: number;
  unit: string;
  unitPrice: number;
  amount: number;
  sortOrder: number;
  sourceDocItemId: number;
}

/** خريطة النسخ لحظة الربط: كل حقل كما في الأصل حرفاً — والمبلغ بقاعدة §4
 *  الموحدة، والترتيب كما في الوثيقة (sortOrder ثم id — يرتّبها المستدعي). */
export function buildBoqItemCreates(docItems: DocItemLike[]): BoqItemCreate[] {
  return docItems.map((it) => ({
    itemNo: it.itemNo,
    divisionCode: it.divisionCode,
    divisionName: it.divisionName,
    description: it.description,
    qty: it.qty,
    unit: it.unit,
    unitPrice: it.unitPrice,
    amount: copyAmount(it.itemNo, it.amount, it.qty, it.unitPrice),
    sortOrder: it.sortOrder,
    sourceDocItemId: it.id,
  }));
}

/** اشتقاق هوية الوثيقة المربوطة من بنود العقد الحاملة للأصل (G9 — مشتق لا مخزن):
 *  أول أصل غير فارغ يحدد الوثيقة (الربط وثيقة واحدة لحظة الإنشاء) — بلا أصل ⇒ null. */
export function deriveLinkedDocId(items: { docId: number | null }[]): number | null {
  for (const it of items) {
    if (it.docId !== null && Number.isFinite(it.docId)) return it.docId;
  }
  return null;
}

// ============================================================
// ج — العرض: مقارنة الفروق مع الأصل الحالي
// ============================================================

export type ComparisonKind = "same" | "changed" | "added_in_doc" | "missing_in_doc";

/** فرق حقل واحد — قيمة الأصل مقابل قيمة العقد */
export interface FieldDiff {
  field: string; // «الكمية»
  docValue: string;
  contractValue: string;
}

/** صف مقارنة بين نسخة العقد وأصلها الحالي بالوثيقة */
export interface ComparisonRow {
  kind: ComparisonKind;
  itemNo: string;
  description: string;
  /** للـchanged فقط: الحقول المختلفة بقيمتيها (بالترتيب المعلن) */
  diffs: FieldDiff[];
}

export interface ComparisonSummary {
  total: number;
  same: number;
  changed: number;
  addedInDoc: number;
  missingInDoc: number;
}

export interface ComparisonResult {
  rows: ComparisonRow[];
  summary: ComparisonSummary;
}

/** بند عقد غير محذوف — كما يعيده مسار /boq مع مصدره المشتق خادمياً */
export interface ContractBoqItemLike {
  id: number;
  itemNo: string;
  description: string;
  qty: number;
  unit: string;
  unitPrice: number;
  amount: number;
  sourceDocItemId: number | null;
}

const numStr = (n: number) => String(r3(Number(n) || 0));
const sameNum = (a: number, b: number) => r3(Number(a) || 0) === r3(Number(b) || 0);

/** الحقول المقارنة وترتيبها المعلن — والأصل يجري عبر قاعدة §4 ذاتها التي
 *  نُسخت بها (فلا فرق وهمي لصفوف legacy)، والعقد حقيقة موقّعة كما هي. */
function fieldDiffs(doc: DocItemLike, cp: ContractBoqItemLike): FieldDiff[] {
  const diffs: FieldDiff[] = [];
  const docAmount = copyAmount(doc.itemNo, doc.amount, doc.qty, doc.unitPrice);
  if ((doc.itemNo || "") !== (cp.itemNo || ""))
    diffs.push({ field: "رقم البند", docValue: doc.itemNo, contractValue: cp.itemNo });
  if ((doc.description || "") !== (cp.description || ""))
    diffs.push({ field: "الوصف", docValue: doc.description, contractValue: cp.description });
  if (!sameNum(doc.qty, cp.qty))
    diffs.push({ field: "الكمية", docValue: numStr(doc.qty), contractValue: numStr(cp.qty) });
  if ((doc.unit || "") !== (cp.unit || ""))
    diffs.push({ field: "الوحدة", docValue: doc.unit, contractValue: cp.unit });
  if (!sameNum(doc.unitPrice, cp.unitPrice))
    diffs.push({ field: "سعر الوحدة", docValue: numStr(doc.unitPrice), contractValue: numStr(cp.unitPrice) });
  if (!sameNum(docAmount, cp.amount))
    diffs.push({ field: "الإجمالي", docValue: numStr(docAmount), contractValue: numStr(cp.amount) });
  return diffs;
}

/**
 * مقارنة نسخة العقد بأصلها الحالي (§7-ج «مقارنة الفروق مع الأصل»):
 *  بنود الوثيقة بترتيبها — لكل منها نظيرها المنسوخ:
 *    مطابق (same) · معدّل على الأصل (changed بحقول وأقيم الأصل⇒العقد) ·
 *    مضاف بالأصل بعد الربط (added_in_doc — بلا نظير بالعقد)؛
 *  وبنود العقد أصلُها حُذف من الوثيقة ⇒ missing_in_doc.
 *  بنود العقد بلا أصل (يدوية/مرحَّلة من عرض) مستبعدة من المقارنة حصراً.
 */
export function compareDocWithContract(
  docItems: DocItemLike[],
  contractItems: ContractBoqItemLike[]
): ComparisonResult {
  const bySource = new Map<number, ContractBoqItemLike>();
  for (const cp of contractItems) {
    if (cp.sourceDocItemId !== null && Number.isFinite(cp.sourceDocItemId) && !bySource.has(cp.sourceDocItemId)) {
      bySource.set(cp.sourceDocItemId, cp);
    }
  }

  const rows: ComparisonRow[] = [];
  const summary: ComparisonSummary = { total: 0, same: 0, changed: 0, addedInDoc: 0, missingInDoc: 0 };

  for (const doc of docItems) {
    const cp = bySource.get(doc.id);
    if (!cp) {
      rows.push({ kind: "added_in_doc", itemNo: doc.itemNo, description: doc.description, diffs: [] });
      summary.addedInDoc += 1;
      continue;
    }
    bySource.delete(doc.id); // نظير واحد حصراً — الباقي (إن وُجد) لاحقاً
    const diffs = fieldDiffs(doc, cp);
    if (diffs.length === 0) {
      rows.push({ kind: "same", itemNo: cp.itemNo, description: cp.description, diffs: [] });
      summary.same += 1;
    } else {
      rows.push({ kind: "changed", itemNo: cp.itemNo, description: cp.description, diffs });
      summary.changed += 1;
    }
  }

  // ما بقي بالخريطة: أصلُه حُذف من الوثيقة بعد الربط — البند قائم بالعقد
  for (const cp of bySource.values()) {
    rows.push({ kind: "missing_in_doc", itemNo: cp.itemNo, description: cp.description, diffs: [] });
    summary.missingInDoc += 1;
  }

  summary.total = rows.length;
  return { rows, summary };
}
