import "server-only";
import { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import type { ResolvedAccountCodes } from "@/lib/default-accounts-server";
import { resolvePostingAccountCodes } from "@/lib/default-accounts-server";
import {
  EPS,
  r3,
  daysBetween,
  todayStr,
  computeContractPaymentPlan,
  reachableLines,
  receiptBankFee,
  contractCurrentValue,
  supervisionExtension,
  ComputedPlanLine,
  PlanLine,
  ReceiptLike,
  LinkRow,
} from "@/lib/contrack-core";
import {
  loadContractCore,
  getSettingsRow,
  actualSupervisionEnd,
  numOr,
  intOr,
} from "@/lib/contrack-server";
import { nextNumber, parseDay, audit } from "@/lib/api-utils";
import {
  allocatedDescription,
  applyDescriptionPrefix,
  contractDisplayName,
  describeForLinks,
  describeItems,
  smartReceiptDescription,
  smartReceiptStageNote,
  stageNameMap,
} from "@/lib/voucher-describe";
import { postNamedEntry, postJournalEntry } from "@/lib/journal-server";
import { VOUCHER_JOURNAL_SOURCES } from "@/lib/accounting-journal";
import { ensureChequeForVoucherTx, markChequeCancelledTx } from "@/lib/cheque-server";
import { isChequeInitialStatus, isChequeMethod, isChequeSettledStatus } from "@/lib/cheque-constants";
import { RECEIVE_ENTRY_SOURCE, supplierOverpayDecision } from "@/lib/purchase-core";
import { insertVoucherJournal } from "@/lib/posting-rules-server";
import { reallocateVoucherInvoiceLinks } from "@/lib/invoice-server";
import type { VoucherJournalInvoiceAllocation } from "@/lib/posting-rules-server";

export type Tx = Prisma.TransactionClient;
export type DbClient = Prisma.TransactionClient | PrismaClient;

/** خطأ أعمال بحالة HTTP وبيانات إضافية (نمط OverpayWarning 422) */
export class VoucherError extends Error {
  status: number;
  extra: Record<string, unknown>;
  constructor(message: string, status = 400, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const VOUCHER_TYPES = ["receipt", "payment", "transfer", "custody_return", "salary_deduction"] as const;
export type VoucherType = (typeof VOUCHER_TYPES)[number];

export const VOUCHER_TYPE_LABELS: Record<string, string> = {
  receipt: "سند قبض",
  payment: "سند صرف",
  transfer: "سند تحويل",
  custody_return: "إرجاع عهدة",
  salary_deduction: "خصم من راتب",
};

export const VOUCHER_PREFIX: Record<string, string> = {
  receipt: "RV",
  payment: "PV",
  transfer: "TV",
  custody_return: "CV",
  salary_deduction: "SD",
};

/** المطالبات التي تمنع إلغاء السند (statuses ليس منها cancelled/refused/archived — حرفيًا من المهمة) */
export const CLAIM_BLOCK_STATUSES = ["cancelled", "refused", "archived"];

// ==================== الأطراف ====================

export async function resolvePartyName(client: DbClient, partyType: string, partyId: number | null): Promise<string> {
  if (!partyId) return "";
  if (partyType === "customer") {
    const c = await client.customer.findUnique({ where: { id: partyId }, select: { name: true } });
    return c?.name || "";
  }
  if (partyType === "subcontractor") {
    const s = await client.subcontractor.findUnique({ where: { id: partyId }, select: { name: true } });
    return s?.name || "";
  }
  return "";
}

// ==================== الحسابات النقدية والتحويل ====================

/** الحساب الافتراضي من طريقة الدفع (بنك≠صندوق نصيًا) */
export function defaultAccountForMethod(method: string): string {
  const m = (method || "").toLowerCase();
  if ((method || "").includes("بنك") || (method || "").includes("حوالة") || (method || "").includes("تحويل") || m.includes("knet") || m.includes("bank")) return "بنك";
  return "صندوق";
}

export function normalizeAccount(account: string | undefined, method: string): string {
  const a = (account || "").trim();
  return a || defaultAccountForMethod(method);
}

/** الرصيد الافتتاحي من الإعدادات حسب اسم الحساب نصيًا */
export function openingForAccount(account: string, settings: { openingBalanceBank: unknown; openingBalanceCash: unknown }): number {
  const a = account || "";
  if (a.includes("بنك")) return Number(settings.openingBalanceBank || 0);
  if (a.includes("صندوق") || a.includes("نقد")) return Number(settings.openingBalanceCash || 0);
  return 0;
}

/** رصيد الحساب = افتتاحي + Σ قبض بطريقة الحساب − Σ صرف بطريقة الحساب + Σ تحويل إلى − تحويل منه */
export async function computeAccountBalance(client: DbClient, account: string, settings: { openingBalanceBank: unknown; openingBalanceCash: unknown }): Promise<number> {
  const [rec, pay, tin, tout] = await Promise.all([
    client.voucher.aggregate({ where: { vtype: "receipt", cancelled: false, account }, _sum: { amount: true } }),
    client.voucher.aggregate({ where: { vtype: "payment", cancelled: false, account }, _sum: { amount: true } }),
    client.voucher.aggregate({ where: { vtype: "transfer", cancelled: false, account }, _sum: { amount: true } }),
    client.voucher.aggregate({ where: { vtype: "transfer", cancelled: false, method: account }, _sum: { amount: true } }),
  ]);
  return r3(
    openingForAccount(account, settings) +
      Number(rec._sum.amount || 0) -
      Number(pay._sum.amount || 0) +
      Number(tin._sum.amount || 0) -
      Number(tout._sum.amount || 0)
  );
}

// ==================== الروابط الصريحة (apply_links / check_selection) ====================

/** قاعدة التتابع V9.15.17: المحدد بادئة من الدفعات المفتوحة بالترتيب، والموقوفة لا تمنع ما بعدها */
export function checkSelection(
  selectedIdsIn: number[],
  lines: ComputedPlanLine[],
  gatedIds: Set<number> = new Set()
): { valid: boolean; message: string } {
  const selectedIds = [...new Set(selectedIdsIn)];
  if (selectedIds.length === 0) return { valid: true, message: "" };
  const byId = new Map(lines.map((l) => [l.id, l]));
  for (const id of selectedIds) {
    const line = byId.get(id);
    if (!line) return { valid: false, message: "إحدى الدفعات المحددة غير موجودة في الخطة" };
    if (line.remaining <= EPS) return { valid: false, message: `الدفعة «${line.title}» مسددة بالكامل` };
    if (line.state === "skipped") return { valid: false, message: `الدفعة «${line.title}» غير مستحقة (مرحلة متخطاة)` };
    if (line.state === "awaiting_stage") return { valid: false, message: `الدفعة «${line.title}» بانتظار إنجاز المرحلة المرتبطة` };
    if (gatedIds.has(id)) return { valid: false, message: `الدفعة «${line.title}» موقوفة ببوابة تحصيل العميل — لا يمكن ربطها` };
  }
  const order = lines
    .filter((l) => l.remaining > EPS && l.state !== "skipped" && l.state !== "awaiting_stage" && !gatedIds.has(l.id))
    .map((l) => l.id);
  const selectedSet = new Set(selectedIds);
  const indexes = selectedIds.map((id) => order.indexOf(id));
  if (indexes.some((i) => i < 0)) return { valid: false, message: "الدفعات المحددة غير صالحة للربط" };
  const lastIndex = Math.max(...indexes);
  for (let i = 0; i < lastIndex; i++) {
    if (!selectedSet.has(order[i])) {
      const blockLine = byId.get(order[i]);
      return { valid: false, message: `لا يمكن تحديد دفعة قبل تسديد الدفعة السابقة المفتوحة «${blockLine?.title || ""}»` };
    }
  }
  return { valid: true, message: "" };
}

/**
 * apply_links حرفيًا: يمسح روابط السند (idempotent)، يُدخل المحدد بما لا يتجاوز room_for،
 * ثم يوزع الفائض spread على الدفعات المستحقة التالية (reachableLines) متخطيًا الموقوفة بالبوابة،
 * والباقي ⇒ advanceAmount.
 */
export async function applyLinks(
  tx: Tx,
  params: {
    voucherId: number;
    kind: "receipt" | "payment";
    amount: number;
    links: { lineId: number; amount: number }[];
    lines: ComputedPlanLine[];
    gatedIds?: Set<number>;
  }
): Promise<{ advance: number; inserted: { lineId: number; amount: number }[] }> {
  const gatedIds = params.gatedIds || new Set<number>();
  // امسح روابط السند أولًا (idempotent)
  await tx.voucherPaymentLink.deleteMany({ where: { voucherId: params.voucherId } });

  const room = new Map<number, number>();
  for (const l of params.lines) {
    room.set(l.id, Math.max(0, Math.min(r3(l.amountN - l.explicit), l.remaining)));
  }
  const inserted = new Map<number, number>();
  let left = r3(params.amount);
  const take = (lineId: number, want: number) => {
    const rm = room.get(lineId) ?? 0;
    const t = r3(Math.min(want, rm));
    if (t > EPS) {
      room.set(lineId, r3(rm - t));
      inserted.set(lineId, r3((inserted.get(lineId) || 0) + t));
      left = r3(left - t);
    }
  };
  // 1) المحدد صراحة
  for (const req of params.links || []) take(intOr(req.lineId, 0), numOr(req.amount, 0));
  // 2) الفائض spread على المستحقة التالية متخطيًا الموقوفة بالبوابة
  if (left > EPS) {
    for (const line of reachableLines(params.lines)) {
      if (left <= EPS) break;
      if (gatedIds.has(line.id)) continue;
      take(line.id, left);
    }
  }
  // 3) إدراج صفوف الروابط
  for (const [lineId, amount] of inserted) {
    await tx.voucherPaymentLink.create({
      data: { voucherId: params.voucherId, kind: params.kind, lineId, amount },
    });
  }
  return { advance: Math.max(0, left), inserted: [...inserted].map(([lineId, amount]) => ({ lineId, amount })) };
}

/** معاينة التوزيع الآلي الكامل (بدون كتابة) — للـvalidate والاقتراح */
export function distributePreview(
  amount: number,
  lines: ComputedPlanLine[],
  gatedIds: Set<number> = new Set()
): { suggested: { lineId: number; amount: number }[]; advance: number } {
  let left = r3(amount);
  const suggested: { lineId: number; amount: number }[] = [];
  for (const line of reachableLines(lines)) {
    if (left <= EPS) break;
    if (gatedIds.has(line.id)) continue;
    const room = Math.max(0, Math.min(r3(line.amountN - line.explicit), line.remaining));
    const t = r3(Math.min(left, room));
    if (t > EPS) {
      suggested.push({ lineId: line.id, amount: t });
      left = r3(left - t);
    }
  }
  return { suggested, advance: Math.max(0, left) };
}

// ==================== خطة العميل (tx-aware) ====================

/** حساب خطوط خطة دفعات العقد عبر عميل محدد (يدعم المعاملة) — مرآة loadContractCore للخطة */
export async function computePlanLines(
  client: DbClient,
  contractId: number,
  opts: { excludeVoucherId?: number } = {}
): Promise<ComputedPlanLine[]> {
  const [receiptRows, planRows, linkRows] = await Promise.all([
    client.voucher.findMany({
      where: { contractId, vtype: "receipt", cancelled: false },
      select: { id: true, voucherNumber: true, vdate: true, amount: true, allocation: true, advanceAmount: true },
    }),
    client.paymentPlanItem.findMany({
      where: { contractId },
      orderBy: [{ dueDate: "asc" }, { sortOrder: "asc" }],
      include: { stage: { select: { isSkipped: true, endDate: true } } },
    }),
    client.voucherPaymentLink.findMany({
      where: { kind: "receipt", voucher: { contractId, vtype: "receipt", cancelled: false } },
      select: { voucherId: true, lineId: true, amount: true },
    }),
  ]);
  const receipts: ReceiptLike[] = receiptRows
    .filter((v) => opts.excludeVoucherId !== v.id)
    .map((v) => ({
      id: v.id,
      voucherNumber: v.voucherNumber,
      vdate: v.vdate,
      amount: Number(v.amount),
      allocation: v.allocation,
      advanceAmount: Number(v.advanceAmount),
      cancelled: false,
    }));
  const links: LinkRow[] = linkRows.map((l) => ({ voucherId: l.voucherId, lineId: l.lineId, amount: Number(l.amount) }));
  const plan: PlanLine[] = planRows.map((p) => ({
    id: p.id,
    title: p.title,
    dueDate: p.dueDate,
    amount: Number(p.amount),
    sortOrder: p.sortOrder,
    stageId: p.stageId,
    triggeredAt: p.triggeredAt,
    notes: p.notes,
    stage: p.stage ? { isSkipped: p.stage.isSkipped, endDate: p.stage.endDate } : null,
  }));
  return computeContractPaymentPlan(plan, receipts, links).lines;
}

// ==================== خطة الباطن (مرآة _sub_payment_plan_impl) ====================

export interface ComputedSubLine extends ComputedPlanLine {
  gated: boolean;
  sourceIds: number[];
  /** سيناريو المالك 2026-11 — اسم المرحلة المحفزة من عقد العميل الأب (للعرض المباشر) */
  stageName?: string | null;
}

export interface SubPlanComputed {
  subContract: {
    id: number;
    amount: number;
    status: string;
    contractId: number;
    subcontractorId: number;
    subcontractorName: string;
    subCode: string;
    contractNumber: string;
  };
  lines: ComputedSubLine[];
  paid: number;
  planTotal: number;
  capRemaining: number;
  gateEnabled: boolean;
}

/** خطة دفعات الباطن: FIFO بsortOrder + روابط kind=payment + البوابة + الحالات الثمانية */
export async function computeSubPlan(
  subContractId: number,
  opts: { excludeVoucherId?: number; coreCache?: Map<number, Awaited<ReturnType<typeof loadContractCore>>> } = {}
): Promise<SubPlanComputed | null> {
  const sc = await db.subContract.findUnique({
    where: { id: subContractId },
    include: {
      subcontractor: { select: { id: true, name: true, subCode: true } },
      contract: { select: { id: true, contractNumber: true } },
    },
  });
  if (!sc) return null;
  const settings = await getSettingsRow();
  const gateEnabled = Boolean(settings.subPayClientGate);

  const [planRows, voucherRows, linkRows] = await Promise.all([
    db.subPaymentPlanItem.findMany({
      where: { subContractId },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      include: {
        stage: { select: { name: true, isSkipped: true, endDate: true } },
        sources: { select: { custLineId: true } },
      },
    }),
    db.voucher.findMany({
      where: { subContractId, vtype: "payment", cancelled: false },
      select: { id: true, voucherNumber: true, vdate: true, amount: true, allocation: true, advanceAmount: true },
    }),
    db.voucherPaymentLink.findMany({
      where: { kind: "payment", voucher: { subContractId, vtype: "payment", cancelled: false } },
      select: { voucherId: true, lineId: true, amount: true },
    }),
  ]);

  // متبقي دفعات العميل (للبوابة) — مع ذاكرة اختيارية للطلب الواحد (كتل عدة مقاولين على نفس العقد)
  let core: Awaited<ReturnType<typeof loadContractCore>> | null = null;
  if (opts.coreCache) {
    if (!opts.coreCache.has(sc.contractId)) {
      opts.coreCache.set(sc.contractId, await loadContractCore(sc.contractId));
    }
    core = opts.coreCache.get(sc.contractId) ?? null;
  } else {
    core = await loadContractCore(sc.contractId);
  }
  const clientRemainingById = new Map<number, number>();
  if (core) for (const l of core.computed.lines) clientRemainingById.set(l.id, l.remaining);

  const paidRows = voucherRows.filter((v) => opts.excludeVoucherId !== v.id && !(v.allocation || "").trim());
  const paid = r3(paidRows.reduce((s, v) => s + Number(v.amount || 0), 0));
  const validIds = new Set(paidRows.map((v) => v.id));
  const linksByLine = new Map<number, number>();
  for (const l of linkRows) {
    if (!validIds.has(l.voucherId)) continue;
    linksByLine.set(l.lineId, r3((linksByLine.get(l.lineId) || 0) + Number(l.amount || 0)));
  }
  const totalLinks = r3([...linksByLine.values()].reduce((s, v) => s + v, 0));
  let pool = Math.max(0, r3(paid - totalLinks));

  const today = todayStr();
  // (جولة 8 — F-4) نفس محاذاة خطة العميل: الروابط الصريحة أولًا ثم البركة على أقدم قسط غير مسدد
  const baseLines = planRows.map((p) => {
    const amountN = Number(p.amount);
    const link = linksByLine.get(p.id) || 0;
    const explicit = Math.min(link, amountN);
    const rest = r3(amountN - explicit);
    const advanceApplied = Math.min(pool, rest);
    pool = r3(pool - advanceApplied);
    const covered = r3(explicit + advanceApplied);
    const remaining = r3(amountN - covered);
    return { p, amountN, covered, explicit: r3(explicit), advanceApplied: r3(advanceApplied), remaining };
  });

  const lines: ComputedSubLine[] = baseLines.map(({ p, amountN, covered, explicit, advanceApplied, remaining }) => {
    let state: ComputedPlanLine["state"];
    let daysDiff = p.dueDate ? daysBetween(today, p.dueDate) : 999999;
    const hasStage = p.stageId != null;
    if (hasStage && p.stage?.isSkipped) {
      state = "skipped";
    } else if (hasStage && !p.triggeredAt && remaining > EPS) {
      state = "awaiting_stage";
      daysDiff = 999999;
    } else if (remaining <= EPS) {
      state = "paid";
    } else if (covered > EPS) {
      state = daysDiff >= 0 ? "partial" : "overdue";
    } else if (daysDiff < 0) {
      state = "overdue";
    } else if (p.triggeredAt) {
      state = "due";
    } else {
      state = "upcoming";
    }
    const stateLabelMap: Record<string, string> = {
      skipped: "مرحلة متخطاة",
      awaiting_stage: "بانتظار إنجاز المرحلة",
      paid: "مدفوع",
      partial: daysDiff >= 0 ? "جزئي" : "متأخر",
      overdue: "متأخر",
      due: "مستحقة",
      upcoming: daysDiff <= 7 ? "مستحق قريبًا" : "لم يحل أجله",
    };
    const sourceIds = p.sources.map((s) => s.custLineId);
    // (إصلاح عطل M5-أ) كائنات المصادر بأسماء دفعات العميل — عقد الواجهة SubPlanLine.sources
    // ({planLineId, title, dueDate}) فتظهر «مصادره: …» في جدول الخطة
    const clientLineById = new Map((core?.computed.lines ?? []).map((cl) => [cl.id, cl]));
    const sources = sourceIds.map((id) => {
      const cl = clientLineById.get(id);
      return { planLineId: id, title: cl?.title || `دفعة عميل #${id}`, dueDate: cl?.dueDate || "" };
    });
    const clientNotCollected = sourceIds.some((id) => (clientRemainingById.get(id) ?? 0) > EPS);
    const gated = gateEnabled && sourceIds.length > 0 && clientNotCollected;
    return {
      id: p.id,
      title: p.title,
      dueDate: p.dueDate,
      amountN,
      // (إصلاح M5-أ) amount مطابق لعقد الواجهة SubPlanLine.amount — كانت الفاتورة تُعرض 0.000
      amount: amountN,
      sortOrder: p.sortOrder,
      stageId: p.stageId,
      triggeredAt: p.triggeredAt,
      notes: p.notes,
      stage: p.stage ? { isSkipped: p.stage.isSkipped, endDate: p.stage.endDate } : null,
      stageName: p.stage?.name || null,
      covered,
      explicit,
      advanceApplied,
      remaining,
      state,
      daysDiff,
      stateLabel: stateLabelMap[state],
      gated,
      sourceIds,
      sources,
    } as ComputedSubLine;
  });

  // سقف الصرف على مستوى المقاول/العقد الأب
  const cap = await subPaymentCap(db, { contractId: sc.contractId, subcontractorId: sc.subcontractorId });

  return {
    subContract: {
      id: sc.id,
      amount: Number(sc.amount),
      status: sc.status,
      contractId: sc.contractId,
      subcontractorId: sc.subcontractorId,
      subcontractorName: sc.subcontractor.name,
      subCode: sc.subcontractor.subCode,
      contractNumber: sc.contract.contractNumber,
    },
    lines,
    paid,
    planTotal: r3(planRows.reduce((s, p) => s + Number(p.amount), 0)),
    capRemaining: cap.remaining,
    gateEnabled,
  };
}

// ==================== السقوف القاطعة ====================

/**
 * سقف الصرف للمقاول على عقد العميل (lifecycle:1919-1944).
 * (إصلاح عطل M5-ب) القاعدة الموثقة: سقف الصرف = مجموع قيم عقود الباطن *السارية*
 * (نشط/متوقف/منتهي — غير الملغى) لنفس المقاول على نفس عقد العميل، ناقص مجموع
 * سندات الصرف السارية لهذا المقاول على ذلك العقد. أي أن السقف مرجعي لعقد العميل
 * المختار (لا عبر كل العقود) والمصروف يخصم منه لحظة كل سند صرف باطن — والقيمة
 * تُشتق حسابيًا بلا عدادات ولا جداول كتل مخزنة (G9 — سجل لا حالة).
 */
export async function subPaymentCap(
  client: DbClient,
  params: { contractId: number; subcontractorId: number; excludeVoucherId?: number }
): Promise<{ total: number; paid: number; remaining: number; advance: number }> {
  const totalAgg = await client.subContract.aggregate({
    where: { subcontractorId: params.subcontractorId, contractId: params.contractId, status: { not: "ملغى" } },
    _sum: { amount: true },
  });
  const paidAgg = await client.voucher.aggregate({
    where: {
      vtype: "payment",
      cancelled: false,
      contractId: params.contractId,
      partyType: "subcontractor",
      partyId: params.subcontractorId,
      ...(params.excludeVoucherId ? { id: { not: params.excludeVoucherId } } : {}),
    },
    _sum: { amount: true },
  });
  const total = r3(Number(totalAgg._sum.amount || 0));
  const paid = r3(Number(paidAgg._sum.amount || 0));
  // (إصلاح م2-الجولة الثانية — التعريف الموحّد): السقف «متبقي من العقد» لا ينزل
  // تحت الصفر — الصرف الزائد يظهر دفعةً مقدمة للمقاول عبر overpay وليس رقمًا سالبًا.
  const raw = r3(total - paid);
  return { total, paid, remaining: Math.max(0, raw), advance: raw < 0 ? r3(-raw) : 0 };
}

/** متبقي العهدة = مُسلَّم − مُنفَق − مرتجع */
export async function custodyRemaining(client: DbClient, custodyAccountId: number): Promise<number> {
  const [handed, spent, returned] = await Promise.all([
    client.voucher.aggregate({
      where: { vtype: "payment", cancelled: false, custodyAccountId, accountId: null },
      _sum: { amount: true },
    }),
    client.voucher.aggregate({
      where: { vtype: "payment", cancelled: false, custodyAccountId, accountId: { not: null } },
      _sum: { amount: true },
    }),
    client.voucher.aggregate({
      where: { vtype: "custody_return", cancelled: false, custodyAccountId },
      _sum: { amount: true },
    }),
  ]);
  return r3(
    Number(handed._sum.amount || 0) - Number(spent._sum.amount || 0) - Number(returned._sum.amount || 0)
  );
}

/** رصيد سلفة الموظف = ΣPV − ΣCV − ΣSD (سارية) */
export async function employeeAdvanceRemaining(client: DbClient, employeeId: number): Promise<number> {
  const sumOf = async (vtype: string) => {
    const agg = await client.voucher.aggregate({
      where: { vtype, cancelled: false, advanceEmployeeId: employeeId },
      _sum: { amount: true },
    });
    return Number(agg._sum.amount || 0);
  };
  const pv = await sumOf("payment");
  const cv = await sumOf("custody_return");
  const sd = await sumOf("salary_deduction");
  return r3(pv - cv - sd);
}

// ==================== القيود المحاسبية ====================

/** القيد التلقائي عند إنشاء السند — Task 106: المحرك انتقل إلى posting-rules-server (قواعد قابلة للضبط) */
export { insertVoucherJournal };

/** عكس قيود السند بصنم voucher_cancel — عبر المحرك: أسطر معكوسة بنفس الأبعاد */
export async function reverseVoucherJournals(tx: Tx, voucherId: number, reason: string): Promise<void> {
  const rows = await tx.journalEntry.findMany({
    where: { sourceType: { in: VOUCHER_JOURNAL_SOURCES }, sourceId: voucherId },
    include: { lines: { orderBy: { sort: "asc" } } },
  });
  for (const r of rows) {
    if (r.status !== "posted") continue;
    await postJournalEntry(
      tx,
      {
        entryDate: todayStr(),
        description: `عكس قيد ${r.description} — ${reason}`,
        sourceType: "voucher_cancel",
        sourceId: voucherId,
        // (جولة 5 — P3-14) ربط العكسي بأصلها مثل عكسيات الفواتير (reverseJournalEntry)
        // — كان reversalOfId=null رغم أن الوصف «عكس قيد سند…» (دليل حي: قيد #14)
        reversalOfId: r.id,
        lines: r.lines.map((l) => ({
          accountId: l.accountId,
          debit: Number(l.credit),
          credit: Number(l.debit),
          description: l.description,
          customerId: l.customerId,
          contractId: l.contractId,
          subContractId: l.subContractId,
          boqItemId: l.boqItemId,
          projectId: l.projectId,
          employeeId: l.employeeId,
          costCenter: l.costCenter,
        })),
      },
      "النظام (آلي)"
    );
  }
}

// ==================== الرسوم البنكية ====================

export async function ensureBankCommissionAccount(tx: Tx, accCodes: ResolvedAccountCodes): Promise<{ id: number; name: string }> {
  // S2-2: حساب المفتاح accounts.bankFees أولًا (نشط مصروف) — ثم السقوط الحرفي للقديم:
  // الدليل الموحد (Task 105): 5260 «رسوم وعمولات بنكية» نظامي من البذرة — ضمانه فقط
  // (إعادة الصياغة): الكود واصل محسومًا في accCodes.bankFees قبل المعاملة — قراءة دليل عادية فقط هنا.
  const configured = await tx.account.findFirst({
    where: { code: accCodes.bankFees, isActive: true, type: "expense" },
    select: { id: true, code: true, name: true, type: true, isActive: true, isLeaf: true, allowPosting: true },
  });
  if (configured) return { id: configured.id, name: configured.name };
  const byCode = await tx.account.findFirst({ where: { code: "5260", type: "expense" }, select: { id: true, name: true } });
  if (byCode) return { id: byCode.id, name: byCode.name };
  const byName = await tx.account.findFirst({ where: { name: "عمولات بنكية", type: "expense" }, select: { id: true, name: true } });
  if (byName) return { id: byName.id, name: byName.name };
  const parent = await tx.account.findFirst({ where: { code: "5300" }, select: { id: true } });
  if (parent) {
    await tx.account.update({ where: { id: parent.id }, data: { isLeaf: false, allowPosting: false } });
  }
  const created = await tx.account.create({
    data: {
      code: "5260",
      name: "رسوم وعمولات بنكية",
      type: "expense",
      nature: "debit",
      parentId: parent?.id ?? null,
      isLeaf: true,
      allowPosting: true,
      isActive: true,
      isSystem: true,
      xbrlElement: "kw:BankFeesAndCommissionsExpense",
    },
  });
  return { id: created.id, name: created.name };
}

/** سند صرف ابن للرسوم البنكية — party=البنك وnotes تحمل BANK_FEE */
export async function createFeeChildVoucher(
  tx: Tx,
  params: {
    parent: { id: number; voucherNumber: string; vdate: string; method: string; account: string; contractId: number | null };
    fee: number;
    allocationRows?: { contractId: number; amount: number }[];
  },
  accCodes: ResolvedAccountCodes
): Promise<{ id: number; voucherNumber: string; amount: number }> {
  const acc = await ensureBankCommissionAccount(tx, accCodes);
  const voucherNumber = await nextNumber("PV", 4, tx);
  const child = await tx.voucher.create({
    data: {
      voucherNumber,
      vtype: "payment",
      vdate: params.parent.vdate,
      party: "البنك",
      partyType: "",
      method: params.parent.method,
      account: params.parent.account,
      amount: params.fee,
      description: `رسوم بنكية عن سند القبض ${params.parent.voucherNumber}`,
      notes: `BANK_FEE:${params.parent.voucherNumber}`,
      accountId: acc.id,
      accountSnapshot: acc.name,
      parentVoucherId: params.parent.id,
      contractId: params.parent.contractId,
    },
  });
  if (params.allocationRows && params.allocationRows.length > 0) {
    // توزيع بالقيمة/بالتساوي في القيود — سطر لكل عقد
    for (const row of params.allocationRows) {
      if (!(row.amount > 0)) continue;
      await postNamedEntry(tx, {
        entryDate: params.parent.vdate,
        description: `توزيع رسوم بنكية سند ${params.parent.voucherNumber}`,
        debit: { name: acc.name, accountId: acc.id },
        credit: { name: params.parent.account || "البنك" },
        amount: row.amount,
        dims: { contractId: row.contractId },
        sourceType: "bank_fee_alloc",
        sourceId: child.id,
      }, accCodes);
    }
  } else {
    await postNamedEntry(tx, {
      entryDate: params.parent.vdate,
      description: `رسوم بنكية عن سند القبض ${params.parent.voucherNumber}`,
      debit: { name: acc.name, accountId: acc.id },
      credit: { name: params.parent.account || "البنك" },
      amount: params.fee,
      dims: { contractId: params.parent.contractId },
      sourceType: "voucher",
      sourceId: child.id,
    }, accCodes);
  }
  return { id: child.id, voucherNumber: child.voucherNumber, amount: params.fee };
}

export interface AllocContract {
  id: number;
  value: number;
}

/** العقود النشطة ذات الحركة بقيمها الحالية (لتوزيع الرسوم بالقيمة) */
export async function activeContractsForAllocation(client: DbClient): Promise<AllocContract[]> {
  const contracts = await client.contract.findMany({
    where: { status: { notIn: ["ملغى", "مسودة"] } },
    select: {
      id: true,
      amount: true,
      supStartDate: true,
      supMonths: true,
      supMonthly: true,
      supDiscount: true,
      supWaivedMonths: true,
      addendums: { select: { status: true, amountAdd: true, amountDeduct: true } },
    },
  });
  const supIds = contracts
    .filter((c) => Boolean(c.supStartDate) && c.supMonths > 0 && Number(c.supMonthly) > 0)
    .map((c) => c.id);
  const stageRows =
    supIds.length > 0
      ? await client.contractStage.findMany({
          where: { contractId: { in: supIds } },
          select: { contractId: true, name: true, endDate: true, supActualEnd: true },
        })
      : [];
  const stagesByContract = new Map<number, { name: string; endDate: string; supActualEnd: string }[]>();
  for (const s of stageRows) {
    const arr = stagesByContract.get(s.contractId) || [];
    arr.push({ name: s.name, endDate: s.endDate, supActualEnd: s.supActualEnd });
    stagesByContract.set(s.contractId, arr);
  }
  return contracts
    .map((c) => {
      let supExt = 0;
      if (supIds.includes(c.id)) {
        supExt = supervisionExtension(
          {
            id: c.id,
            supStartDate: c.supStartDate,
            supMonths: c.supMonths,
            supMonthly: Number(c.supMonthly),
            supDiscount: Number(c.supDiscount),
            supWaivedMonths: Number(c.supWaivedMonths),
          },
          actualSupervisionEnd(stagesByContract.get(c.id) || [])
        );
      }
      return {
        id: c.id,
        value: contractCurrentValue(
          Number(c.amount),
          c.addendums.map((a) => ({ status: a.status, amountAdd: Number(a.amountAdd), amountDeduct: Number(a.amountDeduct) })),
          supExt
        ),
      };
    })
    .filter((c) => c.value > EPS);
}

/** توزيع بالقيمة: نصيب = fee×value/Σvalue مع تصحيح الكسر على الأكبر */
export function allocateByValue(fee: number, contracts: AllocContract[]): { contractId: number; amount: number }[] {
  const rows = contracts
    .filter((c) => c.value > EPS)
    .map((c) => ({ contractId: c.id, amount: r3((fee * c.value) / contracts.reduce((s, c2) => s + c2.value, 0)) }))
    .filter((r) => r.amount > 0);
  if (rows.length === 0) return [];
  const sum = r3(rows.reduce((s, r) => s + r.amount, 0));
  const diff = r3(fee - sum);
  if (diff !== 0) {
    const largest = rows.reduce((a, b) => (b.amount > a.amount ? b : a), rows[0]);
    largest.amount = r3(largest.amount + diff);
  }
  return rows.filter((r) => r.amount > 0);
}

/** تقسيم بالتساوي مع الكسر على الأخير (للمجمع BT) */
export function splitEven(fee: number, contractIds: number[]): { contractId: number; amount: number }[] {
  const n = contractIds.length;
  if (n === 0 || !(fee > 0)) return [];
  const per = r3(fee / n);
  const rows = contractIds.map((contractId, i) => ({
    contractId,
    amount: i === n - 1 ? r3(fee - per * (n - 1)) : per,
  }));
  return rows.filter((r) => r.amount > 0);
}

// ==================== إنشاء السند ====================

export interface CreateVoucherInput {
  vtype: string;
  amount: number;
  vdate: string;
  method?: string;
  account?: string;
  party?: string;
  partyType?: string;
  partyId?: number;
  contractId?: number;
  subContractId?: number;
  /** الحساب المحاسبي من الدليل الموحد (مصروف للصرف، أو مصروف التصفية مع عهدة) — Task 105 */
  accountId?: number;
  custodyAccountId?: number;
  advanceEmployeeId?: number;
  description?: string;
  notes?: string;
  links?: { lineId: number; amount: number }[];
  allowOverpay?: boolean;
  /** استيراد البيانات القديمة فقط: السندات التاريخية على عقد مغلق تُقبل
   *  (إعادة بناء التاريخ — وليست حركة جديدة). الملغى يبقى ممنوعًا دائمًا. */
  allowClosedContract?: boolean;
  chequeDueDate?: string;
  /** جولة 12 — 12-1: بيانات الشيك عند طريقة «شيك» — تُنشأ به صف دورة الحياة */
  chequeNumber?: string;
  chequeBankName?: string;
  allocation?: string;
  fromAccount?: string;
  toAccount?: string;
  boqItemId?: number;
  costCenter?: string;
  expenseCustomerId?: number;
  /** ر4 — د6 (docs/purchase-design.md): كشف حساب المورد بالربط المعرفي — مع partyType="supplier" */
  supplierId?: number;
}

interface PreparedVoucher {
  vtype: VoucherType;
  amount: number;
  vdate: string;
  method: string;
  account: string;
  party: string;
  partyType: string;
  partyId: number | null;
  contractId: number | null;
  subContractId: number | null;
  accountId: number | null;
  accountSnapshot: string;
  custodyAccountId: number | null;
  advanceEmployeeId: number | null;
  chequeDueDate: string;
  chequeNumber: string;
  chequeBankName: string;
  allocation: string;
  description: string;
  notes: string;
  lines: ComputedPlanLine[] | null;
  gatedIds: Set<number>;
  newCollected?: number;
  current?: number;
  costCenter: string;
  expenseCustomerId: number | null;
  boqItemId: number | null;
  supplierId: number | null;
}

/**
 * (جولة 6 — P1-4) رصيد المورد المستحق — بالربط المعرفي (نمط ر4 د6):
 *   Σ إدخالات ائتمانية مرحّلة مرتبطة بأوامر شراء المورد (مدين 1160 / دائن 2111)
 *   − Σ سندات صرف المورد السارية (مدين 2111).
 * لا ذمم موردون بحقل — الجرد من المصادر الحركية حصرًا، والعكسيات شفافة (الأذون الملغاة
 * مستبعدة بالحالة والسندات الملغاة بالعلم).
 */
export async function computeSupplierBalance(client: DbClient, supplierId: number): Promise<number> {
  const receipts = await client.stockDoc.aggregate({
    where: {
      status: "posted",
      kind: "entry",
      entrySource: RECEIVE_ENTRY_SOURCE,
      purchaseOrder: { supplierId },
    },
    _sum: { totalAmount: true },
  });
  const payments = await client.voucher.aggregate({
    where: { supplierId, vtype: "payment", cancelled: false },
    _sum: { amount: true },
  });
  return r3(Number(receipts._sum.totalAmount || 0) - Number(payments._sum.amount || 0));
}

/** تجهيز بيانات السند والتحققات قبل المعاملة (فحوص السقوف برسائلها الحرفية) */
export async function prepareVoucher(input: CreateVoucherInput, user: { id: number; username: string; role: string }): Promise<PreparedVoucher> {
  const vtype = String(input.vtype || "");
  if (!VOUCHER_TYPES.includes(vtype as VoucherType)) {
    throw new VoucherError("نوع السند غير صالح (المسموح: قبض/صرف/تحويل/إرجاع عهدة/خصم من راتب)");
  }
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || !(amount > 0)) throw new VoucherError("قيمة السند يجب أن تكون أكبر من صفر");
  const vdate = parseDay(input.vdate);
  if (!vdate) throw new VoucherError("تاريخ السند مطلوب بصيغة YYYY-MM-DD");

  const base: PreparedVoucher = {
    vtype: vtype as VoucherType,
    amount,
    vdate,
    method: String(input.method || ""),
    account: "",
    party: String(input.party || ""),
    partyType: String(input.partyType || ""),
    partyId: input.partyId ? intOr(input.partyId, 0) || null : null,
    contractId: input.contractId ? intOr(input.contractId, 0) || null : null,
    subContractId: null,
    accountId: null,
    accountSnapshot: "",
    custodyAccountId: null,
    advanceEmployeeId: null,
    chequeDueDate: "",
    chequeNumber: String(input.chequeNumber || "").trim(),
    chequeBankName: String(input.chequeBankName || "").trim(),
    allocation: String(input.allocation || ""),
    description: String(input.description || ""),
    notes: String(input.notes || ""),
    lines: null,
    gatedIds: new Set<number>(),
    costCenter: String(input.costCenter || ""),
    expenseCustomerId: input.expenseCustomerId ? intOr(input.expenseCustomerId, 0) || null : null,
    boqItemId: input.boqItemId ? intOr(input.boqItemId, 0) || null : null,
    supplierId: input.supplierId ? intOr(input.supplierId, 0) || null : null,
  };

  if (base.vtype === "receipt") {
    base.method = base.method;
    base.account = normalizeAccount(input.account, base.method);
    if (base.method.includes("شيك")) base.chequeDueDate = parseDay(input.chequeDueDate);
    if (base.contractId) {
      const core = await loadContractCore(base.contractId);
      if (!core) throw new VoucherError("العقد غير موجود", 404);
      if ("مغلق" === core.contract.status && !input.allowClosedContract) {
        throw new VoucherError(`العقد بحالة «${core.contract.status}» — لا يقبل حركات مالية`);
      }
      if (core.contract.status === "ملغى") {
        throw new VoucherError(`العقد بحالة «${core.contract.status}» — لا يقبل حركات مالية`);
      }
      const dueValue = r3(Math.max(core.current, core.sup ? core.sup.totalDue : 0));
      const remaining = r3(dueValue - core.collected);
      if (amount > remaining + 1e-9 && !input.allowOverpay) {
        throw new VoucherError(
          `قيمة السند تتجاوز المبلغ المتبقي من العقد (${remaining} د.ك فقط). سيتم تسجيل الزيادة كـ (دفعة مقدمة) على العقد.`,
          422,
          { overpay: true, remaining }
        );
      }
      base.party = core.contract.customer.name;
      base.partyType = "customer";
      base.partyId = core.contract.customerId;
      base.lines = core.computed.lines;
      base.newCollected = r3(core.collected + amount);
      base.current = core.current;
      // البيان التلقائي (المكتبية V9.15.2/V6.1): يُملأ فقط عندما يُرسل الحقل فارغًا — المكتوب يدويًا لا يُستبدل
      if (!base.description.trim()) {
        if (input.links && input.links.length && base.lines) {
          const cName = contractDisplayName(core.contract);
          const stageNames = await stageNameMap(db, base.contractId!);
          const d = await describeForLinks(db, amount, input.links, base.lines, base.gatedIds, "receipt", cName, stageNames);
          base.description = d.text;
          if (!base.notes.trim() && d.stages.length) {
            base.notes = await applyDescriptionPrefix(db, "stage_note", "مرحلة العمل: " + d.stages.join(" + "));
          }
        } else if (String(input.allocation || "").trim()) {
          // قبض مخصّص لعقد إضافي/أمر تغييري — مرآة allocated_description
          base.description = await allocatedDescription(
            db, base.contractId!, amount, String(input.allocation || "").trim(),
            contractDisplayName(core.contract));
        } else {
          base.description = await smartReceiptDescription(db, core, amount);
          if (!base.notes.trim()) base.notes = await smartReceiptStageNote(db, core, amount);
        }
      }
    } else {
      // قبض بلا عقد: يُحفظ العميل المسجّل من نفس الشركة إن اختير صراحة من النموذج
      // (partyType="customer" + partyId) — فيعمل تخصيص السداد الآلي على فواتيره
      // (Task 107 — FIFO على المعتمد حصرًا). التخصيص بالمعرّف حصرًا: لا اسم ولا بيان.
      // اختيار عميل غير موجود/ليس من هذه الشركة ⇒ رفض صريح — لا تحويل صامت لقبض عام.
      // بلا عميل مختار: يبقى قبضًا عامًا كما كان (partyType='' — يخضع لرسوم بنكية موزعة بالقيمة).
      if (base.partyType === "customer" && base.partyId) {
        const cust = await db.customer.findFirst({
          where: { id: base.partyId },
          select: { id: true, name: true },
        });
        if (!cust) {
          throw new VoucherError(
            `العميل المختار (معرّف ${base.partyId}) غير موجود في هذه الشركة — لا يمكن حفظ السند كقبض عام`,
            404
          );
        }
        base.party = cust.name; // لقطة الاسم من الدليل كما في قبض العقد
      } else {
        base.partyType = "";
        base.partyId = null;
      }
    }
    return base;
  }

  if (base.vtype === "payment") {
    base.account = normalizeAccount(input.account, base.method);
    if (base.method.includes("شيك")) base.chequeDueDate = parseDay(input.chequeDueDate);
    if (input.subContractId) {
      const sc = await db.subContract.findUnique({
        where: { id: intOr(input.subContractId, 0) },
        include: {
          subcontractor: { select: { id: true, name: true } },
          contract: { select: { id: true, status: true, contractName: true, description: true, contractNumber: true } },
        },
      });
      if (!sc) throw new VoucherError("عقد الباطن غير موجود", 404);
      if (sc.status === "ملغى") throw new VoucherError("لا يمكن الصرف على عقد باطن ملغى");
      if ("مغلق" === sc.contract.status && !input.allowClosedContract) {
        throw new VoucherError(`العقد الأب بحالة «${sc.contract.status}» — لا يقبل حركات مالية`);
      }
      if (sc.contract.status === "ملغى") {
        throw new VoucherError(`العقد الأب بحالة «${sc.contract.status}» — لا يقبل حركات مالية`);
      }
      base.subContractId = sc.id;
      base.contractId = sc.contractId;
      base.party = sc.subcontractor.name;
      base.partyType = "subcontractor";
      base.partyId = sc.subcontractorId;
      const cap = await subPaymentCap(db, { contractId: sc.contractId, subcontractorId: sc.subcontractorId });
      if (amount > cap.remaining + 1e-9 && !input.allowOverpay) {
        throw new VoucherError(
          `قيمة السند تتجاوز المتبقي لمقاول الباطن (${cap.remaining} د.ك فقط). سيتم تسجيل الزيادة كـ (دفعة مقدمة) للمقاول.`,
          422,
          { overpay: true, remaining: cap.remaining }
        );
      }
      if (input.accountId) {
        const acc = await db.account.findUnique({ where: { id: intOr(input.accountId, 0) } });
        if (!acc || !acc.isActive || !acc.isLeaf || !acc.allowPosting || acc.type !== "expense") {
          throw new VoucherError("حساب المصروف المحدد غير صالح للترحيل");
        }
        base.accountId = acc.id;
        base.accountSnapshot = acc.name;
      }
      const subPlan = await computeSubPlan(sc.id);
      if (subPlan) {
        base.lines = subPlan.lines;
        base.gatedIds = new Set(subPlan.lines.filter((l) => l.gated).map((l) => l.id));
      }
      // البيان التلقائي لصرف الباطن: «سداد على الحساب — عقد …» أو صياغة الدفعات عند الربط (V9.15.17)
      if (!base.description.trim()) {
        const cName = contractDisplayName(sc.contract);
        if (base.lines) {
          const stageNames = await stageNameMap(db, sc.contractId);
          const d = await describeForLinks(db, amount, input.links || null, base.lines, base.gatedIds, "payment", cName, stageNames);
          base.description = d.text;
        } else {
          base.description = describeItems([], 0, cName);
        }
      }
      return base;
    }
    // صرف غير باطن: مصروف أو عهدة أو شريك
    if (base.partyType === "partner") {
      if (user.role !== "admin" && user.role !== "developer") {
        throw new VoucherError("جاري الشريك للمدير فقط", 403);
      }
      if (!base.party.trim()) throw new VoucherError("اسم الشريك مطلوب");
      return base;
    }
    if (input.custodyAccountId) {
      const acc = await db.account.findUnique({ where: { id: intOr(input.custodyAccountId, 0) } });
      if (!acc || !acc.isActive || acc.accountRole !== "custody") {
        throw new VoucherError("حساب العهدة غير صالح (يجب أن يكون من حسابات العُهد)");
      }
      base.custodyAccountId = acc.id;
      base.accountSnapshot = acc.name;
      if (!base.description.trim()) base.description = await applyDescriptionPrefix(db, "custody", "تسليم عهدة");
      if (input.accountId) {
        const exp = await db.account.findUnique({ where: { id: intOr(input.accountId, 0) } });
        if (exp && exp.isActive && exp.isLeaf && exp.allowPosting && exp.type === "expense") {
          base.accountId = exp.id;
          base.accountSnapshot = exp.name;
        }
      }
      return base;
    }
    // (جولة 6 — P1-4) سند صرف مورد: بلا حساب مصروف إطلاقًا — الطرف المدين مثبت
    // 2111 بالمحرك (جولة 4 P0-2)، والسداد محدود برصيد المورد مع تحذير الزيادة
    // كدفعة مقدمة للمورد (نمط overpay 422). المورد من supplierId أو partyId.
    if (base.partyType === "supplier") {
      const supId = base.supplierId || base.partyId || 0;
      if (!supId) throw new VoucherError("المورد مطلوب لسند صرف مورد");
      const sup = await db.supplier.findUnique({ where: { id: supId }, select: { id: true, name: true } });
      if (!sup) throw new VoucherError("المورد غير موجود");
      base.supplierId = sup.id;
      base.partyId = sup.id;
      if (!base.party.trim()) base.party = sup.name; // لقطة الاسم للعرض
      const balance = await computeSupplierBalance(db, sup.id);
      const over = supplierOverpayDecision(amount, balance, Boolean(input.allowOverpay));
      if (!over.ok) throw new VoucherError(over.error, over.status, over.extra);
      return base;
    }
    if (!input.accountId) {
      throw new VoucherError("حساب المصروف مطلوب لسند الصرف (أو حساب عهدة للتسليم، أو طرف شريك للمدير)");
    }
    const acc = await db.account.findUnique({ where: { id: intOr(input.accountId, 0) } });
    if (!acc || !acc.isActive || !acc.isLeaf || !acc.allowPosting || acc.type !== "expense") {
      throw new VoucherError("حساب المصروف غير موجود أو غير مسموح بالترحيل عليه");
    }
    base.accountId = acc.id;
    base.accountSnapshot = acc.name;
    if (base.partyType === "subcontractor" && base.partyId) {
      if (!base.contractId) throw new VoucherError("العقد مطلوب للصرف لمقاول باطن");
      if (!base.description.trim()) {
        const pc = await db.contract.findUnique({ where: { id: base.contractId }, select: { contractName: true, description: true, contractNumber: true } });
        if (pc) base.description = describeItems([], 0, contractDisplayName(pc));
      }
      const linked = await db.subContract.findFirst({
        where: { subcontractorId: base.partyId, contractId: base.contractId, status: { not: "ملغى" } },
      });
      if (!linked) throw new VoucherError("المقاول غير مرتبط بعقد باطن على هذا العقد");
      const cap = await subPaymentCap(db, { contractId: base.contractId, subcontractorId: base.partyId });
      if (amount > cap.remaining + 1e-9 && !input.allowOverpay) {
        throw new VoucherError(
          `قيمة السند تتجاوز المتبقي لمقاول الباطن (${cap.remaining} د.ك فقط). سيتم تسجيل الزيادة كـ (دفعة مقدمة) للمقاول.`,
          422,
          { overpay: true, remaining: cap.remaining }
        );
      }
    }
    return base;
  }

  if (base.vtype === "transfer") {
    const from = String(input.fromAccount || input.method || "").trim();
    const to = String(input.toAccount || input.account || "").trim();
    if (!from || !to) throw new VoucherError("حدد حساب المصدر وحساب الوجهة للتحويل");
    if (from === to) throw new VoucherError("حسابا التحويل يجب أن يختلفا (بنك ≠ صندوق)");
    const settings = await getSettingsRow();
    const bal = await computeAccountBalance(db, from, settings);
    if (amount > bal + 1e-9) {
      throw new VoucherError(`رصيد الحساب لا يكفي (المتاح في «${from}» هو ${bal} د.ك)`);
    }
    base.method = from;
    base.account = to;
    base.party = "تحويل داخلي";
    base.partyType = "transfer";
    base.partyId = null;
    if (!base.description.trim()) {
      base.description = await applyDescriptionPrefix(db, "transfer", `تحويل داخلي من ${from} إلى ${to}`);
    }
    return base;
  }

  if (base.vtype === "custody_return") {
    if (!input.custodyAccountId) throw new VoucherError("حساب العهدة مطلوب لسند إرجاع العهدة");
    const acc = await db.account.findUnique({ where: { id: intOr(input.custodyAccountId, 0) } });
    if (!acc || !acc.isActive || acc.accountRole !== "custody") throw new VoucherError("حساب العهدة غير صالح");
    const rem = await custodyRemaining(db, acc.id);
    if (amount > rem + 1e-9) {
      throw new VoucherError(`المبلغ يتجاوز متبقي العهدة (${rem} د.ك فقط)`);
    }
    base.custodyAccountId = acc.id;
    base.accountSnapshot = acc.name;
    base.account = normalizeAccount(input.account, base.method);
    base.party = base.party || acc.name;
    if (!base.description.trim()) base.description = await applyDescriptionPrefix(db, "custody", "إرجاع عهدة");
    return base;
  }

  // salary_deduction
  if (!input.advanceEmployeeId) throw new VoucherError("الموظف مطلوب لسند خصم الراتب");
  const emp = await db.employee.findUnique({ where: { id: intOr(input.advanceEmployeeId, 0) } });
  if (!emp) throw new VoucherError("الموظف غير موجود", 404);
  const bal = await employeeAdvanceRemaining(db, emp.id);
  if (amount > bal + 1e-9) {
    throw new VoucherError(`المبلغ يتجاوز رصيد سلفة الموظف (${bal} د.ك فقط)`);
  }
  // HR-2 — المنع الصارم (docs/hr-2-design.md §8): موظف مشمول بمسير غير ملغى لشهر السند
  // ⇒ خصم السلف يجري آليًا ضمن المسير، وSD اليدوي يفكك خط الأنابيب الموحد — 409 عربي واضح.
  const sdMonth = String(input.vdate || "").slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(sdMonth)) {
    const inBatch = await db.payrollRecord.findFirst({
      where: { employeeId: emp.id, batch: { month: sdMonth, status: { not: "cancelled" } } },
      select: { id: true },
    });
    if (inBatch) {
      throw new VoucherError(
        `الموظف «${emp.name}» مشمول بمسير شهر ${sdMonth} — خصم سلفته يتم آليًا ضمن المسير، ولا يُقبل سند خصم يدوي`,
        409
      );
    }
  }
  base.advanceEmployeeId = emp.id;
  base.party = base.party || emp.name;
  base.account = normalizeAccount(input.account, base.method);
  return base;
}

/**
 * النواة داخل المعاملة — إنشاء السند بترقيمه وقيدِه وتخصيص فواتيره وaudit داخل tx قائمة.
 * تستهلكها createVoucher (بمعاملتها الخاصة وإعادة المحاولة) ونقاط البيع
 * (داخل معاملة البيع الكبرى — docs/sales-design.md §5: فاتورة + سند + إذن صرف بمعاملة واحدة).
 */
export async function createVoucherTx(
  tx: Tx,
  prep: PreparedVoucher,
  user: { id: number; username: string; role: string },
  input: { links?: { lineId: number; amount: number }[] } = {},
  accCodes: ResolvedAccountCodes
): Promise<{ id: number; voucherNumber: string }> {
  const voucherNumber = await nextNumber(VOUCHER_PREFIX[prep.vtype], 4, tx);
  const voucher = await tx.voucher.create({
    data: {
      voucherNumber,
      vtype: prep.vtype,
      vdate: prep.vdate,
      party: prep.party,
      partyType: prep.partyType,
      partyId: prep.partyId,
      method: prep.method,
      account: prep.account,
      accountId: prep.accountId,
      accountSnapshot: prep.accountSnapshot || null,
      custodyAccountId: prep.custodyAccountId,
      advanceEmployeeId: prep.advanceEmployeeId,
      amount: prep.amount,
      description: prep.description,
      notes: prep.notes,
      contractId: prep.contractId,
      subContractId: prep.subContractId,
      boqItemId: prep.boqItemId,
      costCenter: prep.costCenter,
      expenseCustomerId: prep.expenseCustomerId,
      supplierId: prep.supplierId,
      chequeDueDate: prep.chequeDueDate,
      allocation: prep.allocation,
    },
  });

  // جولة 12 — 12-1: سند بطريقة «شيك» ⇒ صف دورة حياة الشيك (القبض «تحت التحصيل»/الصرف «صادر»)
  let hasChequeRow = false;
  if (isChequeMethod(prep.method) && (prep.vtype === "receipt" || prep.vtype === "payment")) {
    await ensureChequeForVoucherTx(
      tx,
      {
        id: voucher.id,
        voucherNumber: voucher.voucherNumber,
        vtype: prep.vtype,
        amount: prep.amount,
        vdate: prep.vdate,
        chequeDueDate: prep.chequeDueDate,
      },
      { chequeNumber: prep.chequeNumber, chequeBankName: prep.chequeBankName }
    );
    hasChequeRow = true;
  }

  // الروابط الصريحة (قبض على payment_plan / صرف على sub_payment_plan)
  if ((prep.vtype === "receipt" || prep.vtype === "payment") && prep.lines) {
    if ((input.links || []).length > 0) {
      const chk = checkSelection((input.links || []).map((l) => intOr(l.lineId, 0)), prep.lines, prep.gatedIds);
      if (!chk.valid) throw new VoucherError(chk.message);
    }
    const res = await applyLinks(tx, {
      voucherId: voucher.id,
      kind: prep.vtype === "receipt" ? "receipt" : "payment",
      amount: prep.amount,
      links: input.links || [],
      lines: prep.lines,
      gatedIds: prep.gatedIds,
    });
    if (res.advance > 0) {
      await tx.voucher.update({ where: { id: voucher.id }, data: { advanceAmount: res.advance } });
    }
  }

  // Task 107 — تخصيص القبض على فواتير العميل المفتوحة FIFO (المصدر الوحيد لحالة السداد)
  let invoiceAllocations: VoucherJournalInvoiceAllocation[] = [];
  if (prep.vtype === "receipt") {
    invoiceAllocations = await reallocateVoucherInvoiceLinks(tx, {
      id: voucher.id,
      voucherNumber,
      vtype: prep.vtype,
      cancelled: false,
      amount: Number(prep.amount),
      customerId: prep.expenseCustomerId ?? (prep.partyType === "customer" ? prep.partyId : null),
      contractId: prep.contractId,
    });
  }

  // القيد المحاسبي التلقائي
  await insertVoucherJournal(tx, {
    id: voucher.id,
    voucherNumber: voucher.voucherNumber,
    vtype: prep.vtype,
    vdate: prep.vdate,
    amount: prep.amount,
    account: prep.account,
    method: prep.method,
    contractId: prep.contractId,
    subContractId: prep.subContractId,
    accountId: prep.accountId,
    custodyAccountId: prep.custodyAccountId,
    accountSnapshot: prep.accountSnapshot,
    partyType: prep.partyType,
    // الأبعاد الكاملة على سطر القيد (Task 106)
    customerId: prep.expenseCustomerId ?? (prep.partyType === "customer" ? prep.partyId : null),
    boqItemId: prep.boqItemId,
    employeeId: prep.advanceEmployeeId,
    costCenter: prep.costCenter,
    // تخصيص السداد على الفواتير (Task 107) — يفتح دائنًا إضافيًا على الذمم
    invoiceAllocations,
    // جولة 12 — 12-1: صف الشيك موجود ⇒ طرف النقد يتحول 1130/2130
    hasChequeRow,
  }, accCodes);

  // الرسوم البنكية للقبض
  if (prep.vtype === "receipt") {
    const settings = await getSettingsRow(tx);
    const methods = await tx.paymentMethod.findMany();
    const fee = receiptBankFee(
      prep.method,
      prep.amount,
      methods.map((m) => ({ name: m.name, feeType: m.feeType, feeValue: Number(m.feeValue), isActive: m.isActive })),
      {
        bankFeeAmount: Number(settings.bankFeeAmount),
        bankFeeMethod: settings.bankFeeMethod,
        bankFeeEnabled: settings.bankFeeEnabled,
      }
    );
    if (fee > EPS) {
      if (prep.contractId) {
        await createFeeChildVoucher(tx, {
          parent: {
            id: voucher.id,
            voucherNumber: voucher.voucherNumber,
            vdate: prep.vdate,
            method: prep.method,
            account: prep.account,
            contractId: prep.contractId,
          },
          fee,
        }, accCodes);
      } else {
        // قبض بلا عقد: سند ابن واحد + توزيع بالقيمة في القيود
        const child = await createFeeChildVoucher(tx, {
          parent: {
            id: voucher.id,
            voucherNumber: voucher.voucherNumber,
            vdate: prep.vdate,
            method: prep.method,
            account: prep.account,
            contractId: null,
          },
          fee,
          allocationRows: [],
        }, accCodes);
        const allocContracts = await activeContractsForAllocation(tx);
        const rows = allocateByValue(fee, allocContracts);
        // S2-2 — مدين الرسوم بالحساب المُحسم من المفتاح accounts.bankFees لا بالاسم
        const feeAcc = await ensureBankCommissionAccount(tx, accCodes);
        for (const row of rows) {
          await postNamedEntry(tx, {
            entryDate: prep.vdate,
            description: `توزيع رسوم بنكية بالقيمة عن ${voucher.voucherNumber}`,
            debit: { name: feeAcc.name, accountId: feeAcc.id },
            credit: { name: prep.account || "البنك" },
            amount: row.amount,
            dims: { contractId: row.contractId },
            sourceType: "bank_fee_alloc",
            sourceId: child.id,
          }, accCodes);
        }
      }
    }
  }

  // الأحداث والتعليق التلقائي
  if (prep.contractId) {
    await tx.contractEvent.create({
      data: {
        contractId: prep.contractId,
        eventType: VOUCHER_TYPE_LABELS[prep.vtype],
        description: `${VOUCHER_TYPE_LABELS[prep.vtype]} ${voucher.voucherNumber} بمبلغ ${prep.amount}${prep.party ? ` — ${prep.party}` : ""}`,
        username: user.username,
      },
    });
    if (prep.vtype === "receipt" && prep.newCollected !== undefined && prep.current !== undefined && prep.newCollected > prep.current + EPS) {
      await tx.contractEvent.create({
        data: {
          contractId: prep.contractId,
          eventType: "تعليق تلقائي",
          description: `يوجد دفع مقدم/زيادة: ${r3(prep.newCollected - prep.current)}`,
          username: user.username,
        },
      });
    }
  }
  await audit(tx, {
    username: user.username,
    action: "إنشاء",
    entityType: "voucher",
    entityId: voucher.id,
    entityName: voucher.voucherNumber,
  });
  return { id: voucher.id, voucherNumber: voucher.voucherNumber };
}

/** إنشاء السند داخل معاملة مع إعادة المحاولة عند تضارب الترقيم (5×) */
export async function createVoucher(
  input: CreateVoucherInput,
  user: { id: number; username: string; role: string }
): Promise<{ id: number; voucherNumber: string }> {
  const prep = await prepareVoucher(input, user);
  // (إعادة الصياغة — قاعدة المالك): الحسم قبل بدء أي معاملة — قراءة مخزن واحدة على
  // الاتصال العادي ثم تُمرَّر الأكواد لدوال الترحيل؛ لا قراءة companySetting داخل المعاملة.
  const accCodes = await resolvePostingAccountCodes();
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const created = await db.$transaction((tx) => createVoucherTx(tx, prep, user, input, accCodes));
      return created;
    } catch (e) {
      if (e instanceof VoucherError) throw e;
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && attempt < 4) {
        lastError = e; // تضارب رقم السند — أعِد المحاولة برقم جديد
        continue;
      }
      lastError = e;
      break;
    }
  }
  console.error("فشل إنشاء السند:", lastError);
  throw new VoucherError("تعذر إنشاء السند، حاول مجددًا", 500);
}

