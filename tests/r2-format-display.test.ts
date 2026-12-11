/**
 * اختبارات الجولة R2 — دوال تنسيق العرض النقية (المهام 3 و4) وخصائص حقول عتبات
 * EVM (المهمة 2).
 *
 * formatKwd: الدينار الكويتي يقرّب لثلاث خانات عشرية (قانون البنك المركزي الكويتي)
 * دائمًا وطمس قمامة float32 — وformatPct تلحق «%» بالقيمة النسبية بإسقاط الأصفار
 * الزائدة — وformatKuwaitDate تحول قيمة ISO إلى عرض dd/mm/yyyy الاصطلاح الكويتي.
 * عرض فقط: الدوال نصية حصرًا ولا تُمس أي قيمة مخزنة أو حقل إدخال.
 *
 * خصائص الحقول: حقلا أدنى SPI وأدنى CPI في كارت عتبات EVM بـ step="any"
 * (شبكة 0.01 كانت تعلّم 0.95 stepMismatch رغم صحته) مع بقاء min/max كما هما —
 * يُثبت بعقد مصدر الملف نفسه (نقي بلا React rendering — أسلوب round6-p0-0).
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { formatKuwaitDate, formatKwd, formatPct } from "@/lib/format-display";

const ROOT = join(import.meta.dir, "..");

function readSrc(rel: string): string {
  return readFileSync(join(ROOT, rel), "utf8");
}

// ==================== formatKwd — ثلاث خانات دائمًا وطمس قمامة float32 ====================

describe("R2 المهمة 3 — formatKwd: ثلاث خانات عشرية دائمًا (الدينار الكويتي)", () => {
  test("كل مبلغ يعرض بثلاث خانات — 0.150 لا 0.15", () => {
    expect(formatKwd(0.15)).toBe("0.150");
    expect(formatKwd(0)).toBe("0.000");
    expect(formatKwd(1)).toBe("1.000");
    expect(formatKwd(1234.5)).toBe("1234.500");
    expect(formatKwd(1234.56789)).toBe("1234.568");
    expect(formatKwd(-2.5)).toBe("-2.500");
    expect(formatKwd(1000000)).toBe("1000000.000");
  });

  test("قمامة float32 تُطمس — 0.15000000596046448 تُعرض 0.150", () => {
    expect(formatKwd(0.15000000596046448)).toBe("0.150");
    expect(formatKwd(0.1499999985098815)).toBe("0.150");
    expect(formatKwd(1234.5600000000001)).toBe("1234.560");
    expect(formatKwd(999.9999999999999)).toBe("1000.000");
  });

  test("غير المحدود يعرض 0.000 — لا تسرّب NaN/Infinity للواجهة", () => {
    expect(formatKwd(Number.NaN)).toBe("0.000");
    expect(formatKwd(Number.POSITIVE_INFINITY)).toBe("0.000");
    expect(formatKwd(Number.NEGATIVE_INFINITY)).toBe("0.000");
  });
});

// ==================== formatPct — تُلحق «%» وتسقط الأصفار الزائدة ====================

describe("R2 المهمة 3 — formatPct: نسبة من قيمة نسبية بعلامة %", () => {
  test("تلحق % بالقيمة المضروبة بمئة — 0.95 تُعرض 95%", () => {
    expect(formatPct(0.95)).toBe("95%");
    expect(formatPct(0)).toBe("0%");
    expect(formatPct(1)).toBe("100%");
    expect(formatPct(0.025)).toBe("2.5%");
    expect(formatPct(-0.05)).toBe("-5%");
    expect(formatPct(0.9555)).toBe("95.55%");
  });

  test("الأصفار الزائدة تُسقط بعد الفاصلة — 95.5% لا 95.50%", () => {
    expect(formatPct(0.955)).toBe("95.5%");
    expect(formatPct(0.955)).not.toBe("95.50%");
    expect(formatPct(0.955, 1)).toBe("95.5%");
    expect(formatPct(0.95, 1)).toBe("95%");
    expect(formatPct(0.1234)).toBe("12.34%");
  });

  test("قمامة float32 تُطمس وغير المحدود يعرض 0%", () => {
    expect(formatPct(0.1499999985098815)).toBe("15%");
    expect(formatPct(0.9500000000000001)).toBe("95%");
    expect(formatPct(Number.NaN)).toBe("0%");
    expect(formatPct(Number.POSITIVE_INFINITY)).toBe("0%");
  });

  test("كل مخرجاتها تنتهي بـ % حرفيًا", () => {
    for (const v of [0, 0.5, 0.95, 1, 2.5, -0.1, 0.1234]) {
      expect(formatPct(v).endsWith("%")).toBe(true);
    }
  });
});

// ==================== formatKuwaitDate — dd/mm/yyyy من قيمة ISO ====================

describe("R2 المهمة 4 — formatKuwaitDate: التاريخ المختار بصيغة dd/mm/yyyy من ISO", () => {
  test("قيمة ISO المخزنة تُعرض بالاصطلاح الكويتي — لا تغيير في القيمة المخزنة نفسها", () => {
    expect(formatKuwaitDate("2026-01-15")).toBe("15/01/2026");
    expect(formatKuwaitDate("2026-12-31")).toBe("31/12/2026");
    expect(formatKuwaitDate("2026-01-05")).toBe("05/01/2026");
    expect(formatKuwaitDate("2024-02-29")).toBe("29/02/2024");
  });

  test("ISO بامتداد وقت يكفي مقطع التاريخ فيه", () => {
    expect(formatKuwaitDate("2026-01-15T10:00:00.000Z")).toBe("15/01/2026");
    expect(formatKuwaitDate("2026-01-15T00:00:00Z")).toBe("15/01/2026");
  });

  test("الفارغ وغير المطابق يعطيان \"\" — والحقل يعرض «—» مكانه", () => {
    expect(formatKuwaitDate("")).toBe("");
    expect(formatKuwaitDate(null)).toBe("");
    expect(formatKuwaitDate(undefined)).toBe("");
    expect(formatKuwaitDate("not-a-date")).toBe("");
    expect(formatKuwaitDate("2026-1-5")).toBe("");
  });
});

// ==================== خصائص حقول عتبات EVM — step="any" وmin/max كما هما ====================

/** مقطع حقل الإدخال من مصدر company-tab بين id و/> — عقد المصدر نفسه */
function inputBlock(source: string, id: string): string {
  const start = source.indexOf(`id="${id}"`);
  expect(start).toBeGreaterThan(-1);
  const end = source.indexOf("/>", start);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

describe("R2 المهمة 2 — حقلا أدنى SPI وأدنى CPI بـ step=\"any\" وmin/max كما هما", () => {
  const source = readSrc("src/components/contrack/settings/company-tab.tsx");

  test("أدنى SPI: step=\"any\" بعد الإصلاح — لا أثر لشبكة 0.01 المعلِّمة لـ 0.95", () => {
    const block = inputBlock(source, "s-evm-spi");
    expect(block).toContain('step="any"');
    expect(block).not.toContain('step="0.01"');
  });

  test("أدنى CPI: step=\"any\" بعد الإصلاح — لا أثر لشبكة 0.01 المعلِّمة لـ 0.95", () => {
    const block = inputBlock(source, "s-evm-cpi");
    expect(block).toContain('step="any"');
    expect(block).not.toContain('step="0.01"');
  });

  test("min=\"0.001\" وmax=\"1\" كما هما في الحقلين — والقيمة الافتراضية 0.95 لم تُمس", () => {
    for (const id of ["s-evm-spi", "s-evm-cpi"]) {
      const block = inputBlock(source, id);
      expect(block).toContain('min="0.001"');
      expect(block).toContain('max="1"');
      expect(block).toContain("type=\"number\"");
    }
    // القيم الافتراضية في الحقلين كما كانت — evmSpiMin/evmCpiMin ?? 0.95
    expect(source.match(/form\.evmSpiMin \?\? 0\.95/g)!.length).toBe(2); // قيمة الإدخال + العرض النسبي
    expect(source.match(/form\.evmCpiMin \?\? 0\.95/g)!.length).toBe(2);
  });

  test("حقل أقصى تأخر بند (يومًا) step=\"1\" لم يُمس — صحيح على شبكته أصلًا", () => {
    const block = inputBlock(source, "s-evm-delay");
    expect(block).toContain('step="1"');
    expect(block).not.toContain('step="any"');
  });
});

// ==================== العرض المنسق داخل company-tab — عرض فقط بلا مساس بالإدخال ====================

describe("R2 المهام 3 و4 — مواضع العرض المنسق في كروت الإعدادات", () => {
  const source = readSrc("src/components/contrack/settings/company-tab.tsx");

  test("formatKwd وformatPct وformatKuwaitDate مستخدمة في العرض داخل company-tab", () => {
    expect(source).toContain("formatKwd(");
    expect(source).toContain("formatPct(");
    expect(source).toContain("formatKuwaitDate(");
    // وحدة الدينار بجوار المبالغ وبالنسب علامة %
    expect(source).toContain("} د.ك</p>");
    // العرض النصي للتاريخ بصيغة dd/mm/yyyy بجانب الحقل
    expect(source).toContain("بصيغة dd/mm/yyyy:");
  });

  test("حقول الإدخال الرقمية في كارت الإعدادات المالية لم تتغير — step=\"0.001\" كما كانت", () => {
    // قيمة رسوم البنك والرصيدان الافتتاحيان: إدخال كما هو — العرض المنسق تلميح منفصل تحته
    for (const id of ["s-fee", "s-ob-bank", "s-ob-cash"]) {
      const block = inputBlock(source, id);
      expect(block).toContain('step="0.001"');
    }
    // حقل تاريخ الرصيد الافتتاحي: type=date وقيمته ISO كما هي (slice 0..10)
    const dateBlock = inputBlock(source, "s-ob-date");
    expect(dateBlock).toContain('type="date"');
    expect(dateBlock).toContain('(form.openingBalanceDate || "").slice(0, 10)');
  });
});
