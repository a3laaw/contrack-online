/**
 * اختبارات نواة ب+ج «الربط والعرض» — وثيقة BOQ المستقلة (docs/boq-doc-design.md §9).
 * قاعدة النسخ الموحدة §4 · خريطة النسخ بتعيين الأصل · اشتقاق هوية الوثيقة (G9) ·
 * المقارنة: مطابق/معدّل على الأصل بحقول وأقيمها/مضاف بالأصل بعد الربط/أصل محذوف.
 */
import { describe, expect, test } from "bun:test";

import {
  buildBoqItemCreates,
  compareDocWithContract,
  copyAmount,
  deriveLinkedDocId,
  type ContractBoqItemLike,
  type DocItemLike,
} from "../src/lib/boq-doc-link-core";

const docItem = (over: Partial<DocItemLike>): DocItemLike => ({
  id: 1,
  itemNo: "",
  divisionCode: "03",
  divisionName: "CONCRETE",
  description: "خرسانة مسلحة للأساسات",
  qty: 10,
  unit: "م3",
  unitPrice: 50,
  amount: 500,
  sortOrder: 0,
  ...over,
});

const cpItem = (over: Partial<ContractBoqItemLike>): ContractBoqItemLike => ({
  id: 11,
  itemNo: "",
  description: "خرسانة مسلحة للأساسات",
  qty: 10,
  unit: "م3",
  unitPrice: 50,
  amount: 500,
  sourceDocItemId: 1,
  ...over,
});

describe("copyAmount — قاعدة الإجمالي الموحدة §4", () => {
  test("المستورد (له رقم بند) يأخذ مبلغ الملف الأصلي حصراً", () => {
    expect(copyAmount("03.30.01", 1020.037, 5, 40)).toBe(1020.037);
  });

  test("اليدوي (بلا رقم بند) كمية×سعر", () => {
    expect(copyAmount("", 0, 10, 50)).toBe(500);
  });

  test("البنود المشمولة INCLUDED (صفر) تبقى صفراً كما في الملف", () => {
    expect(copyAmount("03.30.02", 0, 3, 100)).toBe(0);
  });

  test("التقريب لثلاث خانات — نتيج الكسور العائمة", () => {
    expect(copyAmount("", 0, 0.1, 0.2)).toBe(0.02);
  });

  test("مطابقة الحرف مع itemAmount القائمة بمسار boq-docs", () => {
    // نفس القاعدة حرفاً: itemNo ? amount : qty×unitPrice مع r3
    expect(copyAmount("B1-2", 1234.5678, 2, 30)).toBe(1234.568);
    expect(copyAmount("B1-2", 0, 2, 30)).toBe(0);
  });
});

describe("buildBoqItemCreates — خريطة النسخ لحظة الربط", () => {
  test("كل حقل كما في الأصل حرفاً والمبلغ بقاعدة §4 والمصدر معيّن", () => {
    const src: DocItemLike[] = [
      docItem({ id: 7, itemNo: "03.30.01", qty: 30, unitPrice: 40, amount: 1200, sortOrder: 3 }),
    ];
    const out = buildBoqItemCreates(src);
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({
      itemNo: "03.30.01",
      divisionCode: "03",
      divisionName: "CONCRETE",
      description: "خرسانة مسلحة للأساسات",
      qty: 30,
      unit: "م3",
      unitPrice: 40,
      amount: 1200, // المستورد يأخذ مبلغ الملف
      sortOrder: 3,
      sourceDocItemId: 7,
    });
  });

  test("الترتيب كما في الوثيقة — صفوف متعددة", () => {
    const src: DocItemLike[] = [
      docItem({ id: 1, sortOrder: 0, description: "بند أ" }),
      docItem({ id: 2, sortOrder: 1, description: "بند ب" }),
      docItem({ id: 3, sortOrder: 2, description: "بند ج" }),
    ];
    const out = buildBoqItemCreates(src);
    expect(out.map((o) => o.sourceDocItemId)).toEqual([1, 2, 3]);
    expect(out.map((o) => o.sortOrder)).toEqual([0, 1, 2]);
  });

  test("اليدوي بلا رقم بند: المبلغ كمية×سعر مهما حمل amount", () => {
    const out = buildBoqItemCreates([docItem({ itemNo: "", amount: 999, qty: 10, unitPrice: 50 })]);
    expect(out[0].amount).toBe(500);
  });

  test("مدخل فارغ ⇒ صفوف فارغة", () => {
    expect(buildBoqItemCreates([])).toEqual([]);
  });
});