// ==================== تعديل السند ====================

export interface UpdateVoucherBody {
  amount?: number;
  method?: string;
  account?: string;
  vdate?: string;
  party?: string;
  description?: string;
  links?: { lineId: number; amount: number }[];
  allowOverpay?: boolean;
  chequeDueDate?: string;
}

export async function updateVoucher(
  id: number,
  body: UpdateVoucherBody,
  user: { id: number; username: string; role: string }
): Promise<{ id: number; voucherNumber: string }> {
  const v = await db.voucher.findUnique({ where: { id }, include: { contract: { select: { status: true } } } });
  if (!v) throw new VoucherError("السند غير موجود", 404);
  if (v.cancelled) throw new VoucherError("لا يمكن تعديل سند ملغى");
  if (v.vtype === "custody_return" || v.vtype === "salary_deduction") {
    throw new VoucherError("ممنوع تعديل سندات إرجاع العهدة وخصم الراتب — ألغِ السند وأنشئ بديلًا");
  }

  const keys = Object.keys(body);
  const descOnly = keys.length > 0 && keys.every((k) => k === "description");
  if (user.role !== "admin" && user.role !== "developer") {
    if (!descOnly) throw new VoucherError("السكرتير يمكنه تعديل وصف السند فقط", 403);
  }

  const newAmount = body.amount !== undefined ? Number(body.amount) : Number(v.amount);
  if (!Number.isFinite(newAmount) || !(newAmount > 0)) throw new VoucherError("قيمة السند يجب أن تكون أكبر من صفر");
  const newMethod = body.method !== undefined ? String(body.method).trim() : v.method;
  const newAccount = body.account !== undefined ? normalizeAccount(String(body.account), newMethod) : v.account;
  const newVdate = body.vdate !== undefined ? parseDay(body.vdate) : v.vdate;
  if (!newVdate) throw new VoucherError("تاريخ السند غير صالح");
  const newParty = body.party !== undefined ? String(body.party).trim() : v.party;
  const newDescription = body.description !== undefined ? String(body.description) : v.description;
  const newLinks = Array.isArray(body.links) ? (body.links as { lineId: number; amount: number }[]) : null;
  const newCheque = newMethod.includes("شيك")
    ? body.chequeDueDate !== undefined
      ? parseDay(body.chequeDueDate)
      : v.chequeDueDate
    : "";

  // جولة 12 — 12-1: سند مربوط بشيك نشط — منع تغيير الطريقة ومنع التعديل بعد مرحلة مستقرة،
  // ومزامنة قيمة/استحقاق الشيك مع السند ما دام في حالته الابتدائية
  const chequeRow = await db.cheque.findUnique({ where: { voucherId: v.id } });
  if (chequeRow && chequeRow.status !== "ملغى") {
    if (!isChequeMethod(newMethod)) {
      throw new VoucherError("السند مربوط بشيك — لا يمكن تغيير طريقة الدفع؛ ألغِ السند وأنشئ بديلًا", 409);
    }
    if (!isChequeInitialStatus(chequeRow.status)) {
      throw new VoucherError(
        `الشيك ${chequeRow.chequeNumber || String(chequeRow.id)} بحالة «${chequeRow.status}» — لا يمكن تعديل السند`,
        409
      );
    }
  }

  // فحوص السقوف مع استثناء السند نفسه
  if (v.vtype === "receipt" && v.contractId) {
    const core = await loadContractCore(v.contractId, { excludeVoucherId: v.id });
    if (core) {
      const dueValue = r3(Math.max(core.current, core.sup ? core.sup.totalDue : 0));
      const remaining = r3(dueValue - core.collected);
      if (newAmount > remaining + 1e-9 && !body.allowOverpay) {
        throw new VoucherError(
          `قيمة السند تتجاوز المبلغ المتبقي من العقد (${remaining} د.ك فقط). سيتم تسجيل الزيادة كـ (دفعة مقدمة) على العقد.`,
          422,
          { overpay: true, remaining }
        );
      }
    }
  }
  if (v.vtype === "payment" && v.partyType === "subcontractor" && v.partyId && v.contractId) {
    const cap = await subPaymentCap(db, {
      contractId: v.contractId,
      subcontractorId: v.partyId,
      excludeVoucherId: v.id,
    });
    if (newAmount > cap.remaining + 1e-9 && !body.allowOverpay) {
      throw new VoucherError(
        `قيمة السند تتجاوز المتبقي لمقاول الباطن (${cap.remaining} د.ك فقط). سيتم تسجيل الزيادة كـ (دفعة مقدمة) للمقاول.`,
        422,
        { overpay: true, remaining: cap.remaining }
      );
    }
  }
  if (v.vtype === "transfer") {
    const from = newMethod;
    const to = newAccount;
    if (!from || !to) throw new VoucherError("حدد حساب المصدر وحساب الوجهة للتحويل");
    if (from === to) throw new VoucherError("حسابا التحويل يجب أن يختلفان");
    const settings = await getSettingsRow();
    let bal = await computeAccountBalance(db, from, settings);
    if (v.method === from) bal = r3(bal + Number(v.amount)); // أعد مبلغ السند نفسه للمصدر
    if (newAmount > bal + 1e-9) throw new VoucherError(`رصيد الحساب لا يكفي (المتاح في «${from}» هو ${bal} د.ك)`);
  }

  const methodChanged = newMethod !== v.method;
  const amountChanged = r3(newAmount) !== r3(Number(v.amount));

  // البيان التلقائي عند التعديل (V9.15.2): حقل البيان المُرسل فارغًا يُملأ بقواعد المكتبي
  let finalDescription = newDescription;
  if (body.description !== undefined && !newDescription.trim()) {
    if (v.vtype === "receipt" && v.contractId) {
      const core = await loadContractCore(v.contractId, { excludeVoucherId: v.id });
      if (core) {
        const alloc = String(v.allocation || "").trim();
        if (alloc) {
          finalDescription = await allocatedDescription(
            db, v.contractId, newAmount, alloc,
            contractDisplayName(core.contract), v.id);
        } else {
          finalDescription = await smartReceiptDescription(db, core, newAmount);
        }
      }
    } else if (v.vtype === "payment" && v.subContractId) {
      const subPlan = await computeSubPlan(v.subContractId, { excludeVoucherId: v.id });
      if (subPlan) {
        const pc = await db.contract.findUnique({ where: { id: subPlan.subContract.contractId }, select: { contractName: true, description: true, contractNumber: true } });
        if (pc) {
          const stageNames = await stageNameMap(db, subPlan.subContract.contractId);
          const gated = new Set(subPlan.lines.filter((l) => l.gated).map((l) => l.id));
          finalDescription = (await describeForLinks(db, newAmount, newLinks, subPlan.lines, gated, "payment", contractDisplayName(pc), stageNames, v.id)).text;
        }
      }
    } else if (v.vtype === "payment" && v.contractId) {
      const pc = await db.contract.findUnique({ where: { id: v.contractId }, select: { contractName: true, description: true, contractNumber: true } });
      if (pc) finalDescription = describeItems([], 0, contractDisplayName(pc));
    } else if (v.vtype === "transfer") {
      finalDescription = await applyDescriptionPrefix(db, "transfer", `تحويل داخلي من ${newMethod} إلى ${newAccount}`);
    }
  }

  // الخطة لروابط التعديل (باستثناء السند نفسه)
  let lines: ComputedPlanLine[] | null = null;
  let gatedIds = new Set<number>();
  if (newLinks && v.vtype === "receipt" && v.contractId) {
    lines = await computePlanLines(db, v.contractId, { excludeVoucherId: v.id });
  }
  if (newLinks && v.vtype === "payment" && v.subContractId) {
    const subPlan = await computeSubPlan(v.subContractId, { excludeVoucherId: v.id });
    if (subPlan) {
      lines = subPlan.lines;
      gatedIds = new Set(subPlan.lines.filter((l) => l.gated).map((l) => l.id));
    }
  }
  if (newLinks && !lines) throw new VoucherError("لا توجد خطة دفعات مرتبطة بهذا السند لربطها");

  // (إعادة الصياغة — قاعدة المالك): الحسم قبل بدء المعاملة — لا قراءة companySetting داخلها.
  const accCodes = await resolvePostingAccountCodes();
  await db.$transaction(async (tx) => {
    await tx.voucher.update({
      where: { id: v.id },
      data: {
        amount: newAmount,
        method: newMethod,
        account: newAccount,
        vdate: newVdate,
        party: newParty,
        description: finalDescription,
        chequeDueDate: newCheque,
      },
    });

    // جولة 12 — 12-1: مزامنة صف الشيك مع قيمة/استحقاق السند في حالته الابتدائية
    if (chequeRow && chequeRow.status !== "ملغى") {
      await tx.cheque.update({
        where: { id: chequeRow.id },
        data: { amount: newAmount, dueDate: newCheque || chequeRow.dueDate },
      });
    }

    if (newLinks && lines) {
      if (newLinks.length > 0) {
        const chk = checkSelection(newLinks.map((l) => intOr(l.lineId, 0)), lines, gatedIds);
        if (!chk.valid) throw new VoucherError(chk.message);
      }
      const res = await applyLinks(tx, {
        voucherId: v.id,
        kind: v.vtype === "receipt" ? "receipt" : "payment",
        amount: newAmount,
        links: newLinks,
        lines,
        gatedIds,
      });
      await tx.voucher.update({ where: { id: v.id }, data: { advanceAmount: res.advance } });
    }

    // Task 107 — إعادة تخصيص القبض على الفواتير بعد تعديل المبلغ/العميل/العقد
    let invoiceAllocations: VoucherJournalInvoiceAllocation[] = [];
    if (v.vtype === "receipt") {
      invoiceAllocations = await reallocateVoucherInvoiceLinks(tx, {
        id: v.id,
        voucherNumber: v.voucherNumber,
        vtype: v.vtype,
        cancelled: false,
        amount: newAmount,
        customerId: v.expenseCustomerId ?? (v.partyType === "customer" ? v.partyId : null),
        contractId: v.contractId,
      });
    }

    // عكس القيد القديم وإعادة إنشاء القيد
    await reverseVoucherJournals(tx, v.id, "تعديل السند");
    await insertVoucherJournal(tx, {
      id: v.id,
      voucherNumber: v.voucherNumber,
      vtype: v.vtype,
      vdate: newVdate,
      amount: newAmount,
      account: newAccount,
      method: newMethod,
      contractId: v.contractId,
      subContractId: v.subContractId,
      accountId: v.accountId,
      custodyAccountId: v.custodyAccountId,
      accountSnapshot: v.accountSnapshot ?? "",
      partyType: v.partyType,
      // الأبعاد الكاملة على سطر القيد (Task 106)
      customerId: v.expenseCustomerId ?? (v.partyType === "customer" ? v.partyId : null),
      boqItemId: v.boqItemId,
      projectId: v.projectId,
      employeeId: v.advanceEmployeeId,
      costCenter: v.costCenter,
      // تخصيص السداد على الفواتير (Task 107)
      invoiceAllocations,
    }, accCodes);

    // إعادة موازنة رسوم الأبناء عند تغيّر method/amount
    if (v.vtype === "receipt" && (methodChanged || amountChanged)) {
      const children = await tx.voucher.findMany({ where: { parentVoucherId: v.id, cancelled: false } });
      for (const ch of children) {
        await tx.voucher.update({
          where: { id: ch.id },
          data: { cancelled: true, cancelReason: "إلغاء تلقائي بعد تعديل الأب", cancelledAt: todayStr() },
        });
        await reverseVoucherJournals(tx, ch.id, "إلغاء تلقائي بعد تعديل الأب");
      }
      const settings = await getSettingsRow(tx);
      const methods = await tx.paymentMethod.findMany();
      const fee = receiptBankFee(
        newMethod,
        newAmount,
        methods.map((m) => ({ name: m.name, feeType: m.feeType, feeValue: Number(m.feeValue), isActive: m.isActive })),
        {
          bankFeeAmount: Number(settings.bankFeeAmount),
          bankFeeMethod: settings.bankFeeMethod,
          bankFeeEnabled: settings.bankFeeEnabled,
        }
      );
      if (fee > EPS) {
        if (v.contractId) {
          await createFeeChildVoucher(tx, {
            parent: { id: v.id, voucherNumber: v.voucherNumber, vdate: newVdate, method: newMethod, account: newAccount, contractId: v.contractId },
            fee,
          }, accCodes);
        } else {
          const child = await createFeeChildVoucher(tx, {
            parent: { id: v.id, voucherNumber: v.voucherNumber, vdate: newVdate, method: newMethod, account: newAccount, contractId: null },
            fee,
            allocationRows: [],
          }, accCodes);
          const allocContracts = await activeContractsForAllocation(tx);
          const rows = allocateByValue(fee, allocContracts);
          // S2-2 — مدين الرسوم بالحساب المُحسم من المفتاح accounts.bankFees لا بالاسم
          const feeAcc = await ensureBankCommissionAccount(tx, accCodes);
          for (const row of rows) {
            await postNamedEntry(tx, {
              entryDate: newVdate,
              description: `توزيع رسوم بنكية بالقيمة عن ${v.voucherNumber}`,
              debit: { name: feeAcc.name, accountId: feeAcc.id },
              credit: { name: newAccount || "البنك" },
              amount: row.amount,
              dims: { contractId: row.contractId },
              sourceType: "bank_fee_alloc",
              sourceId: child.id,
            }, accCodes);
          }
        }
      }
    }

    if (v.contractId) {
      await tx.contractEvent.create({
        data: {
          contractId: v.contractId,
          eventType: "تعديل سند",
          description: `تعديل ${VOUCHER_TYPE_LABELS[v.vtype]} ${v.voucherNumber} — المبلغ ${newAmount}`,
          username: user.username,
        },
      });
    }
    await audit(tx, {
      username: user.username,
      action: "تعديل",
      entityType: "voucher",
      entityId: v.id,
      entityName: v.voucherNumber,
    });
  });

  return { id: v.id, voucherNumber: v.voucherNumber };
}

