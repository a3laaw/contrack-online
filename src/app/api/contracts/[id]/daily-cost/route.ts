import { contractingOperationGuard } from "@/lib/contracting-operation-server";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authGuard, jsonError, ok } from "@/lib/api-utils";
import { buildDailyCost, type DailyCostStockDoc, type DailyCostVoucher } from "@/lib/daily-cost-core";
import { laborCostByDay } from "@/lib/labor-cost-core";
import { r3 } from "@/lib/contrack-core";

type P = { params: Promise<{ id: string }> };

const DAY_MS = 86400000;
const MAX_RANGE_DAYS = 366;
const DEFAULT_RANGE_DAYS = 30;

/**
 * ق4 — تقرير مصروفات المشروع يوم بيوم (docs/project-controls-design.md §9):
 * GET /api/contracts/[id]/daily-cost?from=&to=
 *  • من: السندات (payment غير ملغى بحساب مصروف) + المواد (صرف − مرتجع بإذن posted
 *    بعقد العقد — المرتجع kind=entry بـentrySource=return) + العمالة المشتقة من ق2
 *    (labor-cost-core: present × التكليف الساري بنافذته × المقام الموثق ÷30).
 *  • سلة «غير مخصص» (حضور بلا تكليف سارٍ أو نسبة غير مغطاة) تمر شفافة موسومة
 *    «خارج هذا العقد» — الفجوة تُرى لا تُخفى (قرار §2.3-2).
 *  • قراءة حصراً (مقترحات لا أفعال) — صفر جداول وصفر أعمدة: اشتقاق لحظي G9.
 */
export async function GET(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_contracts");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "history");
  if (entitlement) return entitlement;
  const { id: idStr } = await params;
  const contractId = Number(idStr);
  if (!Number.isFinite(contractId)) return jsonError("معرف غير صالح");

  const contract = await db.contract.findUnique({ where: { id: contractId }, select: { id: true } });
  if (!contract) return jsonError("العقد غير موجود", 404);

  // النطاق: from/to اختياريان بصيغة YYYY-MM-DD — الافتراضي آخر 30 يوماً — سقف 366 يوماً دفاعي
  const today = new Date().toISOString().slice(0, 10);
  const fromRaw = (req.nextUrl.searchParams.get("from") || "").trim();
  const toRaw = (req.nextUrl.searchParams.get("to") || "").trim();
  if ((fromRaw && !/^\d{4}-\d{2}-\d{2}$/.test(fromRaw)) || (toRaw && !/^\d{4}-\d{2}-\d{2}$/.test(toRaw))) {
    return jsonError("صيغة التاريخ غير صالحة — المطلوب YYYY-MM-DD");
  }
  const to = toRaw || today;
  const from = fromRaw || new Date(new Date(`${to}T00:00:00Z`).getTime() - (DEFAULT_RANGE_DAYS - 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);
  if (from > to) return jsonError("بداية النطاق بعد نهايته");
  const rangeDays = Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / DAY_MS) + 1;
  if (rangeDays > MAX_RANGE_DAYS) return jsonError(`نطاق التقرير يتجاوز ${MAX_RANGE_DAYS} يوماً — قسّم النطاق`);

  const [vouchers, stockDocs, attendances, employees, assignments] = await Promise.all([
    // السندات المصروفية للعقد: payment غير ملغى بحساب مصروف (صرف مصروف = accountId فقط — دلالة المخطط)
    db.voucher.findMany({
      where: { contractId, vtype: "payment", cancelled: false, accountId: { not: null }, vdate: { gte: from, lte: to } },
      select: { vdate: true, amount: true, cancelled: true },
    }),
    // المواد: إذن الصرف يضيف والمرتجع (entry + entrySource=return) يخصم — posted حصراً بعقد العقد (د7 G8)
    db.stockDoc.findMany({
      where: { contractId, status: "posted", vdate: { gte: from, lte: to }, kind: { in: ["issue", "entry"] } },
      select: { vdate: true, kind: true, entrySource: true, status: true, lines: { select: { amount: true } } },
    }),
    // الحضور بالنطاق (present فقط يُحمَّل داخل النواة) — كامل الشركة لصحة سلة غير المخصص
    db.employeeAttendance.findMany({
      where: { workDate: { gte: from, lte: to } },
      select: { employeeId: true, workDate: true, status: true },
    }),
    db.employee.findMany({
      select: { id: true, name: true, paymentBasis: true, salary: true, monthlyCostRate: true, dailyRate: true },
    }),
    // كل التكليفات (كامل الشركة) — سلة غير المخصص تحتاج معرفة تغطية أي عقد لا هذا العقد حصراً
    db.employeeAssignment.findMany({
      select: { employeeId: true, contractId: true, allocationPct: true, startDate: true, endDate: true, status: true },
    }),
  ]);

  const vInputs: DailyCostVoucher[] = vouchers.map((v) => ({
    vdate: v.vdate,
    amount: Number(v.amount),
    cancelled: v.cancelled,
  }));

  const docInputs: DailyCostStockDoc[] = stockDocs
    .map((d) => ({
      vdate: d.vdate,
      // التطبيع الموثق: issue ⇒ صرف · entry+entrySource=return ⇒ مرتجع — البقية مستبعدة بالنواة
      direction: d.kind === "issue" ? ("issue" as const) : d.kind === "entry" && d.entrySource === "return" ? ("return" as const) : ("other" as const),
      status: d.status,
      linesTotal: r3(d.lines.reduce((s, l) => s + Number(l.amount), 0)),
    }))
    .filter((d): d is DailyCostStockDoc => d.direction !== "other");

  const laborResult = laborCostByDay({
    employees: employees.map((e) => ({
      id: e.id,
      name: e.name,
      paymentBasis: e.paymentBasis,
      salary: Number(e.salary),
      monthlyCostRate: Number(e.monthlyCostRate),
      dailyRate: Number(e.dailyRate),
    })),
    attendances: attendances.map((a) => ({ employeeId: a.employeeId, workDate: a.workDate, status: a.status })),
    assignments: assignments.map((a) => ({
      employeeId: a.employeeId,
      contractId: a.contractId,
      allocationPct: Number(a.allocationPct),
      startDate: a.startDate,
      endDate: a.endDate,
      status: a.status,
    })),
    from,
    to,
  });

  // تقرير العقد: أسطر عمالة هذا العقد حصراً — وسلة غير المخصص تمر شفافة (خارج العقد)
  const contractLaborRows = laborResult.rows.filter((r) => r.contractId === contractId);

  const result = buildDailyCost({
    vouchers: vInputs,
    stockDocs: docInputs,
    laborRows: contractLaborRows,
    laborUnassigned: laborResult.unassigned,
    from,
    to,
  });

  return ok({
    range: { from, to },
    days: result.days,
    totals: result.totals,
    // الفجوة تُرى: حضور بلا تكليف سارٍ أو نسبة غير مغطاة — كامل الشركة (خارج هذا العقد)
    unassigned: result.unassigned,
    unassignedTotal: result.unassignedTotal,
  });
}
