// ============================================================
// ConTrack Online — ق2: نواة نقية للتوزيع اليومي للرواتب على العقود
// (docs/project-controls-design.md §7 — نقية بلا Prisma ولا React)
// الصيغة الموثقة §2.2 حرفياً:
//   تكلفة اليوم للموظف على عقد = (أجر الشهر ÷ المقام) × [حضور اليوم] × [تكليف العقد يومها]
// قرارا §2.3 يظلان بيد المالك — والتنفيذ بالافتراضين الموثقين:
//   1) مقام القسمة ÷30 (الافتراض المقترح) — ثابت معلن قابل للتبديل بسطر.
//   2) حضور بلا تكليف سارٍ ⇒ سلة «غير مخصص» — لا توزيع تلقائي (فجوة تُرى لا تُخفى).
// G9: اشتقاق خالص — لا حالة مخزنة ولا عدادات.
// ============================================================

import { r3 } from "./contrack-core";
import { effectiveMonthlyRate } from "./hr-labor-core";

/** قرار §2.3-1 — مقام القسمة اليومي: ÷30 الافتراض المقترح الموثق (قابل للتبديل بسطر عند قرار المالك) */
export const LABOR_DAY_DIVISOR = 30;

export interface LaborCostEmployee {
  id: number;
  name: string;
  paymentBasis: string; // monthly | daily
  salary: number; // الأساسي الشهري
  monthlyCostRate: number; // HR-3 — التكلفة الشهرية على الشركة (0 ⇒ افتراضي الراتب الأساسي)
  dailyRate: number; // لأساس الأجر اليومي
}

export interface LaborCostAttendance {
  employeeId: number;
  workDate: string; // YYYY-MM-DD
  status: string; // present فقط يُحمَّل (§2.2 حرفياً)
}

export interface LaborCostAssignment {
  employeeId: number;
  contractId: number;
  allocationPct: number;
  startDate: string; // "" = مفتوح الطرف
  endDate: string; // "" = مفتوح الطرف
  status: string; // سارية فقط تُحتسب
}

export interface LaborCostEmployeeRef {
  id: number;
  name: string;
}

export interface LaborCostRow {
  date: string; // YYYY-MM-DD
  contractId: number;
  amount: number;
  employees: LaborCostEmployeeRef[];
}

export interface LaborCostUnassignedRow {
  date: string; // YYYY-MM-DD
  amount: number; // التكلفة الكاملة 100% — لا توزيع تلقائي (§2.3-2)
  employees: LaborCostEmployeeRef[];
}

export interface LaborCostResult {
  rows: LaborCostRow[]; // مرتبة بالتاريخ تصاعدياً ثم contractId
  unassigned: LaborCostUnassignedRow[]; // مرتبة بالتاريخ تصاعدياً
  totalByContract: { contractId: number; amount: number }[];
  unassignedTotal: number;
  grandTotal: number; // rows + unassigned
}

/** التكلفة اليومية للموظف قبل النسبة: monthly ⇒ effectiveMonthlyRate ÷ المقام · daily ⇒ dailyRate مباشرة */
export function effectiveDailyRate(emp: LaborCostEmployee, divisor: number = LABOR_DAY_DIVISOR): number {
  const d = Math.max(1, Number(divisor) || LABOR_DAY_DIVISOR);
  if (emp.paymentBasis === "daily") return r3(Math.max(0, Number(emp.dailyRate) || 0));
  return r3(effectiveMonthlyRate(emp) / d);
}

/** هل التكليف يغطي اليوم؟ — «سارية» + نافذة التواريخ (فارغ = مفتوح الطرف) */
export function assignmentCoversDay(a: LaborCostAssignment, day: string): boolean {
  if (a.status && a.status !== "سارية") return false;
  if (!day) return false;
  if (a.startDate && a.startDate > day) return false;
  if (a.endDate && a.endDate < day) return false;
  return true;
}

