import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { authGuard, ok } from "@/lib/api-utils";
import { hasPermission } from "@/lib/auth";
import { EPS, daysBetween, todayStr } from "@/lib/contrack-core";
import { getSettingsRow } from "@/lib/contrack-server";
import { loadContractsFinance, STATUS_CANCELLED, STATUS_CLOSED } from "@/lib/report-server";
import { isEffectivelyEnabled } from "@/lib/feature-flags";
import { dailyClearing } from "@/lib/gateway-server";
import {
  ACTIVITY_EXPANDED,
  buildDashboardAlerts,
  contractLabelFrom,
  filterAlerts,
  type ActivityRow,
  type DashboardAlert,
} from "@/lib/dashboard-core";
import {
  executionRows,
  expiringContractsRows,
  followupWindows,
  nearBaseEndRows,
  overdueCollectionsRows,
} from "@/lib/followup-sections";
import { enforceDailyReportNotifications, missingDailyReports } from "@/lib/daily-report-server";

/**
 * الرئيسية الكاملة (بند 7 من المرحلة 9) — GET /api/dashboard
 * مرآة DashboardPage.refresh المكتبي (main_window.py:272-420):
 * عدادات خام (عملاء/عقود/سندات) + تنبيهات النظام بالترتيب والألوان الحرفية
 * + صفوف النشاط (أحداث العقود والسندات) + مهام لوحة المهام المضمّنة.
 * أداء: استعلامات مجمعة بلا N+1 — خطة العقود والإشراف عبر loadContractsFinance لمرة واحدة.
 * Task 84: الأقسام المشتركة مع المتابعة (تعثر التحصيل/الانتهاء/قرب نهاية الإشراف/مراحل التنفيذ)
 * تُحسب من نواة followup-sections — مصدر الحقيقة الواحد حتى لا تتفرق أرقام الرئيسية عن المتابعة.
 */

function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + n);
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** بصمة نص التنبيه — مرآة workflow_service.alert_key (sha1 ل UTF-8) */
function alertKey(text: string): string {
  return createHash("sha1").update(text || "", "utf8").digest("hex");
}

const SUP_EXCLUDED = [...STATUS_CLOSED, ...STATUS_CANCELLED];
const PLAN_EXCLUDED = [...STATUS_CLOSED, ...STATUS_CANCELLED];

