import { describe, expect, test } from "bun:test";

import { buildDailyCost, type DailyCostStockDoc, type DailyCostVoucher } from "../src/lib/daily-cost-core";
import type { LaborCostRow, LaborCostUnassignedRow } from "../src/lib/labor-cost-core";

const vch = (vdate: string, amount: number, cancelled = false): DailyCostVoucher => ({ vdate, amount, cancelled });

const doc = (vdate: string, direction: "issue" | "return", linesTotal: number, status = "posted"): DailyCostStockDoc => ({
  vdate,
  direction,
  status,
  linesTotal,
});

const labor = (date: string, amount: number, employees: number[] = [1]): LaborCostRow => ({
  date,
  contractId: 10,
  amount,
  employees: employees.map((id) => ({ id, name: `موظف ${id}` })),
});

const unassigned = (date: string, amount: number): LaborCostUnassignedRow => ({ date, amount, employees: [{ id: 9, name: "بلا تكليف" }] });

const RANGE = { from: "2026-02-01", to: "2026-02-28" };

describe("daily-cost-core — ق4 مصروفات المشروع يوم بيوم (§9)", () => {
  test("الدمج الثلاثي باليوم الواحد: سند + مواد + عمالة ⇒ total بالهوية الحسابية", () => {
    const res = buildDailyCost({
      vouchers: [vch("2026-02-05", 200)],
      stockDocs: [doc("2026-02-05", "issue", 300)],
      laborRows: [labor("2026-02-05", 100)],
      laborUnassigned: [],
      ...RANGE,
    });
    expect(res.days).toHaveLength(1);
    const d = res.days[0];
    expect(d.date).toBe("2026-02-05");
    expect(d.vouchers).toBe(200);
    expect(d.materials).toBe(300);
    expect(d.labor).toBe(100);
    expect(d.total).toBe(600);
    expect(d.voucherCount).toBe(1);
    expect(d.docCount).toBe(1);
    expect(d.employeeCount).toBe(1);
    expect(res.totals).toEqual({ vouchers: 200, materials: 300, labor: 100, total: 600 });
  });

  test("المرتجع يخصم من المواد — ونطاق الأيام يفصل الأيام", () => {
    const res = buildDailyCost({
      vouchers: [],
      stockDocs: [doc("2026-02-05", "issue", 300), doc("2026-02-08", "return", 80)],
      laborRows: [],
      laborUnassigned: [],
      ...RANGE,
    });
    expect(res.days.map((d) => [d.date, d.materials, d.docCount])).toEqual([
      ["2026-02-05", 300, 1],
      ["2026-02-08", -80, 1],
    ]);
    expect(res.totals.materials).toBe(220);
  });

  test("السند الملغى والإذن الملغى مستبعدان", () => {
    const res = buildDailyCost({
      vouchers: [vch("2026-02-05", 200, true)],
      stockDocs: [doc("2026-02-05", "issue", 300, "cancelled")],
      laborRows: [],
      laborUnassigned: [],
      ...RANGE,
    });
    expect(res.days).toHaveLength(0);
    expect(res.totals.total).toBe(0);
  });

  test("خارج النطاق مستبعد — ومن غير issue/return مستبعد", () => {
    const res = buildDailyCost({
      vouchers: [vch("2026-01-31", 500), vch("2026-03-01", 500)],
      stockDocs: [doc("2026-02-05", "transfer", 999), doc("2026-03-02", "issue", 999)],
      laborRows: [labor("2026-02-29", 50)],
      laborUnassigned: [],
      ...RANGE,
    });
    expect(res.days).toHaveLength(0);
    expect(res.totals.total).toBe(0);
  });

  test("يوم بلا حركة لا صف له — والترتيب تصاعدي", () => {
    const res = buildDailyCost({
      vouchers: [vch("2026-02-10", 100)],
      stockDocs: [doc("2026-02-02", "issue", 50)],
      laborRows: [labor("2026-02-06", 25)],
      laborUnassigned: [],
      ...RANGE,
    });
    expect(res.days.map((d) => d.date)).toEqual(["2026-02-02", "2026-02-06", "2026-02-10"]);
    expect(res.totals).toEqual({ vouchers: 100, materials: 50, labor: 25, total: 175 });
  });

  test("سلة «غير مخصص» تمر شفافة للعرض المستقل — لا تختلط بأيام العقد", () => {
    const res = buildDailyCost({
      vouchers: [],
      stockDocs: [],
      laborRows: [labor("2026-02-05", 100)],
      laborUnassigned: [unassigned("2026-02-06", 75), unassigned("2026-01-30", 999)],
      ...RANGE,
    });
    expect(res.days).toHaveLength(1);
    expect(res.days[0].labor).toBe(100);
    expect(res.unassigned.map((u) => [u.date, u.amount])).toEqual([["2026-02-06", 75]]);
    expect(res.unassignedTotal).toBe(75);
    expect(res.totals.labor).toBe(100);
    expect(res.totals.total).toBe(100);
  });

  test("المواد السالبة الصافية (مرتجع أكبر من الصرف بيوم واحد) تظهر سالبة", () => {
    const res = buildDailyCost({
      vouchers: [],
      stockDocs: [doc("2026-02-05", "return", 120)],
      laborRows: [],
      laborUnassigned: [],
      ...RANGE,
    });
    expect(res.days[0].materials).toBe(-120);
    expect(res.days[0].total).toBe(-120);
    expect(res.totals.materials).toBe(-120);
  });

  test("عدّادات اليوم: موظفون فريدون لا أسطر مكررة", () => {
    const res = buildDailyCost({
      vouchers: [vch("2026-02-05", 10), vch("2026-02-05", 20)],
      stockDocs: [doc("2026-02-05", "issue", 30), doc("2026-02-05", "issue", 40)],
      laborRows: [labor("2026-02-05", 50, [1, 2]), labor("2026-02-05", 25, [1])],
      laborUnassigned: [],
      ...RANGE,
    });
    const d = res.days[0];
    expect(d.voucherCount).toBe(2);
    expect(d.docCount).toBe(2);
    expect(d.employeeCount).toBe(2);
    expect(d.labor).toBe(75);
    expect(d.total).toBe(175);
  });
});