/** توليد قائمة أيام النطاق الشاملة الطرفين تصاعدياً — YYYY-MM-DD معجمياً مرتب */
export function laborCostDays(from: string, to: string): string[] {
  if (!from || !to || from > to) return [];
  const days: string[] = [];
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  // سقف سلامة دفاعي — سنة كاملة
  for (let d = start; d <= end && days.length < 366; d = new Date(d.getTime() + 86400000)) {
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

/**
 * المشتق اليومي: لكل حضور present داخل النطاق — توزيع على العقود المغطاة
 * بعقدٍ محوره أعلى نسبة، وما لم يُغطَّ بأي عقد إلى سلة «غير مخصص» بالكامل.
 */
export function laborCostByDay(input: {
  employees: LaborCostEmployee[];
  attendances: LaborCostAttendance[];
  assignments: LaborCostAssignment[];
  from: string;
  to: string;
}): LaborCostResult {
  const empById = new Map(input.employees.map((e) => [e.id, e]));
  const rowsMap = new Map<string, LaborCostRow>(); // key: date|contractId
  const unassignedMap = new Map<string, LaborCostUnassignedRow>(); // key: date

  const present = input.attendances
    .filter((a) => a.status === "present" && a.workDate >= input.from && a.workDate <= input.to)
    .sort((a, b) => (a.workDate === b.workDate ? a.employeeId - b.employeeId : a.workDate < b.workDate ? -1 : 1));

  for (const att of present) {
    const emp = empById.get(att.employeeId);
    if (!emp) continue;
    const dayCost = effectiveDailyRate(emp);

    // التكليفات المغطاة لليوم — بعقد محوره أعلى نسبة (تعدد التكليفات للعقد الواحد لا يجمع)
    const pctByContract = new Map<number, number>();
    for (const a of input.assignments) {
      if (a.employeeId !== att.employeeId) continue;
      if (!assignmentCoversDay(a, att.workDate)) continue;
      const pct = Math.max(0, Number(a.allocationPct) || 0);
      if (pct <= 0) continue;
      const cur = pctByContract.get(a.contractId) ?? 0;
      if (pct > cur) pctByContract.set(a.contractId, pct);
    }

    if (pctByContract.size === 0) {
      // قرار §2.3-2 بالنص الحرفي: حضور بلا تكليف سارٍ ⇒ «غير مخصص» — لا توزيع تلقائي
      const row = unassignedMap.get(att.workDate) ?? { date: att.workDate, amount: 0, employees: [] };
      row.amount = r3(row.amount + dayCost);
      row.employees.push({ id: emp.id, name: emp.name });
      unassignedMap.set(att.workDate, row);
      continue;
    }

    const contracts = [...pctByContract.entries()].sort((a, b) => a[0] - b[0]);
    let loaded = 0;
    for (const [contractId, pct] of contracts) {
      const amount = r3(dayCost * (pct / 100));
      loaded += amount;
      const key = `${att.workDate}|${contractId}`;
      const row = rowsMap.get(key) ?? { date: att.workDate, contractId, amount: 0, employees: [] };
      row.amount = r3(row.amount + amount);
      row.employees.push({ id: emp.id, name: emp.name });
      rowsMap.set(key, row);
    }
    // الجزء غير المغطى من يوم الموظف (100% − Σ المحمّل) إلى السلة أيضاً — اتساق طبقتي
    // اليومي/الشهري (unallocatedOf الشهرية: rate×100% − ∑ الأسطر) — الفجوة تُرى لا تُخفى
    const remainder = r3(Math.max(0, dayCost - loaded));
    if (remainder > 0) {
      const row = unassignedMap.get(att.workDate) ?? { date: att.workDate, amount: 0, employees: [] };
      row.amount = r3(row.amount + remainder);
      row.employees.push({ id: emp.id, name: emp.name });
      unassignedMap.set(att.workDate, row);
    }
  }

  const rows = [...rowsMap.values()].sort((a, b) => (a.date === b.date ? a.contractId - b.contractId : a.date < b.date ? -1 : 1));
  const unassigned = [...unassignedMap.values()].sort((a, b) => (a.date < b.date ? -1 : 1));

  const byContract = new Map<number, number>();
  for (const r of rows) byContract.set(r.contractId, r3((byContract.get(r.contractId) ?? 0) + r.amount));
  const totalByContract = [...byContract.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([contractId, amount]) => ({ contractId, amount }));

  const assignedTotal = r3(totalByContract.reduce((s, r) => s + r.amount, 0));
  const unassignedTotal = r3(unassigned.reduce((s, r) => s + r.amount, 0));
  return { rows, unassigned, totalByContract, unassignedTotal, grandTotal: r3(assignedTotal + unassignedTotal) };
}