export async function GET(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;

  const today = todayStr();
  const settings = await getSettingsRow();
  const { alertDays, expiryWindow } = followupWindows(settings);

  // ===== 1) العدادات الخام (contract_service.dashboard_stats + ui_data.dashboard_counts) =====
  // (إصلاح عطل M6-2) «عدد المشاريع» موحّدة مع وحدة المشاريع (مركز /api/projects/hub):
  // التعريف = العقود غير الملغاة وغير المسودة (المشروع = عقد فعّال في مركز المشاريع)
  // — كانت تُعد جدول projects اليدوي فتعرض 0 مع وجود عقود نشطة.
  const [customersCount, contractsCount, vouchersCount, flagRows] = await Promise.all([
    db.customer.count(),
    db.contract.count(),
    /* بند الدفعة 7 — العداد يطابق القائمة: السارية حصرًا */ db.voucher.count({ where: { cancelled: false } }),
    db.featureFlag.findMany({ where: { key: { in: ["comments", "followup"] } } }),
  ]);
  const projectsCount = await db.contract.count({
    where: { status: { notIn: ["ملغى", "مسودة"] } },
  });
  const storedFlags: Record<string, boolean> = {};
  for (const f of flagRows) storedFlags[f.key] = f.enabled;
  const commentsOn = isEffectivelyEnabled("comments", storedFlags);
  const followupOn = isEffectivelyEnabled("followup", storedFlags);

  // ===== 2) مالية العقود — تمريرة واحدة (خطة/تحصيل/إشراف/انتهاء/متوقف) =====
  const finances = await loadContractsFinance({});

  // 2-أ) عقود تنتهي قريبًا — النواة المشتركة مع /api/followup (خريطة أسماء شاشة الرئيسية)
  const expiring = expiringContractsRows(finances, today, expiryWindow, settings.expiryAlerts).map((r) => ({
    contractNumber: r.contractNumber,
    customerName: r.customerName,
    remaining: r.daysLeft,
    endDate: r.endDate,
  }));

  // 2-ب) دفعات الخطة المتأخرة أو المستحقة خلال 7 أيام (overdue_plan_items strict=False) — خاصة بالرئيسية
  const planItems = finances
    .filter((f) => !PLAN_EXCLUDED.includes(f.status))
    .flatMap((f) =>
      f.planLines
        .filter(
          (l) =>
            l.remaining > EPS &&
            l.state !== "skipped" &&
            l.state !== "awaiting_stage" &&
            l.state !== "paid" &&
            l.daysDiff <= 7
        )
        .map((l) => ({
          title: l.title,
          customerName: f.customerName,
          contractNumber: f.contractNumber,
          remaining: l.remaining,
          daysDiff: l.daysDiff,
        }))
    )
    .sort((a, b) => a.daysDiff - b.daysDiff);

  // 2-ج) متابعة التحصيل — النواة المشتركة مع /api/followup
  const overdueCollections = overdueCollectionsRows(finances, today, alertDays).map((r) => ({
    customerName: r.customerName,
    contractNumber: r.contractNumber,
    remaining: r.remaining,
    lastReceipt: r.lastReceiptDate ?? "",
    daysSince: r.daysSince,
  }));

  // 2-د) العقود المتوقفة (ui_data.paused_contracts) — خاصة بالرئيسية
  const paused = finances
    .filter((f) => f.status === "متوقف")
    .map((f) => ({ contractNumber: f.contractNumber, name: f.customerName }));

  // 2-هـ) الإشراف: قرب نهاية الأساس من النواة المشتركة + تمديد قائم بمديونية (ميزة الرسائل النصية)
  const supLabels = new Map(
    finances.map((f) => [f.id, contractLabelFrom(f.contractName, f.description, f.contractDate)])
  );
  const nearBaseEnd = nearBaseEndRows(finances, today).map((r) => ({
    customerName: r.customerName,
    label: supLabels.get(r.contractId) || "",
    daysLeft: r.daysLeft,
    baseEnd: r.baseEnd,
    monthly: r.monthly,
  }));
  const extensions: {
    customerName: string;
    label: string;
    baseEnd: string;
    billableExtension: number;
    extensionValue: number;
  }[] = [];
  for (const f of finances) {
    if (!f.isSup || !f.sup || !f.sup.baseEnd) continue;
    if (SUP_EXCLUDED.includes(f.status)) continue;
    // مرآة supervision_status: تاريخ الحساب = النهاية الفعلية إن كانت حاضرة
    const todayC = f.actualEnd && daysBetween(f.actualEnd, today) >= 0 ? f.actualEnd : today;
    // contracts_in_extension: التمديد القائم مع مديونية > 0.001 فقط
    if (f.sup.baseEnd <= todayC && f.sup.remaining > EPS) {
      extensions.push({
        customerName: f.customerName,
        label: supLabels.get(f.id) || "",
        baseEnd: f.sup.baseEnd,
        billableExtension: f.sup.billableExtMonths,
        extensionValue: f.sup.extensionValue,
      });
    }
  }
  extensions.sort((a, b) => b.billableExtension - a.billableExtension);

  // ===== 3) تعليقات مثبّتة قديمة (comment_service.stale_pinned — 14 يومًا) =====
  let stalePinned: { customerName: string; ageDays: number; body: string }[] = [];
  if (commentsOn) {
    const since = new Date(Date.now() - 14 * 86_400_000);
    const pinnedRows = await db.comment.findMany({
      where: { pinned: true, isDeleted: false, createdAt: { lte: since } },
      select: { body: true, createdAt: true, customer: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
      take: 10,
    });
    stalePinned = pinnedRows.map((c) => ({
      customerName: c.customer.name,
      ageDays: Math.max(0, Math.floor((Date.now() - c.createdAt.getTime()) / 86_400_000)),
      body: c.body,
    }));
  }

  // ===== 4) الشيكات المستحقة خلال 7 أيام أو أقل (extras_service.due_cheques) =====
  const chequeRows = await db.voucher.findMany({
    where: { method: { contains: "شيك" }, chequeDueDate: { not: "" }, cancelled: false },
    select: { voucherNumber: true, vtype: true, party: true, amount: true, chequeDueDate: true },
  });
  const cheques = chequeRows
    .map((v) => ({
      vtype: v.vtype,
      voucherNumber: v.voucherNumber,
      party: v.party,
      amount: Number(v.amount),
      daysLeft: daysBetween(today, v.chequeDueDate),
      chequeDueDate: v.chequeDueDate,
    }))
    .filter((c) => !Number.isNaN(c.daysLeft) && c.daysLeft <= 7)
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .slice(0, 25);

  // ===== 5) تسويات البوابة المتأخرة — بباب screen_gateway (V3.27) =====
  let lateSettlements: { gateway: string; day: string; expect: number; settleDate: string }[] = [];
  if (await hasPermission(guard.user.id, guard.user.role, "screen_gateway")) {
    const rows = (await dailyClearing(addDays(today, -60), today))
      .filter((r) => r.status === "late")
      .slice(0, 10);
    lateSettlements = rows.map((r) => ({
      gateway: r.gateway,
      day: r.day,
      expect: r.expect,
      settleDate: r.settle_date,
    }));
  }

  // ===== 6) مراحل التنفيذ — بمفتاح الميزة (main_window.py:349-359) — النواة المشتركة =====
  const execution: Parameters<typeof buildDashboardAlerts>[0]["execution"] = followupOn
    ? (await executionRows()).slice(0, 25)
    : [];

  // ===== 6-ب) التقرير اليومي الإلزامي للميدان (قرار المالك 2026-11) =====
  // المواقع الحية التي لم تُسجل تقرير اليوم + دفع إشعار الجرس مرة/يوم للمشاركين والمديرين
  const canViewContracts = await hasPermission(guard.user.id, guard.user.role, "screen_contracts");
  const missingReports = await missingDailyReports(today);
  if (missingReports.length > 0) {
    await enforceDailyReportNotifications(guard.user, missingReports).catch(() => 0);
  }

  // ===== 7) المهام — لوحة الرئيسية المضمّنة (task_service.list_tasks) =====
  const taskRows = await db.task.findMany({
    include: {
      customer: { select: { name: true } },
      contract: { select: { contractNumber: true } },
    },
    orderBy: [{ status: "desc" }, { dueAt: "asc" }],
    take: 500,
  });
  const nowMs = Date.now();
  const tasks = taskRows.map((t) => {
    const dueMs = new Date((t.dueAt || "").slice(0, 16).replace(" ", "T")).getTime();
    const minutesLeft = Number.isNaN(dueMs) ? 0 : Math.floor((dueMs - nowMs) / 60_000);
    return {
      id: t.id,
      title: t.title,
      details: t.details,
      dueAt: t.dueAt,
      remindMinutes: t.remindMinutes,
      taskType: t.taskType,
      status: t.status,
      doneAt: t.doneAt,
      minutesLeft,
      overdue: t.status !== "منجزة" && Number.isNaN(dueMs) === false && dueMs < nowMs,
      customerId: t.customerId,
      customerName: t.customer?.name || null,
      contractId: t.contractId,
      contractNumber: t.contract?.contractNumber || null,
    };
  });

  // ===== 8) النشاط الأخير (lifecycle.recent_activity — أحداث + سندات سارية) =====
  const [eventRows, voucherRows] = await Promise.all([
    db.contractEvent.findMany({
      orderBy: [{ eventTime: "desc" }, { id: "desc" }],
      take: ACTIVITY_EXPANDED,
      include: {
        contract: {
          select: {
            id: true,
            contractName: true,
            description: true,
            customer: { select: { id: true, name: true } },
          },
        },
      },
    }),
    db.voucher.findMany({
      where: { cancelled: false },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: ACTIVITY_EXPANDED,
      select: {
        createdAt: true,
        vdate: true,
        vtype: true,
        amount: true,
        description: true,
        contractId: true,
        contract: {
          select: {
            id: true,
            contractName: true,
            description: true,
            customer: { select: { id: true, name: true } },
          },
        },
      },
    }),
  ]);
  const activity: ActivityRow[] = [];
  for (const e of eventRows) {
    // V4.32: أحداث إنشاء السندات مكررة مع صفوف السندات — تُستبعد كالمكتبي
    if (e.eventType === "إنشاء سند قبض" || e.eventType === "إنشاء سند صرف") continue;
    activity.push({
      when: e.eventTime.toISOString(),
      kind: e.eventType || "حدث",
      text: e.description || "",
      amount: 0,
      sign: 0,
      contractId: e.contractId,
      customerId: e.contract?.customer?.id ?? null,
      customerName: e.contract?.customer?.name || "",
      contractLabel: e.contract?.contractName || e.contract?.description || "",
    });
  }
  for (const v of voucherRows) {
    const isReceipt = v.vtype === "receipt";
    activity.push({
      when: (v.createdAt ? v.createdAt.toISOString() : "") || v.vdate || "",
      kind: isReceipt ? "سند قبض" : "سند صرف",
      text: v.description || "",
      amount: Number(v.amount) || 0,
      sign: isReceipt ? 1 : -1,
      contractId: v.contractId,
      customerId: v.contract?.customer?.id ?? null,
      customerName: v.contract?.customer?.name || "",
      contractLabel: v.contract?.contractName || v.contract?.description || "",
    });
  }
  activity.sort((a, b) => (a.when < b.when ? 1 : a.when > b.when ? -1 : 0));
  activity.splice(ACTIVITY_EXPANDED);

  // ===== 9) بناء التنبيهات بالترتيب المكتبي + فلترة العمر والمخفاة =====
  const built: DashboardAlert[] = buildDashboardAlerts(
    {
      // Dashboard visibility is independent of which participants receive bell notices.
      missingDailyReports: canViewContracts ? missingReports : [],
      expiring,
      planItems,
      stalePinned,
      cheques,
      nearBaseEnd,
      extensions,
      lateSettlements,
      execution,
      overdueCollections,
      paused,
      overdueTasks: tasks.filter((t) => t.overdue).map((t) => ({ title: t.title, dueAt: t.dueAt })),
    },
    today
  ).map((a) => ({ ...a, key: alertKey(a.text) }));

  const dismissedRows = await db.dismissedAlert.findMany({
    where: { userId: guard.user.id },
    select: { alertKey: true },
  });
  const { fresh, hiddenCount } = filterAlerts(built, new Set(dismissedRows.map((r) => r.alertKey)));

  return ok({
    generatedAt: new Date().toISOString(),
    today,
    counts: {
      customers: customersCount,
      contracts: contractsCount,
      vouchers: vouchersCount,
      projects: projectsCount, // موحّدة مع مركز المشاريع: العقود غير الملغاة وغير المسودة (إصلاح M6-2)
    },
    alerts: fresh,
    alertsHidden: hiddenCount,
    dismissedCount: dismissedRows.length,
    activity,
    tasks,
  });
}
