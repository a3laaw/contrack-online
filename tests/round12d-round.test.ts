/**
 * جولة 12D-2 — التعبير المركّب القديم مقابل round3:
 * الشكلان Math.round(EXPR * 1000) / 1000 وround3(EXPR) نفس التقييم حرفيًا —
 * الضرب في 1000 آخر عملية قبل القسمة في كليهما وترتيب العمليات داخل EXPR
 * محفوظ كما هو (لا إعادة ترتيب جمع) فالنتائج تتطابق على القيم الحدية أدناه.
 * (round3 في lib/format.ts نفسها Math.round(n * 1000) / 1000 — مُثبتة أيضًا
 * في tests/round12c-round.test.ts من جولة 12C-2 ولا مساس بها هنا.)
 */
import { describe, expect, test } from "bun:test";
import { round3 } from "../src/lib/format";

/** الشكل المركّب القديم كما كان مكتوبًا في المواضع المستبدلة (22 موضعًا في 14 ملفًا) */
const compositeOld = (expr: number): number => Math.round(expr * 1000) / 1000;

describe("12D-2 — round3(التعبير) يعادل Math.round(التعبير * 1000) / 1000 على القيم الحدية", () => {
  const cases: { name: string; expr: number }[] = [
    { name: "1.0005 حد أعلى وسط القيمة", expr: 1.0005 },
    { name: "0.0004999 تحت عتبة التقريب", expr: 0.0004999 },
    { name: "-2.0005 سالب عند الحد", expr: -2.0005 },
    { name: "مجموع 0.1+0.2 (0.30000000000000004)", expr: 0.1 + 0.2 },
    { name: "فرق حسابي 3.0005 - 2 (شكل الفروق leaveDiff/eosDiff)", expr: 3.0005 - 2 },
    { name: "قسمة 10005/10000 (شكل safeDiv/conversionRate/eac)", expr: 10005 / 10000 },
    { name: "ضرب مركّب 0.70001 * 2 (شكل rowAmount و(next = حصة * target))", expr: 0.70001 * 2 },
    { name: "reduce تراكمي [0.1,0.2,0.3] (شكل custody totals وcumDue)", expr: [0.1, 0.2, 0.3].reduce((s, a) => s + a, 0) },
    { name: "صفر", expr: 0 },
  ];
  for (const c of cases) {
    test(`${c.name} — النتيجة تتطابق حرفيًا`, () => {
      expect(round3(c.expr)).toBe(compositeOld(c.expr));
    });
  }

  test("قيم مثبتة توثق السلوك الحالي كما هو (بلا أي تغيير سلوك)", () => {
    // 1.0005 * 1000 = 1000.5000000000001 في double ⇒ Math.round ⇒ 1001 ⇒ 1.001
    // (نفس تثبيت 12C في round12c-round.test.ts — السلوك كما هو)
    expect(round3(1.0005)).toBe(1.001);
    expect(round3(0.0004999)).toBe(0);
    // انعكاس إشارة نفس الدقة: -2.0005 * 1000 = -2000.5000000000002 ⇒ -2001 ⇒ -2.001
    expect(round3(-2.0005)).toBe(-2.001);
    expect(round3(0.1 + 0.2)).toBe(0.3);
    expect(round3(1234.5678)).toBe(1234.568);
    // صفر سالب يخرج كما هو حاليًا — موثق كما هو بلا تغيير (نفس توثيق 12C)
    expect(Object.is(round3(-0.0004), -0)).toBe(true);
    expect(compositeOld(-0.0004)).toBe(round3(-0.0004));
  });
});
