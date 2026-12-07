/**
 * جولة 6 — P2-8: تقرير الزكاة يقرأ القيود الفعّالة فقط، والمسودة حية عند الطلب.
 * الدليل الحي: الربح الصافي ظهر −217.019 بعد إلغاء سجلات الاختبار بينما المسودة
 * تعرض 4,782.981 المجمدة لحظة إنشائها — الرقم المجمد لا يعكس الواقع بعد الإلغاء.
 * العقد المحسوم:
 *  · الاحتساب من posted حصرًا — الملغى شفاف، والعكسيات تصفّر أثر أصلها آليًا.
 *  · قيود الإغلاق (closing) والمخصص نفسه (tax_provision) مستبعدة — لا حلقة دائرية.
 *  · المسودة تعرض أرقامًا حية معاد احتسابها، والاعتماد يعيد الاحتساب لحظة النشر.
 */

import { describe, expect, test } from "bun:test";
import {
  computeTax,
  effectiveYearProfit,
  recomputeDraftComputation,
  YEAR_PROFIT_EXCLUDED_SOURCES,
  type YearProfitEntryRow,
} from "@/lib/tax-core";

function entry(status: string, sourceType: string | null, entryDate: string, lines: YearProfitEntryRow["lines"]): YearProfitEntryRow {
  return { status, sourceType, entryDate, lines };
}

describe("P2-8 — الربح الفعّال للسنة من صفوف الأستاذ", () => {
  test("إيراد ومصروف posted داخل السنة: صافي الربح", () => {
    const p = effectiveYearProfit(
      [
        entry("posted", "voucher", "2026-12-07", [{ accountType: "revenue", debit: 0, credit: 5000 }]),
        entry("posted", "voucher", "2026-12-07", [{ accountType: "expense", debit: 217.019, credit: 0 }]),
      ],
      2026
    );
    expect(p.revenue).toBe(5000);
    expect(p.expense).toBe(217.019);
    expect(p.netProfit).toBe(4782.981);
  });

  test("الإلغاء بالعكس: الأصل والعكس بنفس السنة يصفران أثرهما (القيود الفعّالة فقط)", () => {
    const p = effectiveYearProfit(
      [
        entry("posted", "invoice", "2026-12-07", [{ accountType: "revenue", debit: 0, credit: 5000 }]),
        entry("posted", "reversal", "2026-12-07", [{ accountType: "revenue", debit: 5000, credit: 0 }]),
      ],
      2026
    );
    expect(p.netProfit).toBe(0);
  });

  test("الملغى بحالة status=cancelled شفاف كليًا (بلا عكس رقمي)", () => {
    const p = effectiveYearProfit(
      [
        entry("cancelled", "voucher", "2026-12-07", [{ accountType: "revenue", debit: 0, credit: 9999 }]),
        entry("posted", "voucher", "2026-12-07", [{ accountType: "revenue", debit: 0, credit: 1000 }]),
      ],
      2026
    );
    expect(p.revenue).toBe(1000);
  });

  test("قيود الإغلاق والمخصص نفسه مستبعدة من الاحتساب", () => {
    const p = effectiveYearProfit(
      [
        entry("posted", "voucher", "2026-12-07", [{ accountType: "revenue", debit: 0, credit: 1000 }]),
        entry("posted", "closing", "2026-12-31", [{ accountType: "revenue", debit: 1000, credit: 0 }]),
        entry("posted", "tax_provision", "2026-12-31", [{ accountType: "expense", debit: 10, credit: 0 }]),
      ],
      2026
    );
    expect(p.netProfit).toBe(1000);
  });

  test("حدود السنة: حركة سنة أخرى لا تدخل", () => {
    const p = effectiveYearProfit(
      [
        entry("posted", "voucher", "2025-12-31", [{ accountType: "revenue", debit: 0, credit: 7000 }]),
        entry("posted", "voucher", "2026-01-01", [{ accountType: "revenue", debit: 0, credit: 300 }]),
      ],
      2025
    );
    expect(p.netProfit).toBe(7000);
  });

  test("المستبعدات الموثقة: closing وtax_provision بالثابت المشترك", () => {
    expect([...YEAR_PROFIT_EXCLUDED_SOURCES]).toEqual(["closing", "tax_provision"]);
  });
});

describe("P2-8 — المسودة حية عند الطلب والاعتماد لحظة الحقيقة", () => {
  test("recomputeDraftComputation يعيد الاحتساب من الأرقام الحية بتعديلات المسودة", () => {
    // مسودة أُنشئت حين كان الربح 4782.981 (مجمّد بالقاعدة) ثم أُلغيت السجلات
    // فصار الحي −217.019 — العرض الحي يعيد الاحتساب لا يعرض المجمد
    const live = { netProfit: -217.019, revenue: 3000, expense: 3217.019 };
    const comp = recomputeDraftComputation("zakat", [], live);
    expect(comp.netProfit).toBe(-217.019);
    // خسارة لا تولد زكاة: الوعاء يُسوى إلى صفر
    expect(comp.base).toBe(0);
    expect(comp.amount).toBe(0);
  });

  test("الحي الموجب مع تعديلات المسودة: الوعاء والمخصص يُعاد حسابهما", () => {
    const live = { netProfit: 4782.981, revenue: 5000, expense: 217.019 };
    const comp = recomputeDraftComputation("zakat", [{ label: "تسوية", amount: 100 }], live);
    expect(comp.base).toBe(4882.981);
    expect(comp.amount).toBe(Math.round(4882.981 * 0.01 * 1000) / 1000);
    expect(comp.rate).toBe(0.01);
  });

  test("computeTax الأصلية سليمة (مرجع الجولة السابقة)", () => {
    const c = computeTax("zakat", 1000, []);
    expect(c.amount).toBe(10);
    const f = computeTax("foreign_tax", 1000, []);
    expect(f.amount).toBe(150);
  });
});
