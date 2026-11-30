import { describe, expect, test } from "bun:test";

import {
  LABOR_DAY_DIVISOR,
  assignmentCoversDay,
  effectiveDailyRate,
  laborCostByDay,
  laborCostDays,
  type LaborCostAssignment,
  type LaborCostAttendance,
  type LaborCostEmployee,
} from "../src/lib/labor-cost-core";

const empMonthly = (over: Partial<LaborCostEmployee> = {}): LaborCostEmployee => ({
  id: 1,
  name: "موظف شهري",
  paymentBasis: "monthly",
  salary: 3000,
  monthlyCostRate: 0,
  dailyRate: 0,
  ...over,
});

const att = (employeeId: number, workDate: string, status = "present"): LaborCostAttendance => ({
  employeeId,
  workDate,
  status,
});

const asg = (over: Partial<LaborCostAssignment> = {}): LaborCostAssignment => ({
  employeeId: 1,
  contractId: 10,
  allocationPct: 100,
  startDate: "",
  endDate: "",
  status: "سارية",
  ...over,
});

describe("labor-cost-core — ق2 التوزيع اليومي للرواتب (§7)", () => {
  test("ثابت المقام يحمل الافتراض الموثق ÷30", () => {
    expect(LABOR_DAY_DIVISOR).toBe(30);
  });

  test("القسمة على 30: راتب 3000 ⇒ يوم 100", () => {
    expect(effectiveDailyRate(empMonthly({ salary: 3000 }))).toBe(100);
  });

  test("monthlyCostRate يغلِب الراتب الأساسي (effectiveMonthlyRate القائمة)", () => {
    expect(effectiveDailyRate(empMonthly({ salary: 3000, monthlyCostRate: 3600 }))).toBe(120);
  });

  test("الأجر اليومي المباشر: paymentBasis=daily ⇒ dailyRate كما هو", () => {
    expect(effectiveDailyRate(empMonthly({ paymentBasis: "daily", dailyRate: 25, salary: 9000 }))).toBe(25);
  });

  test("الأجر اليومي صفر ⇒ فجوة مرئية (صفر لا افتراض)", () => {
    expect(effectiveDailyRate(empMonthly({ paymentBasis: "daily", dailyRate: 0 }))).toBe(0);
  });

  test("assignmentCoversDay: سارية بنافذة مفتوحة تغطي كل يوم", () => {
    expect(assignmentCoversDay(asg(), "2026-01-15")).toBe(true);
  });

  test("assignmentCoversDay: خارج النافذة المغلقة لا يغطي", () => {
    expect(assignmentCoversDay(asg({ startDate: "2026-01-10", endDate: "2026-01-20" }), "2026-01-09")).toBe(false);
    expect(assignmentCoversDay(asg({ startDate: "2026-01-10", endDate: "2026-01-20" }), "2026-01-21")).toBe(false);
    expect(assignmentCoversDay(asg({ startDate: "2026-01-10", endDate: "2026-01-20" }), "2026-01-15")).toBe(true);
  });

  test("assignmentCoversDay: منتهية لا تُحتسب", () => {
    expect(assignmentCoversDay(asg({ status: "منتهية" }), "2026-01-15")).toBe(false);
  });

  test("laborCostDays: النطاق شامل الطرفين تصاعدياً", () => {
    expect(laborCostDays("2026-01-30", "2026-02-02")).toEqual(["2026-01-30", "2026-01-31", "2026-02-01", "2026-02-02"]);
    expect(laborCostDays("2026-02-10", "2026-02-05")).toEqual([]);
  });

  test("present فقط يُحمَّل — absent/leave/holiday صفر أثر", () => {
    const res = laborCostByDay({
      employees: [empMonthly()],
      attendances: [att(1, "2026-02-01", "present"), att(1, "2026-02-02", "absent"), att(1, "2026-02-03", "leave")],
      assignments: [asg()],
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].date).toBe("2026-02-01");
    expect(res.rows[0].amount).toBe(100);
    expect(res.grandTotal).toBe(100);
  });

  test("النسبة × اليوم: 50% على عقد 10 ⇒ 50", () => {
    const res = laborCostByDay({
      employees: [empMonthly({ salary: 3000 })],
      attendances: [att(1, "2026-02-01")],
      assignments: [asg({ contractId: 10, allocationPct: 50 })],
      from: "2026-02-01",
      to: "2026-02-01",
    });
    expect(res.rows[0].contractId).toBe(10);
    expect(res.rows[0].amount).toBe(50);
  });

  test("التعدد عبر العقود: 50% لكل عقد ⇒ 50 + 50", () => {
    const res = laborCostByDay({
      employees: [empMonthly({ salary: 3000 })],
      attendances: [att(1, "2026-02-01")],
      assignments: [asg({ contractId: 10, allocationPct: 50 }), asg({ contractId: 20, allocationPct: 50 })],
      from: "2026-02-01",
      to: "2026-02-01",
    });
    expect(res.rows.map((r) => [r.contractId, r.amount])).toEqual([
      [10, 50],
      [20, 50],
    ]);
    expect(res.grandTotal).toBe(100);
  });

  test("تعدد التكليفات للعقد الواحد لا يجمع — أعلى نسبة حاكمة (لا تعمية مزدوجة)", () => {
    const res = laborCostByDay({
      employees: [empMonthly({ salary: 3000 })],
      attendances: [att(1, "2026-02-01")],
      assignments: [asg({ contractId: 10, allocationPct: 30 }), asg({ contractId: 10, allocationPct: 70 })],
      from: "2026-02-01",
      to: "2026-02-01",
    });
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].amount).toBe(70);
  });

  test("حضور بلا تكليف سارٍ ⇒ سلة «غير مخصص» بالكامل 100% — لا توزيع تلقائي (§2.3-2)", () => {
    const res = laborCostByDay({
      employees: [empMonthly({ salary: 3000 }), empMonthly({ id: 2, name: "ثانٍ", salary: 1500 })],
      attendances: [att(1, "2026-02-01"), att(2, "2026-02-01")],
      assignments: [],
      from: "2026-02-01",
      to: "2026-02-01",
    });
    expect(res.rows).toHaveLength(0);
    expect(res.unassigned).toHaveLength(1);
    expect(res.unassigned[0].amount).toBe(150);
    expect(res.unassigned[0].employees.map((e) => e.id)).toEqual([1, 2]);
    expect(res.unassignedTotal).toBe(150);
    expect(res.grandTotal).toBe(150);
  });

  test("تكليف منتهي لا يحمل ⇒ السلة غير المخصص (الفجوة تُرى لا تُخفى)", () => {
    const res = laborCostByDay({
      employees: [empMonthly({ salary: 3000 })],
      attendances: [att(1, "2026-02-01")],
      assignments: [asg({ status: "منتهية" })],
      from: "2026-02-01",
      to: "2026-02-01",
    });
    expect(res.rows).toHaveLength(0);
    expect(res.unassignedTotal).toBe(100);
  });

  test("النطاق يحصر الأيام — خارج النطاق مستبعد", () => {
    const res = laborCostByDay({
      employees: [empMonthly()],
      attendances: [att(1, "2026-02-01"), att(1, "2026-02-15"), att(1, "2026-03-01")],
      assignments: [asg()],
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(res.rows.map((r) => r.date)).toEqual(["2026-02-01", "2026-02-15"]);
    expect(res.grandTotal).toBe(200);
  });

  test("تقريب r3 عبر الأيام — أجر 1000.005÷30 يبقى ضمن r3", () => {
    const res = laborCostByDay({
      employees: [empMonthly({ salary: 1000.005 })],
      attendances: [att(1, "2026-02-01")],
      assignments: [asg({ allocationPct: 100 })],
      from: "2026-02-01",
      to: "2026-02-01",
    });
    expect(res.rows[0].amount).toBeCloseTo(33.334, 2);
  });

  test("totalByContract بالهوية الحسابية مع غير المخصص", () => {
    const res = laborCostByDay({
      employees: [empMonthly({ salary: 3000 })],
      attendances: [att(1, "2026-02-01"), att(1, "2026-02-02")],
      assignments: [asg({ contractId: 10, allocationPct: 60 })],
      from: "2026-02-01",
      to: "2026-02-02",
    });
    expect(res.totalByContract).toEqual([{ contractId: 10, amount: 120 }]);
    expect(res.unassignedTotal).toBe(80);
    expect(res.grandTotal).toBe(200);
  });
});