// ==================== إلغاء السند ====================

/** حواجز الإلغاء بالترتيب — تعيد رسالة الخطأ أو null */
export async function voucherCancelBarrier(voucherId: number): Promise<string | null> {
  const v = await db.voucher.findUnique({ where: { id: voucherId } });
  if (!v) return "السند غير موجود";
  if (v.cancelled) return "السند ملغى مسبقًا";
  // (أ) مطالبات سارية على العقد
  if (v.contractId) {
    const claims = await db.claim.findMany({
      where: { contractId: v.contractId, status: { notIn: CLAIM_BLOCK_STATUSES } },
      select: { claimNumber: true },
      take: 6,
      orderBy: { id: "asc" },
    });
    if (claims.length > 0) {
      return `توجد مطالبات مالية سارية (${claims.map((c) => c.claimNumber).join("، ")}) — لا يمكن إلغاء السند`;
    }
  }
  // (ب) سند تسليم عهدة له تصفية سارية
  if (v.vtype === "payment" && v.custodyAccountId && !v.accountId) {
    const settlements = await db.voucher.count({
      where: { custodyAccountId: v.custodyAccountId, expenseGroupRef: { not: "" }, cancelled: false, id: { not: v.id } },
    });
    if (settlements > 0) return "لا يمكن إلغاء تسليم عهدة مصفّاة";
  }
  // (ج) سند سلفة عليه ردود/خصومات سارية تتجاوز
  if (v.vtype === "payment" && v.advanceEmployeeId) {
    const bal = await employeeAdvanceRemaining(db, v.advanceEmployeeId);
    if (r3(bal - Number(v.amount)) < -EPS) {
      return "لا يمكن إلغاء سلفة عليها ردود/خصومات سارية تتجاوز رصيدها";
    }
  }
  // (د) جولة 12 — 12-1: سند مربوط بشيك في حالة مستقرة — الشيك مرحّل محاسبيًا ولا يُلغى السند
  const chq = await db.cheque.findUnique({ where: { voucherId } });
  if (chq && isChequeSettledStatus(chq.status)) {
    return `الشيك ${chq.chequeNumber || String(chq.id)} بحالة «${chq.status}» — لا يمكن إلغاء السند (الشيك مرحّل محاسبيًا)`;
  }
  return null;
}

