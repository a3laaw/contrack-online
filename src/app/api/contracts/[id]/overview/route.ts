import { contractingOperationGuard } from "@/lib/contracting-operation-server";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authGuard, jsonError, ok } from "@/lib/api-utils";
import { EPS, filterReadyIpcLines, r3 } from "@/lib/contrack-core";
import { loadContractCore } from "@/lib/contrack-server";
import { computeSubPlan } from "@/lib/voucher-server";
import { subCertCostForContract } from "@/lib/sub-certificate-server";
import { accruedCostByContract, invoicedByContract } from "@/lib/profit-accrual-server";
import { computeAccruedProfit } from "@/lib/profit-accrual-core";
import { getContractMode } from "@/lib/contract-components-server";
import { occurrenceStatusOf } from "@/lib/maintenance-core";
import { cancelledVariantsMutable } from "@/lib/status-constants";

type P = { params: Promise<{ id: string }> };

/**
 * لوحة «نظرة عامة» للعقد — المرجع المكتبي: lifecycle_service.contract_dashboard (4891)
 * + extras_service.contract_settlement (295) + contract_sub_dues (354).
 * كل الأرصدة لحظية عبر loadContractCore (نفس محرك مركز العقد والتقارير — بلا تخزين).
 */

/** contract_timeline (lifecycle_service:382) حرفيًا */
function contractTimeline(startDate: string, endDate: string) {
  const out = { duration: 0, elapsed: 0, remaining: 0, percent: 0, timeStatus: "غير محدد" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return out;
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return out;
  const today = new Date();
  const day = (d: Date) => Math.floor(d.getTime() / 86400000);
  const duration = day(end) - day(start) + 1;
  if (duration <= 0) return out;
  const elapsed = today >= start ? Math.max(0, Math.min(duration, day(today) - day(start) + 1)) : 0;
  const remaining = Math.max(0, day(end) - day(today));
  const percent = today >= start ? Math.round(Math.min(100, Math.max(0, (elapsed / duration) * 100)) * 10) / 10 : 0;
  if (today < start) return { duration, elapsed: 0, remaining, percent: 0, timeStatus: "لم يبدأ بعد" };
  if (today > end) return { duration, elapsed, remaining: 0, percent: 100, timeStatus: "منتهي المدة" };
  return { duration, elapsed, remaining, percent, timeStatus: "جارٍ" };
}

export async function GET(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_contracts");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "history");
  if (entitlement) return entitlement;
  const { id: idStr } = await params;
  const contractId = Number(idStr);
  if (!Number.isFinite(contractId)) return jsonError("معرف غير صالح");

  const core = await loadContractCore(contractId);
  if (!core) return jsonError("العقد غير موجود", 404);
  const c = core.contract;

  const [payRows, subs, laborAllocs, stockDocs, maintPlans, maintOrders] = await Promise.all([
    db.voucher.findMany({
      where: { contractId, vtype: "payment", cancelled: false },
      select: { amount: true, partyType: true },
    }),
    db.subContract.findMany({
      where: { contractId, status: { notIn: cancelledVariantsMutable() } },
      select: { id: true, amount: true },
    }),
    // HR-3 — تكلفة العمالة المخصصة لهذا العقد من دفعات معتمدة/مدفوعة (تحليلي — د1)
    db.laborAllocation.findMany({
      where: { contractId, batch: { status: { in: ["approved", "paid"] } } },
      select: { amount: true, employee: { select: { name: true } } },
    }),
    // المخازن — تكلفة المواد وأذون الصرف/المرتجع المرحّلة على هذا العقد (لقطات مجففة — د8)
    db.stockDoc.findMany({
      where: { contractId, status: "posted", kind: { in: ["issue", "entry"] } },
      orderBy: [{ vdate: "desc" }, { id: "desc" }],
      take: 50,
      select: { docNumber: true, kind: true, entrySource: true, vdate: true, totalAmount: true },
    }),
    // الصيانة والتشغيل — خطة العقد وأوامره (كتلة الصيانة بنظرة العقد — د12)
    db.maintenancePlan.findMany({
      where: { contractId },
      select: {
        id: true, name: true, intervalMonths: true, occurrencesCount: true,
        startDate: true, active: true,
        occurrences: {
          orderBy: { dueDate: "asc" as const },
          select: { dueDate: true, skipped: true, workOrder: { select: { status: true } } },
        },
      },
    }),
    db.workOrder.findMany({
      where: { contractId },
      orderBy: { id: "desc" },
      take: 5,
      select: {
        docNumber: true, title: true, status: true, scheduledDate: true,
        completedAt: true, technician: { select: { name: true } },
      },
    }),
  ]);
  const laborByEmployee = new Map<string, number>();
  for (const l of laborAllocs) {
    laborByEmployee.set(l.employee.name, r3((laborByEmployee.get(l.employee.name) ?? 0) + Number(l.amount)));
  }
  const laborCost = r3(laborAllocs.reduce((s, l) => s + Number(l.amount), 0));

  // (جولة 8 — F-3) الربح الاستحقاقي من المصدر الواحد: إيراد مفوتر − صافي مدين 5xxx بأبعاد العقد − عمالة
  const [invoicedMap, accruedCostMap] = await Promise.all([
    invoicedByContract(db, [contractId]),
    accruedCostByContract(db, [contractId]),
  ]);
  const invoiced = invoicedMap.get(contractId) ?? 0;
  const accruedCost = accruedCostMap.get(contractId) ?? 0;
  const accruedProfit = computeAccruedProfit({ invoiced, accruedCost, laborCost }).accruedProfit;

  // المخازن — تكلفة المواد = Σ صرف − Σ مرتجع موقعي (أذون posted حصرًا)
  let materialsCost = 0;
  const stockDocRows: { docNumber: string; kindLabel: string; vdate: string; amount: number }[] = [];
  for (const d of stockDocs) {
    const amt = r3(Number(d.totalAmount));
    if (d.kind === "issue") materialsCost = r3(materialsCost + amt);
    else if (d.kind === "entry" && d.entrySource === "return") materialsCost = r3(materialsCost - amt);
    stockDocRows.push({
      docNumber: d.docNumber,
      kindLabel: d.kind === "issue" ? "صرف مواد" : d.entrySource === "return" ? "مرتجع للمستودع" : "إدخال",
      vdate: d.vdate,
      amount: d.kind === "entry" && d.entrySource === "return" ? -amt : amt,
    });
  }

  // (جولة 6 — P0-2) تكلفة الباطن المستحقة من مستخلصات معتمدة (قيد الاعتماد على 5120)
  const subCertCost = await subCertCostForContract(db, contractId);

  const payments = r3(payRows.reduce((s, v) => s + Number(v.amount), 0));
  const otherPayments = r3(
    payRows.filter((v) => (v.partyType || "") !== "subcontractor").reduce((s, v) => s + Number(v.amount), 0)
  );
  const subsTotal = r3(subs.reduce((s, x) => s + Number(x.amount), 0));
  const collected = core.collected;
  const current = core.current;

  // الربحية (511–515): النقدي التوضيحي = المحصّل − المنصرف · المتوقع = القيمة − (الباطن + المنصرف الآخر)
  // (جولة 8 — F-3): الأساس صار الاستحقاقي accruedProfit أعلاه، والنقدي توضيحي موسوم
  const profit = r3(collected - payments);
  const expectedProfit = r3(current - (subsTotal + otherPayments));

  // التصفية (contract_settlement)
  const remaining = r3(current - collected);
  const fullyCollected = remaining <= EPS;
  const stages = core.stages.filter((s) => s.level === 1);
  const stageRequired = stages.length > 0;
  const stagesComplete = !stages.some((s) => s.startDate && !s.endDate);
  const closable = fullyCollected && stagesComplete && c.status !== "مغلق" && c.status !== "ملغى";

  // مستحقات الباطن غير المدفوعة (contract_sub_dues) — تحذير غير مانع
  let subDuesCount = 0;
  let subDuesUnpaid = 0;
  for (const s of subs) {
    const plan = await computeSubPlan(s.id);
    if (!plan) continue;
    for (const l of plan.lines) {
      if ((l.triggeredAt || "").trim() && l.remaining > EPS) {
        subDuesCount += 1;
        subDuesUnpaid = r3(subDuesUnpaid + l.remaining);
      }
    }
  }

  // مسار المراحل (_contract_stage_status): الجارية = بدأت ولم تُنهَ (level=1)
  const today = new Date();
  const todayStrLocal = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const day = (d: Date) => Math.floor(d.getTime() / 86400000);
  type PathItem = { id: number; name: string; state: "done" | "skip" | "current" | "future"; days: number; expectedDays: number; isSkipped: boolean };
  const path: PathItem[] = [];
  let currentStage: { id: number; name: string; daysIn: number; expectedDays: number } | null = null;
  for (const s of stages) {
    let state: PathItem["state"] = "future";
    let days = 0;
    if (s.startDate && !s.endDate) {
      state = "current";
      days = Math.max(0, day(new Date(`${todayStrLocal}T00:00:00`)) - day(new Date(`${s.startDate}T00:00:00`)));
      currentStage = { id: s.id, name: s.name, daysIn: days, expectedDays: Number(s.expectedDays) || 0 };
    } else if (s.startDate && s.endDate) {
      state = s.isSkipped ? "skip" : "done";
    }
    path.push({ id: s.id, name: s.name, state, days, expectedDays: Number(s.expectedDays) || 0, isSkipped: s.isSkipped });
  }
  let stageState: "ok" | "near" | "over" | "none" | "done" = "done";
  const curStage = currentStage as { id: number; name: string; daysIn: number; expectedDays: number } | null;
  if (curStage) {
    const expected = curStage.expectedDays;
    const daysIn = curStage.daysIn;
    if (expected && daysIn > expected) stageState = "over";
    else if (expected && daysIn >= expected - 3) stageState = "near";
    else stageState = "ok";
  } else if (path.length === 0) stageState = "none";

  const manualDone = path.filter((p) => p.state === "done" || p.state === "skip").length;
  const manualTotal = path.length;
  const manualPct = manualTotal ? Math.round((manualDone * 100) / manualTotal) : 0;

  const timeline = contractTimeline(c.startDate || "", c.endDate || "");

  // الصيانة والتشغيل (د12) — كتلة العقد فقط إن كان موسومًا صيانة وله بيانات (بلا تكلفة على غيره)
  const plan = maintPlans[0] ?? null;
  const todayStrLocal2 = todayStrLocal;
  let maintenance: {
    plan: { name: string; intervalMonths: number; occurrencesCount: number; startDate: string; active: boolean } | null;
    nextDue: string | null;
    overdue: number;
    doneCount: number;
    totalCount: number;
    recentOrders: { docNumber: string; title: string; status: string; scheduledDate: string; completedAt: string; technicianName: string | null }[];
  } | null = null;
  if (plan) {
    let nextDue: string | null = null;
    let overdue = 0;
    let doneCount = 0;
    for (const o of plan.occurrences) {
      const st = occurrenceStatusOf({ skipped: o.skipped }, o.workOrder);
      if (st === "منجزة") doneCount += 1;
      if (st !== "مجدولة") continue;
      if (o.dueDate < todayStrLocal2) overdue += 1;
      else if (nextDue === null || o.dueDate < nextDue) nextDue = o.dueDate;
    }
    maintenance = {
      plan: {
        name: plan.name,
        intervalMonths: plan.intervalMonths,
        occurrencesCount: plan.occurrencesCount,
        startDate: plan.startDate,
        active: plan.active,
      },
      nextDue,
      overdue,
      doneCount,
      totalCount: plan.occurrences.length,
      recentOrders: maintOrders.map((w) => ({
        docNumber: w.docNumber,
        title: w.title,
        status: w.status,
        scheduledDate: w.scheduledDate,
        completedAt: w.completedAt,
        technicianName: w.technician?.name ?? null,
      })),
    };
  }

  // G6 — نمط تسعير هذا العقد تحديدًا (الترتيب الخمسي — لا نمط النوع وحده)
  const pricing = await getContractMode(contractId);

  // جسر الإنجاز إلى الفوترة (docs/revisions-ipc-design.md §2.3) — سطور مُثارة بمراحل مغلقة
  // بلا فاتورة نشطة: الاشتقاق من الحالة الحية حصرًا (G9 — لا حالة مخزنة)
  const linkedInvoices = await db.invoice.findMany({
    where: { contractId, paymentId: { not: null }, status: { not: "void" } },
    select: { paymentId: true },
  });
  const invoicedLineIds = new Set(linkedInvoices.map((r) => r.paymentId as number));
  const stageById = new Map(core.stages.map((s) => [s.id, s] as const));
  const readyIpc = filterReadyIpcLines(
    core.computed.lines.map((l) => {
      const st = l.stageId != null ? stageById.get(l.stageId) : undefined;
      return {
        id: l.id,
        title: l.title,
        remaining: l.remaining,
        triggeredAt: l.triggeredAt,
        dueDate: l.dueDate,
        stage: st ? { name: st.name, endDate: st.endDate, isSkipped: st.isSkipped } : null,
        invoiced: invoicedLineIds.has(l.id),
      };
    })
  );

  return ok({
    contract: { id: c.id, contractNumber: c.contractNumber, status: c.status, currency: c.currency },
    pricingMode: pricing.mode,
    // المبالغ (dash)
    originalValue: r3(Number(c.amount)),
    addendumsNet: r3(
      core.addendums.filter((a) => a.status === "معتمد").reduce((s, a) => s + Number(a.amountAdd) - Number(a.amountDeduct), 0)
    ),
    supExtension: r3(core.supExt),
    currentValue: current,
    totalReceipts: collected,
    totalPayments: payments,
    otherPayments,
    totalSubs: subsTotal,
    // (جولة 6 — P0-2) تكلفة الباطن المستحقة فعليًا من المستخلصات المعتمدة — لا القيمة التعاقدية
    subCertCost,
    laborCost,
    laborByEmployee: Array.from(laborByEmployee.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, amount]) => ({ name, amount })),
    // المخازن — تكلفة المواد المصروفة من المستودع على هذا العقد
    materialsCost,
    stockDocs: stockDocRows.slice(0, 8),
    // الصيانة والتشغيل — الخطة والحدث القادم وآخر الأوامر (د12)
    maintenance,
    // جسر الإنجاز إلى الفوترة — الجاهزون للمستخلص (بند 2 من خريطة NOVA)
    readyIpc,
    profit,
    // (جولة 8 — F-3) الاستحقاق أساسًا: إيراد مفوتر / تكلفة مستحقة (5xxx) / الربح الاستحقاقي
    invoiced,
    accruedCost,
    accruedProfit,
    expectedProfit,
    remaining,
    // الزمن
    timeline,
    // التصفية والتنبيهات
    settlement: { fullyCollected, stageRequired, stagesComplete, closable, remaining },
    subDues: { count: subDuesCount, unpaid: subDuesUnpaid },
    // المسار
    manualPath: c.manualPath,
    stagePath: { current: currentStage, state: stageState, path, manualDone, manualTotal, manualPct },
  });
}
