/**
 * اختبارات نواة اقتراح القوائم المرجعية — البند 1k (docs/ref-suggest-design.md §1.3):
 * التطبيع العربي، ترشيح الاقتراحات، تقسيم شجرة المناطق (ثلاثة/مستويين، أب مفقود، أب غير مفعّل)،
 * اقتراحا المحافظة/المنطقة، الجذر الآلي للأب الآلي، وأسماء القائمة بمفتاحها.
 */
import { describe, expect, test } from "bun:test";

import {
  activeNamesByListKey,
  areaSuggestions,
  filterSuggestions,
  normAr,
  partitionAreas,
  rootNameFor,
  type RefSuggestItem,
} from "../src/lib/ref-suggest-core";

const item = (id: number, name: string, parentId: number | null, active?: boolean): RefSuggestItem => ({
  id,
  name,
  parentId,
  ...(active === undefined ? {} : { active }),
});

/** شجرة ثلاثية كاملة: العاصمة ← مدينة الكويت ← القبلة + حولي ← السالمية + بنود غازية */
const TREE: RefSuggestItem[] = [
  item(1, "العاصمة", null),
  item(2, "مدينة الكويت", 1),
  item(3, "القبلة", 2),
  item(4, "حولي", null),
  item(5, "السالمية", 4),
  item(6, "الجهراء", null),
];

describe("normAr — قواعد التطبيع الموثقة", () => {
  test("الهمزات تتكامل أإآٱ→ا", () => {
    expect(normAr("أَحمد إبراهيم آل ثاني")).toBe("احمد ابراهيم ال ثاني");
  });
  test("التاء المربوطة→هاء والألف المقصورة→ياء", () => {
    expect(normAr("السالمية")).toBe("السالميه");
    expect(normAr("الفروانية")).toBe("الفروانيه");
  });
  test("التشكيل والتطويل والفراغات تنهار", () => {
    expect(normAr("مُبَارَكـ الــكُبْـرَى")).toBe("مبارك الكبري");
    expect(normAr("  متعدد    فراغات  ")).toBe("متعدد فراغات");
  });
  test("الؤ والئ تتكاملان", () => {
    expect(normAr("شؤون موظفين ئي")).toBe("شوون موظفين يي");
  });
});

describe("filterSuggestions — توكِنات بالتطبيع والترتيب محفوظ", () => {
  const names = ["السالمية", "القبلة", "مدينة الكويت", "حولي"];
  test("استعلام فارغ يرجع الكل بنفس الترتيب (نسخة لا المرجع)", () => {
    const out = filterSuggestions(names, "");
    expect(out).toEqual(names);
    expect(out).not.toBe(names);
  });
  test("كل التوكنات يجب أن تظهر (AND)", () => {
    expect(filterSuggestions(names, "الكويت مدينة")).toEqual(["مدينة الكويت"]);
    expect(filterSuggestions(names, "الكويت القبلة")).toEqual([]);
  });
  test("التطبيع يجعل «السالميه» تطابق «السالمية»", () => {
    expect(filterSuggestions(names, "سالميه")).toEqual(["السالمية"]);
  });
  test("لا نتائج ⇒ مصفوفة فارغة", () => {
    expect(filterSuggestions(names, "غير موجود")).toEqual([]);
  });
});

describe("partitionAreas — تقسيم شجرة المناطق", () => {
  test("الشجرة الثلاثية: الجذور محافظات والأحفاد تحت جذورها", () => {
    const p = partitionAreas(TREE);
    expect(p.governorates.map((g) => g.name)).toEqual(["العاصمة", "حولي", "الجهراء"]);
    const capital = p.byGovernorate.get(1) ?? [];
    expect(capital.map((a) => a.name)).toEqual(["مدينة الكويت", "القبلة"]);
    const hawalli = p.byGovernorate.get(4) ?? [];
    expect(hawalli.map((a) => a.name)).toEqual(["السالمية"]);
    expect(p.byGovernorate.get(6)).toBeUndefined();
    expect(p.allDescendants.map((a) => a.name)).toEqual(["مدينة الكويت", "القبلة", "السالمية"]);
  });
  test("المستويان فقط (محافظة←منطقة) يعملان بلا مدينة وسيطة", () => {
    const p = partitionAreas([item(1, "الأحمدي", null), item(2, "المنقف", 1)]);
    expect(p.governorates.map((g) => g.name)).toEqual(["الأحمدي"]);
    expect((p.byGovernorate.get(1) ?? []).map((a) => a.name)).toEqual(["المنقف"]);
    expect(p.allDescendants.map((a) => a.name)).toEqual(["المنقف"]);
  });
  test("الأب المفقود لا يتحول محافظة زائفة — ابنه يظهر باحتياط المناطق دفاعياً", () => {
    const p = partitionAreas([item(1, "مرفق أبويه", 99), item(2, "السالمية", 4)]);
    expect(p.governorates).toEqual([]); // لا جذور حقيقية — لا محافظات زائفة
    expect(p.allDescendants.map((a) => a.name)).toEqual(["مرفق أبويه", "السالمية"]);
    expect(p.byGovernorate.get(1) ?? []).toEqual([]); // سلة ذاتية بلا جذور حقيقية لا تُستمل
  });
  test("المحافظة غير المفعّلة تختفي من الاقتراحات وأبناؤها الأحياء يبقون بالاحتياط لا جذوراً زائفة", () => {
    const p = partitionAreas([item(1, "مبارك الكبير", null, false), item(2, "الضاحية", 1)]);
    expect(p.governorates).toEqual([]);
    expect(p.allDescendants.map((a) => a.name)).toEqual(["الضاحية"]);
    expect((p.byGovernorate.get(1) ?? []).map((a) => a.name)).toEqual(["الضاحية"]);
  });
  test("المنطقة غير المفعّلة مستبعدة من كل المخرجات", () => {
    const p = partitionAreas([item(1, "حولي", null), item(2, "السالمية", 1, false), item(3, "الرقة", 1)]);
    expect((p.byGovernorate.get(1) ?? []).map((a) => a.name)).toEqual(["الرقة"]);
    expect(p.allDescendants.map((a) => a.name)).toEqual(["الرقة"]);
  });
});