/**
 * إلغاء موثق داخل معاملة: إلغاء ناعم + أبناء تلقائيًا + عكس القيود + إعادة فتح الدفعات المغطاة.
 * تُستدعى بعد اجتياز الحواجز.
 */
export async function cancelVoucherTx(
  tx: Tx,
  voucherId: number,
  reason: string,
  username: string,
  opts: { childReason?: string } = {}
): Promise<{ voucherNumber: string; reopened: number }> {
  const v = await tx.voucher.findUnique({ where: { id: voucherId } });
  if (!v) throw new VoucherError("السند غير موجود", 404);
  if (v.cancelled) throw new VoucherError("السند ملغى مسبقًا");

  // الخطة قبل الإلغاء (السند ما يزال ساريًا داخل المعاملة)
  let beforeRem = new Map<number, number>();
  if (v.contractId) {
    const before = await computePlanLines(tx, v.contractId);
    beforeRem = new Map(before.map((l) => [l.id, l.remaining]));
  }

  const today = todayStr();
  await tx.voucher.update({
    where: { id: v.id },
    data: { cancelled: true, cancelReason: reason, cancelledAt: today },
  });

  // إلغاء تلقائي للأبناء (سندات الرسوم)
  const children = await tx.voucher.findMany({ where: { parentVoucherId: v.id, cancelled: false } });
  const childReason = opts.childReason || "إلغاء تلقائي مع الأب";
  for (const ch of children) {
    await tx.voucher.update({
      where: { id: ch.id },
      data: { cancelled: true, cancelReason: childReason, cancelledAt: today },
    });
    await reverseVoucherJournals(tx, ch.id, childReason);
  }

  // عكس قيود الأب
  await reverseVoucherJournals(tx, v.id, reason);

  // جولة 12 — 12-1: تعليم الشيك المرتبط «ملغى» بعد عكس قيود السند
  await markChequeCancelledTx(tx, v.id, reason);

  // Task 107 — مسح تخصيص الفواتير وإعادة فتح المسدد عليها (المصدر الوحيد لحالة السداد)
  await reallocateVoucherInvoiceLinks(tx, {
    id: v.id,
    voucherNumber: v.voucherNumber,
    vtype: v.vtype,
    cancelled: true,
    amount: Number(v.amount),
    customerId: v.expenseCustomerId ?? (v.partyType === "customer" ? v.partyId : null),
    contractId: v.contractId,
  });

  // المرحلة (أ) — إلغاء سند صرف مستخلص باطن ⇒ رجوع المستخلص إلى «معتمد» تلقائيًا
  // (docs/retention-subipc-advance-design.md §3.5 — لا إلغاء للمدفوع إلا عبر سنده)
  const paidCerts = await tx.subCertificate.findMany({ where: { paidVoucherId: v.id } });
  for (const pc of paidCerts) {
    await tx.subCertificate.update({
      where: { id: pc.id },
      data: { status: "معتمد", paidVoucherId: null },
    });
    await audit(tx, {
      username,
      action: "رجوع حالة",
      entityType: "subCertificate",
      entityId: pc.id,
      entityName: pc.certNumber,
      oldStatus: "مدفوع",
      newStatus: "معتمد",
      reason: `إلغاء سند الصرف ${v.voucherNumber}`,
    });
  }

  // إعادة فتح الدفعات المغطاة
  let reopened = 0;
  if (v.contractId) {
    const after = await computePlanLines(tx, v.contractId);
    for (const l of after) {
      const b = beforeRem.get(l.id) ?? 0;
      if (b <= EPS && l.remaining > EPS) {
        await tx.paymentPlanItem.update({
          where: { id: l.id },
          data: { notes: `أعيد فتحه بإلغاء السند ${v.voucherNumber}` },
        });
        reopened += 1;
      }
    }
    await tx.contractEvent.create({
      data: {
        contractId: v.contractId,
        eventType: "إلغاء سند",
        description: `إلغاء ${VOUCHER_TYPE_LABELS[v.vtype] || v.vtype} ${v.voucherNumber} بمبلغ ${Number(v.amount)} — السبب: ${reason}`,
        username,
      },
    });
    if (reopened > 0) {
      await tx.contractEvent.create({
        data: {
          contractId: v.contractId,
          eventType: "إعادة فتح دفعات",
          description: `أُعيد فتح ${reopened} دفعة بإلغاء السند ${v.voucherNumber}`,
          username,
        },
      });
    }
  }
  await audit(tx, {
    username,
    action: "إلغاء",
    entityType: "voucher",
    entityId: v.id,
    entityName: v.voucherNumber,
    reason,
  });
  return { voucherNumber: v.voucherNumber, reopened };
}