describe("deriveLinkedDocId — اشتقاق هوية الوثيقة من بنود العقد (G9)", () => {
  test("بلا بنود ⇒ null", () => {
    expect(deriveLinkedDocId([])).toBeNull();
  });

  test("بنود بلا أصل (يدوية/مرحَّلة) ⇒ null", () => {
    expect(deriveLinkedDocId([{ docId: null }, { docId: null }])).toBeNull();
  });

  test("أول أصل غير فارغ يحدد الوثيقة", () => {
    expect(deriveLinkedDocId([{ docId: null }, { docId: 5 }, { docId: 5 }])).toBe(5);
  });

  test("الربط بعرض سعر لا يشوش — null قبل الأصل يُتخطى", () => {
    expect(deriveLinkedDocId([{ docId: null }, { docId: 12 }])).toBe(12);
  });
});

describe("compareDocWithContract — مقارنة الفروق مع الأصل الحالي", () => {
  test("الكل مطابق — صفوف same وملخص صحيح", () => {
    const docs: DocItemLike[] = [docItem({ id: 1 }), docItem({ id: 2, itemNo: "03.30.01", amount: 1200, sortOrder: 1 })];
    const cps: ContractBoqItemLike[] = [
      cpItem({ id: 11, sourceDocItemId: 1 }),
      cpItem({ id: 12, itemNo: "03.30.01", amount: 1200, sourceDocItemId: 2 }),
    ];
    const res = compareDocWithContract(docs, cps);
    expect(res.rows.map((r) => r.kind)).toEqual(["same", "same"]);
    expect(res.summary).toEqual({ total: 2, same: 2, changed: 0, addedInDoc: 0, missingInDoc: 0 });
  });

  test("تغير الكمية على الأصل ⇒ changed بفرقيه: الكمية ثم الإجمالي بقاعدة §4", () => {
    const res = compareDocWithContract(
      [docItem({ id: 1, qty: 12 })], // الأصل الحالي رُفع إلى 12 — والإجمالي المعياري تبع 12×50=600
      [cpItem({ id: 11, qty: 10 })] // نسخة العقد كما نُسخت: 10 بإجمالي 500
    );
    expect(res.rows[0].kind).toBe("changed");
    expect(res.rows[0].diffs).toEqual([
      { field: "الكمية", docValue: "12", contractValue: "10" },
      { field: "الإجمالي", docValue: "600", contractValue: "500" },
    ]);
    expect(res.summary).toEqual({ total: 1, same: 0, changed: 1, addedInDoc: 0, missingInDoc: 0 });
  });

  test("تعدد الحقول المتغيرة بترتيبه المعلن — رقم البند والوصف وسعر الوحدة", () => {
    const res = compareDocWithContract(
      [docItem({ id: 1, itemNo: "03.30.09", description: "وصف معدّل", unitPrice: 55 })],
      [cpItem({ id: 11, itemNo: "03.30.01", description: "خرسانة مسلحة للأساسات", unitPrice: 50 })]
    );
    expect(res.rows[0].kind).toBe("changed");
    expect(res.rows[0].diffs.map((d) => d.field)).toEqual(["رقم البند", "الوصف", "سعر الوحدة"]);
    expect(res.rows[0].diffs[2]).toEqual({ field: "سعر الوحدة", docValue: "55", contractValue: "50" });
  });

  test("الإجمالي بالأصل يجري عبر قاعدة §4 ذاتها — فلا فرق وهمي لصف legacy", () => {
    // الأصل يدوي حمل amount=999 قديماً — النسخة كانت كمية×سعر=500 ⇒ مطابق لا معدّل
    const res = compareDocWithContract(
      [docItem({ id: 1, itemNo: "", amount: 999, qty: 10, unitPrice: 50 })],
      [cpItem({ id: 11, amount: 500 })]
    );
    expect(res.rows[0].kind).toBe("same");
  });

  test("والتغير الفعلي بالقيمة المنسوخة يظهر — الأصل قاعدة §4 والعقد حقيقة موقّعة", () => {
    const res = compareDocWithContract(
      [docItem({ id: 1, itemNo: "", qty: 10, unitPrice: 50 })],
      [cpItem({ id: 11, amount: 550 })] // العقد عدّل قيمته بأمر تغيير
    );
    expect(res.rows[0].kind).toBe("changed");
    expect(res.rows[0].diffs).toEqual([{ field: "الإجمالي", docValue: "500", contractValue: "550" }]);
  });

  test("بند أُضيف بالأصل بعد الربط ⇒ added_in_doc بموضعه في ترتيب الوثيقة", () => {
    const res = compareDocWithContract(
      [docItem({ id: 1 }), docItem({ id: 9, itemNo: "26.10.01", description: "بند لاحق", sortOrder: 1 })],
      [cpItem({ id: 11, sourceDocItemId: 1 })]
    );
    expect(res.rows.map((r) => r.kind)).toEqual(["same", "added_in_doc"]);
    expect(res.rows[1].itemNo).toBe("26.10.01");
    expect(res.summary.addedInDoc).toBe(1);
  });

  test("أصل محذوف من الوثيقة ⇒ missing_in_doc آخر الصفوف والبند قائم بالعقد", () => {
    const res = compareDocWithContract(
      [docItem({ id: 2, description: "بقيت بأصلها" })],
      [
        cpItem({ id: 11, sourceDocItemId: 2, description: "بقيت بأصلها" }),
        cpItem({ id: 12, sourceDocItemId: 1, description: "أصلها حُذف" }),
      ]
    );
    expect(res.rows.map((r) => r.kind)).toEqual(["same", "missing_in_doc"]);
    expect(res.rows[1].description).toBe("أصلها حُذف");
    expect(res.summary.missingInDoc).toBe(1);
  });

  test("بنود العقد بلا أصل (يدوية/مرحَّلة من عرض) مستبعدة من المقارنة حصراً", () => {
    const res = compareDocWithContract(
      [docItem({ id: 1 })],
      [cpItem({ id: 11, sourceDocItemId: 1 }), cpItem({ id: 99, sourceDocItemId: null, description: "يدوي" })]
    );
    expect(res.summary.total).toBe(1);
    expect(res.summary).toEqual({ total: 1, same: 1, changed: 0, addedInDoc: 0, missingInDoc: 0 });
  });

  test("الوحدة النصية تغيّرها ⇒ فرق الوحدة", () => {
    const res = compareDocWithContract([docItem({ id: 1, unit: "M2" })], [cpItem({ id: 11, unit: "م2" })]);
    expect(res.rows[0].kind).toBe("changed");
    expect(res.rows[0].diffs).toEqual([{ field: "الوحدة", docValue: "M2", contractValue: "م2" }]);
  });

  test("الهوية الحسابية: total = same + changed + addedInDoc + missingInDoc", () => {
    const docs: DocItemLike[] = [
      docItem({ id: 1 }),
      docItem({ id: 2, qty: 99 }),
      docItem({ id: 3, itemNo: "X.1", description: "مضاف" }),
    ];
    const cps: ContractBoqItemLike[] = [
      cpItem({ id: 11, sourceDocItemId: 1 }),
      cpItem({ id: 12, sourceDocItemId: 2 }),
      cpItem({ id: 13, sourceDocItemId: 7, description: "أصل محذوف" }),
      cpItem({ id: 14, sourceDocItemId: null }),
    ];
    const res = compareDocWithContract(docs, cps);
    expect(res.summary.total).toBe(
      res.summary.same + res.summary.changed + res.summary.addedInDoc + res.summary.missingInDoc
    );
    expect(res.summary.same).toBe(1);
    expect(res.summary.changed).toBe(1);
    expect(res.summary.addedInDoc).toBe(1);
    expect(res.summary.missingInDoc).toBe(1);
  });
});