describe("areaSuggestions — مخرَج حوار العميل", () => {
  test("محافظة فارغة ⇒ المحافظات كلها والمناطق من كل غير الجذور", () => {
    const s = areaSuggestions(TREE, "");
    expect(s.governorates).toEqual(["العاصمة", "حولي", "الجهراء"]);
    expect(s.areas).toEqual(["مدينة الكويت", "القبلة", "السالمية"]);
  });
  test("محافظة مطابقة (حتى بالتطبيع) ⇒ أبناؤها حصراً", () => {
    const s = areaSuggestions(TREE, "حولي");
    expect(s.governorates).toEqual(["العاصمة", "حولي", "الجهراء"]);
    expect(s.areas).toEqual(["السالمية"]);
    const s2 = areaSuggestions(TREE, "العاصمه");
    expect(s2.areas).toEqual(["مدينة الكويت", "القبلة"]);
  });
  test("محافظة غير مطابقة (قيمة حية قائمة) ⇒ الاحتياط كل غير الجذور", () => {
    const s = areaSuggestions(TREE, "الخندق");
    expect(s.areas).toEqual(["مدينة الكويت", "القبلة", "السالمية"]);
  });
  test("قائمة فارغة ⇒ مخرجات فارغة بلا انهيار", () => {
    expect(areaSuggestions([], "حولي")).toEqual({ governorates: [], areas: [] });
  });
});

describe("rootNameFor — الجذر الآلي (لا تجاوز لإدخال المستخدم بأعلى)", () => {
  test("السير لأعلى مستويين يرجع المحافظة", () => {
    expect(rootNameFor("القبلة", TREE)).toBe("العاصمة");
    expect(rootNameFor("السالمية", TREE)).toBe("حولي");
    expect(rootNameFor("مدينة الكويت", TREE)).toBe("العاصمة");
  });
  test("بند بلا أب يرجع نفسه (لا يُملأ شئ زائف)", () => {
    expect(rootNameFor("الجهراء", TREE)).toBe("الجهراء");
  });
  test("المطابقة بالتطبيع تعويض الهمزات والتاء المربوطة بالسابقة التعريفية ذاتها", () => {
    expect(rootNameFor("السالميه", TREE)).toBe("حولي");
    expect(rootNameFor("العاصِمه", TREE)).toBe("العاصمة");
  });
  test("اسم غائب ⇒ null", () => {
    expect(rootNameFor("غير موجود", TREE)).toBeNull();
    expect(rootNameFor("", TREE)).toBeNull();
    expect(rootNameFor("القبلة", [])).toBeNull();
  });
});

describe("activeNamesByListKey — أسماء القائمة بمفتاحها", () => {
  const lists = [
    { key: "jobs", items: [item(1, "محاسب"), item(2, "مهندس", null, false), item(3, "مساح")] },
    { key: "departments", items: [item(1, "الحسابات")] },
  ];
  test("المفعّلة حصراً بترتيب القائمة", () => {
    expect(activeNamesByListKey(lists, "jobs")).toEqual(["محاسب", "مساح"]);
    expect(activeNamesByListKey(lists, "departments")).toEqual(["الحسابات"]);
  });
  test("مفتاح غائب ⇒ []", () => {
    expect(activeNamesByListKey(lists, "admins")).toEqual([]);
    expect(activeNamesByListKey([], "jobs")).toEqual([]);
  });
});