// ==================== استعادة سلفة ملغاة (V8.4) ====================

/**
 * استعادة سلفة موظف ملغاة داخل معاملة (V8.4 — سلف الموظفين فقط، مطابق للمكتبي):
 * إعادة ترحيل القيود الأصلية كما هي (بدون عكس) بنوع voucher_restore —
 * فتصبح الشبكة المحاسبية: أصلي + عكس الإلغاء (voucher_cancel) + الاستعادة = أصلي.
 * ثم رفع الإلغاء (cancelled=false) — أرصدة السلف تُحسب من صفوف cancelled=false فتعود تلقائيًا.
 * ملاحظة: أبناء الرسوم البنكية الملغون مع الأب لا يُعادون تلقائيًا (سلوك المكتبي).
 */
export async function restoreVoucherTx(
  tx: Tx,
  voucherId: number,
  username: string,
  reason = ""
): Promise<{ voucherNumber: string; amount: number }> {
  const v = await tx.voucher.findUnique({ where: { id: voucherId } });
  if (!v) throw new VoucherError("السند غير موجود", 404);
  if (!v.cancelled) throw new VoucherError("السند غير ملغى");
  if (!v.advanceEmployeeId) throw new VoucherError("هذا الإجراء مخصص لسلف الموظفين.");

  // القيود الأصلية للسند (بأصناف قيود السندات) — تُنسخ بنفس أطرافها دون عكس (استعادة سلفة)
  const originals = await tx.journalEntry.findMany({
    where: { sourceType: { in: VOUCHER_JOURNAL_SOURCES }, sourceId: voucherId },
    include: { lines: { orderBy: { sort: "asc" } } },
  });
  const desc = `استعادة قيد السند ${v.voucherNumber}${reason ? ` — ${reason}` : ""}`;
  for (const r of originals) {
    if (r.status !== "posted") continue;
    await postJournalEntry(
      tx,
      {
        entryDate: todayStr(),
        description: desc,
        sourceType: "voucher_restore",
        sourceId: voucherId,
        lines: r.lines.map((l) => ({
          accountId: l.accountId,
          debit: Number(l.debit),
          credit: Number(l.credit),
          description: l.description,
          customerId: l.customerId,
          contractId: l.contractId,
          subContractId: l.subContractId,
          boqItemId: l.boqItemId,
          projectId: l.projectId,
          employeeId: l.employeeId,
          costCenter: l.costCenter,
        })),
      },
      "النظام (آلي)"
    );
  }

  await tx.voucher.update({
    where: { id: v.id },
    data: { cancelled: false, cancelReason: "", cancelledAt: "" },
  });

  await audit(tx, {
    username,
    action: "استعادة",
    entityType: "voucher",
    entityId: v.id,
    entityName: v.voucherNumber,
    reason: reason || "استعادة سلفة موظف",
  });

  return { voucherNumber: v.voucherNumber, amount: Number(v.amount) };
}
