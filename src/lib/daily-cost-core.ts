// ============================================================
// ConTrack Online — ق4: نواة نقية لتقرير مصروفات المشروع يوم بيوم
// (docs/project-controls-design.md §9 — نقية بلا Prisma ولا React)
// النص الحرفي §3: «أسطر مشتقة من Voucher (payment, مصروف, لا cancelled)
//   + عمالة مشتقة من ق2 + مواد من StockDocLine = اليوم الكامل للمشروع».
// G9: اشتقاق خالص — صفر جداول، قراءة حصراً (مقترحات لا أفعال).
// ============================================================

import { r3 } from "./contrack-core";
import type { LaborCostRow, LaborCostUnassignedRow } from "./labor-cost-core";

export interface DailyCostVoucher {
  vdate: string; // YYYY-MM-DD
  amount: number;
  cancelled: boolean;
}

export interface DailyCostStockDoc {
  vdate: string; // YYYY-MM-DD
  /** الاتجاه المُطبَّع من المسار: إذن الصرف kind=issue ⇒ issue · المرتجع kind=entry + entrySource=return ⇒ return */
  direction: "issue" | "return";
  status: string; // posted | cancelled
  linesTotal: number; // Σ أسطر الإذن amount — يُجمع قبل النواة
}

export interface DailyCostDay {
  date: string; // YYYY-MM-DD تصاعدياً
  vouchers: number;
  materials: number; // صرف − مرتجع
  labor: number;
  total: number; // vouchers + materials + labor (الهوية الحسابية)
  voucherCount: number;
  docCount: number;
  employeeCount: number; // عدد الموظفين الفريدين بعمالة اليوم
}

export interface DailyCostResult {
  days: DailyCostDay[];
  totals: { vouchers: number; materials: number; labor: number; total: number };
  unassigned: LaborCostUnassignedRow[]; // خارج العقد — الفجوة تُرى لا تُخفى (§2.3-2)
  unassignedTotal: number;
}

/** اليوم داخل النطاق الشامل الطرفين */
function inRange(date: string, from: string, to: string): boolean {
  return Boolean(date) && date >= from && date <= to;
}

/**
 * الدمج الثلاثي باليوم: السندات المصروفية + المواد (صرف − مرتجع) + العمالة.
 * laborRows من laborCostByDay (ق2) — أسطر العقد حصراً؛ unassigned تمر شفافة للعرض المستقل.
 */
export function buildDailyCost(input: {
  vouchers: DailyCostVoucher[];
  stockDocs: DailyCostStockDoc[];
  laborRows: LaborCostRow[];
  laborUnassigned: LaborCostUnassignedRow[];
  from: string;
  to: string;
}): DailyCostResult {
  const dayMap = new Map<string, DailyCostDay>();

  // السندات: payment غير ملغى بحساب مصروف (الترشيح الخادمي قبل النواة — النواة تدافع أيضًا)
  for (const v of input.vouchers) {
    if (v.cancelled) continue;
    if (!inRange(v.vdate, input.from, input.to)) continue;
    const amount = Math.max(0, Number(v.amount) || 0);
    if (amount <= 0) continue;
    const day = dayMap.get(v.vdate) ?? {
      date: v.vdate, vouchers: 0, materials: 0, labor: 0, total: 0, voucherCount: 0, docCount: 0, employeeCount: 0,
    };
    day.vouchers = r3(day.vouchers + amount);
    day.voucherCount += 1;
    dayMap.set(v.vdate, day);
  }

  // المواد: إذن الصرف يضيف والمرتجع يخصم — الملغى مستبعد (posted حصراً)
  for (const d of input.stockDocs) {
    if (d.status !== "posted") continue;
    if (d.direction !== "issue" && d.direction !== "return") continue;
    if (!inRange(d.vdate, input.from, input.to)) continue;
    const total = Math.max(0, Number(d.linesTotal) || 0);
    if (total <= 0) continue;
    const day = dayMap.get(d.vdate) ?? {
      date: d.vdate, vouchers: 0, materials: 0, labor: 0, total: 0, voucherCount: 0, docCount: 0, employeeCount: 0,
    };
    day.materials = r3(day.materials + (d.direction === "issue" ? total : -total));
    day.docCount += 1;
    dayMap.set(d.vdate, day);
  }

  // العمالة: من laborCostByDay (ق2) — أسطر العقد حصراً
  const employeesByDate = new Map<string, Set<number>>();
  for (const r of input.laborRows) {
    if (!inRange(r.date, input.from, input.to)) continue;
    const day = dayMap.get(r.date) ?? {
      date: r.date, vouchers: 0, materials: 0, labor: 0, total: 0, voucherCount: 0, docCount: 0, employeeCount: 0,
    };
    day.labor = r3(day.labor + r.amount);
    const set = employeesByDate.get(r.date) ?? new Set<number>();
    for (const e of r.employees) set.add(e.id);
    employeesByDate.set(r.date, set);
    dayMap.set(r.date, day);
  }
  for (const [date, set] of employeesByDate) {
    const day = dayMap.get(date);
    if (day) day.employeeCount = set.size;
  }

  // أيام فارغة لا صفوف لها — والترتيب تصاعدي
  const days = [...dayMap.values()]
    .filter((d) => d.vouchers !== 0 || d.materials !== 0 || d.labor !== 0)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((d) => ({ ...d, total: r3(d.vouchers + d.materials + d.labor) }));

  const totals: { vouchers: number; materials: number; labor: number; total: number } = {
    vouchers: r3(days.reduce((s, d) => s + d.vouchers, 0)),
    materials: r3(days.reduce((s, d) => s + d.materials, 0)),
    labor: r3(days.reduce((s, d) => s + d.labor, 0)),
    total: 0,
  };
  totals.total = r3(totals.vouchers + totals.materials + totals.labor);

  const unassigned = input.laborUnassigned
    .filter((u) => inRange(u.date, input.from, input.to))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const unassignedTotal = r3(unassigned.reduce((s, u) => s + u.amount, 0));

  return { days, totals, unassigned, unassignedTotal };
}
