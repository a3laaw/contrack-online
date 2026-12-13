import "server-only";
import { Prisma, type PrismaClient } from "@prisma/client";
import { EPS, r3 } from "@/lib/contrack-core";
import type { ResolvedAccountCodes } from "@/lib/default-accounts-server";
import {
  resolvePostingSide,
  type RuleChartAccount,
} from "@/lib/posting-rules-core";
import { loadChartCandidates, loadPostingRules, type VoucherJournalInvoiceAllocation } from "@/lib/posting-rules-server";
import { buildAccountResolver, postJournalEntry, resolveNamedSide, reverseJournalEntry } from "@/lib/journal-server";
import { resolveContractSubsidiary } from "@/lib/subsidiary-server";
import {
  buildInvoiceIssueLines,
  computeAdvanceRecovery,
} from "@/lib/phase-a-core";
import {
  boqItemAvailable,
  computeCumulativeSnapshots,
  validateInvoiceBoqLines,
} from "@/lib/boq-invoice-core";
import {
  canInvoiceApprove,
  INV_STATE_APPROVED,
} from "@/lib/invoice-state-core";

/** تحويل آمن لرقم (مرآة numOr — محلية لكسر دورة الاستيراد مع contrack-server) */
const numOr = (v: unknown, d: number): number => {
  const n = typeof v === "string" ? Number(v.trim()) : Number(v);
  return Number.isFinite(n) ? n : d;
};

type Tx = Prisma.TransactionClient;

/**
 * invoice-server.ts — نواة الفواتير — Task 107 (منهج النواة الواحدة).
 *  • postInvoiceIssueEntry: قيد الإصدار الآلي (مدين ذمم / دائن إيراد) عبر قاعدة
 *    invoice_issue المعلنة + بوابة الأطراف المسمّاة (الحساب → الدليل → التسوية).
 *  • reallocateVoucherInvoiceLinks: تخصيص سند القبض على فواتير العميل المفتوحة
 *    FIFO (عقد السند أولًا ثم الأقدمية بالرقم) — المصدر الوحيد لحالة السداد،
 *    وpaidAmount يُجمَّع من الروابط داخل نفس معاملة تغيّرها (لا انحراف ممكن).
 *  • voidInvoiceTx: الإلغاء بقيد عكسي مرتبط — لا حذف للفاتورة الصادرة قيدًا.
 * صفوف legacy=true: أرشيفية بلا قيد ومستبعدة من التخصيص (أموالها حُصّلت
 * تحت نموذج النصوص قبل النواة المزدوجة).
 */

type DbClient = Prisma.TransactionClient | PrismaClient;

export const INVOICE_STATUS_LABELS: Record<string, string> = {
  unpaid: "غير مسددة",
  partial: "مسددة جزئيًا",
  paid: "مسددة",
  void: "ملغاة",
};

/** حالة الفاتورة المشتقة من المسدد مقابل الصافي — الملغاة تظل ملغاة */
export function deriveInvoiceStatus(total: number, paid: number, current?: string): string {
  if (current === "void") return "void";
  if (paid >= r3(total) - EPS) return "paid";
  if (paid > EPS) return "partial";
  return "unpaid";
}

// ==================== بناء وتحقق البنود ====================

export interface InvoiceItemInputRow {
  description: string;
  quantity: number;
  unitPrice: number;
  discountPct: number;
  lineTotal: number;
  /** المبيعات (docs/sales-design.md د4): سطر مخزني بـitemId ⇒ صرف آلي — الفارغ سطر حر */
  itemId?: number | null;
  /** ز1 (docs/boq-state-timeline-design.md §2): سطر مستخلص مرتبط ببند BOQ — الفارغ سطر حر (توافق خلفي كامل) */
  boqItemId?: number | null;
  /** ز1 — لقطة الاعتماد: تراكمي البند لحظة الإصدار — تُحسب خادميًا حصرًا (لا تُقبل من العميل) */
  cumulativeQty?: number;
}

export interface BuiltInvoiceItems {
  items: InvoiceItemInputRow[];
  subtotal: number;
  discountTotal: number;
  total: number;
}

interface RawItemInput {
  description?: unknown;
  quantity?: unknown;
  unitPrice?: unknown;
  discountPct?: unknown;
  itemId?: unknown;
  boqItemId?: unknown;
}

/** بناء وتحقق بنود الفاتورة — يعيد الأسطر الجاهزة + الإجماليات المحصلة (r3 لكل سطر) */
export function buildInvoiceItems(raw: unknown): { ok: true } & BuiltInvoiceItems | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: "الفاتورة يجب أن تحوي بندًا واحدًا على الأقل" };
  const items: (InvoiceItemInputRow & { gross: number })[] = [];
  for (const it of raw as RawItemInput[]) {
    const description = String(it?.description ?? "").trim();
    if (!description) return { ok: false, error: "كل بند يحتاج وصفًا" };
    const quantity = r3(numOr(it?.quantity, 0));
    if (!(quantity > 0)) return { ok: false, error: "كمية كل بند يجب أن تكون أكبر من صفر" };
    const unitPrice = r3(numOr(it?.unitPrice, 0));
    if (!(unitPrice >= 0)) return { ok: false, error: "سعر الوحدة لا يكون سالبًا" };
    const discountPct = r3(numOr(it?.discountPct, 0));
    if (discountPct < 0 || discountPct > 100) return { ok: false, error: "نسبة الخصم بين 0 و 100" };
    const gross = r3(quantity * unitPrice);
    const lineTotal = r3(gross * (1 - discountPct / 100));
    // المبيعات: نية السطر المخزني محفوظة — حقل itemId موجود يقبل قيمة صحيحة موجبة حصرًا (صفر/سالب = رفض لاحق بالتحقق)
    const rawItemId = Number(it?.itemId ?? 0);
    const hasItemField = it?.itemId !== undefined && it?.itemId !== null && it?.itemId !== "";
    const itemId = hasItemField ? (Number.isFinite(rawItemId) && rawItemId > 0 ? Math.trunc(rawItemId) : 0) : null;
    // ز1 — ربط البند: قيمة صحيحة موجبة = بند BOQ؛ صفر/سالب/غير صالح = سطر حر (حارس المتاح يرفض لاحقًا أي بند لا ينتمي للعقد)
    const rawBoqId = Number(it?.boqItemId ?? 0);
    const hasBoqField = it?.boqItemId !== undefined && it?.boqItemId !== null && it?.boqItemId !== "";
    const boqItemId = hasBoqField && Number.isFinite(rawBoqId) && rawBoqId > 0 ? Math.trunc(rawBoqId) : null;
    items.push({ description, quantity, unitPrice, discountPct, lineTotal, gross, itemId, boqItemId });
  }
  const subtotal = r3(items.reduce((s, i) => s + i.gross, 0));
  const total = r3(items.reduce((s, i) => s + i.lineTotal, 0));
  if (!(total > 0)) return { ok: false, error: "صافي الفاتورة يجب أن يكون أكبر من صفر" };
  return {
    ok: true,
    items: items.map(({ description, quantity, unitPrice, discountPct, lineTotal, itemId, boqItemId }) => ({ description, quantity, unitPrice, discountPct, lineTotal, itemId, boqItemId })),
    subtotal,
    discountTotal: r3(subtotal - total),
    total,
  };
}

// ==================== ز1 — ربط أسطر المستخلص ببنود BOQ (boq-state-timeline-design §2) ====================

/**
 * خريطة المفوتر المعتمد السابق لكل بند BOQ في العقد — المصدر الوحيد لحساب المتاح واللقطات:
 * Σ كميات أسطر فواتير العقد **المعتمدة** المرتبطة بالبند (ز2 — docs/boq-state-timeline-design.md §3:
 * «المسودة لا تستهلك المتاح» — المسرّابان تُحسم منافستهما لحظة الاعتماد؛ الأسطر الحرة لا تدخل،
 * والملغاة مستبعدة، وصفوف ما قبل ز2 كلها معتمدة افتراضيًا فلا تتغير النتيجة عن السابق).
 */
export async function invoicedQtyByBoqItem(
  client: DbClient,
  contractId: number,
  excludeInvoiceId?: number
): Promise<Map<number, number>> {
  const rows = await client.invoiceItem.findMany({
    where: {
      boqItemId: { not: null },
      invoice: {
        contractId,
        status: { not: "void" },
        state: INV_STATE_APPROVED, // ز2 — المعتمد حصرًا: المسودة/المقدم لا يستنزفان المتاح
        ...(excludeInvoiceId ? { id: { not: excludeInvoiceId } } : {}),
      },
    },
    select: { boqItemId: true, quantity: true },
  });
  const map = new Map<number, number>();
  for (const r of rows) {
    if (r.boqItemId == null) continue;
    map.set(r.boqItemId, r3((map.get(r.boqItemId) || 0) + Number(r.quantity)));
  }
  return map;
}

/**
 * حارس المتاح لحظة الحقيقة (§2 — مرآة SubIPC §3.4):
 * يُتحقق من انتماء بنود BOQ المختارة للعقد وعدم حذفها، ثم يُرفض تجاوز المتاح،
 * وتُرجع خريطة المفوتر السابق لحساب لقطات cumulativeQty داخل المعاملة نفسها.
 */
export async function guardInvoiceBoqAvailability(
  client: DbClient,
  contractId: number,
  items: InvoiceItemInputRow[],
  excludeInvoiceId?: number
): Promise<{ ok: true; invoicedBeforeByBoqItem: Map<number, number> } | { ok: false; error: string }> {
  const boqIds = Array.from(new Set(items.map((it) => it.boqItemId ?? 0).filter((v) => v > 0)));
  if (boqIds.length === 0) return { ok: true, invoicedBeforeByBoqItem: new Map() };
  const [boqItems, invoicedBefore] = await Promise.all([
    client.boqItem.findMany({
      where: { id: { in: boqIds } },
      select: { id: true, contractId: true, deleted: true, qty: true },
    }),
    invoicedQtyByBoqItem(client, contractId, excludeInvoiceId),
  ]);
  const byId = new Map(boqItems.map((b) => [b.id, b]));
  const availability = new Map<number, number>();
  for (const boqId of boqIds) {
    const b = byId.get(boqId);
    if (!b || b.contractId !== contractId || b.deleted) {
      return { ok: false, error: "أحد بنود BOQ المختارة غير موجود في بنود هذا العقد" };
    }
    availability.set(boqId, boqItemAvailable(Number(b.qty), invoicedBefore.get(boqId) || 0));
  }
  const check = validateInvoiceBoqLines(
    items.map((it) => ({ boqItemId: it.boqItemId ?? null, qty: it.quantity })),
    availability
  );
  if (!check.ok) return { ok: false, error: check.error };
  return { ok: true, invoicedBeforeByBoqItem: invoicedBefore };
}

/**
 * لقطات التراكمي داخل المعاملة — تُحسب من خريطة المفوتر السابق المحمّلة لحظة الحقيقة
 * (مرآة لقطة استرداد الدفعة المقدمة المحسوبة خادميًا داخل المعاملة).
 */
export function buildBoqCumulativeSnapshots(
  items: InvoiceItemInputRow[],
  invoicedBeforeByBoqItem: Map<number, number>
): number[] {
  return computeCumulativeSnapshots(
    items.map((it) => ({ boqItemId: it.boqItemId ?? null, qty: it.quantity })),
    invoicedBeforeByBoqItem
  );
}

// ==================== قيد الإصدار ====================

/**
 * حسم طرفَي قيد الإصدار من قاعدة invoice_issue المعلنة:
 * كود القاعدة (ورقي نشط) → الاسم المدمج («العملاء»/«إيرادات العقود» يحسمه
 * الحاسم النصي عبر الدليل/الخريطة الثابتة) → التسوية (داخل postNamedEntry).
 */
export async function resolveInvoiceIssueSides(
  tx: DbClient
): Promise<{ debit: { accountId: number | null; name: string }; credit: { accountId: number | null; name: string } }> {
  const [chart, rules] = await Promise.all([
    loadChartCandidates(tx) as Promise<RuleChartAccount[]>,
    loadPostingRules(tx),
  ]);
  const rule = rules.find((r) => r.ruleKey === "invoice_issue" && r.enabled);
  const debitRes = resolvePostingSide(
    { ruleCode: rule?.debitCode || "", builtinName: "العملاء" },
    chart
  );
  const creditRes = resolvePostingSide(
    { ruleCode: rule?.creditCode || "", builtinName: "إيرادات العقود" },
    chart
  );
  return {
    debit: { accountId: debitRes?.accountId ?? null, name: debitRes?.name || "العملاء" },
    credit: { accountId: creditRes?.accountId ?? null, name: creditRes?.name || "إيرادات العقود" },
  };
}

/** حساب محتجزات العملاء (1122) — مبذر في الدليل الموحد (accounting-core L106) */
export const RETENTION_ACCOUNT_CODE = "1122";

/** حسم حساب المحتجزات: الدليل بالكود ← بوابة الأسماء (الدليل/الخريطة ← التسوية) */
export async function resolveRetentionSide(
  tx: DbClient,
  accCodes: ResolvedAccountCodes
): Promise<{ accountId: number | null; name: string }> {
  const acc = await tx.account.findFirst({
    where: { code: RETENTION_ACCOUNT_CODE, isActive: true },
    select: { id: true, name: true },
  });
  const name = acc?.name || "محتجزات العملاء";
  const resolver = await buildAccountResolver(tx);
  const accountId = await resolveNamedSide(tx, { name, accountId: acc?.id ?? null }, resolver, accCodes);
  return { accountId, name };
}

/**
 * نشر قيد إصدار الفاتورة وتحديث entryId — يُستدعى داخل معاملة إنشاء/تعديل
 * الفاتورة (فشل النشر = تراجع الإصدار كله: لا فاتورة بلا قيد).
 * المرحلة (أ) — مع محتجزات: 3 أسطر (مدين ذمم total−R · مدين 1122 R · دائن إيراد total)،
 * وبلا محتجزات السطران القائمان حرفيًا (تغيير جذري صفر على المسار الحالي).
 */
export async function postInvoiceIssueEntry(
  tx: Tx,
  invoice: {
    id: number;
    invoiceNumber: string;
    invoiceDate: string;
    total: number;
    customerId: number;
    contractId: number | null;
    retentionAmount?: number;
    /** (جولة 4 — قرار المالك): لقطة الاسترداد تصبح سطر مدين 2140 داخل القيد */
    advanceRecovered?: number;
  },
  customerName: string,
  actor = "النظام (آلي)",
  accCodes: ResolvedAccountCodes
): Promise<{ id: number; entryNo: number }> {
  const sides = await resolveInvoiceIssueSides(tx);
  // البند الثالث NOVA — مدين الإصدار يذهب إلى الفرعي الآلي لعقد الفاتورة
  // (1121xxxx) عند توفر العقد — وإلا السلوك القائم حرفيًا (القاعدة/النصي).
  // ضمان رخو: أي فشل في الضمان يعيد المسار القائم بلا إسقاط للترحيل.
  let debitSide = sides.debit;
  if (invoice.contractId) {
    try {
      const sub = await resolveContractSubsidiary(tx, invoice.contractId, "ar", accCodes);
      if (sub) debitSide = { accountId: sub.id, name: sub.name };
    } catch {
      // الفرعي غير متاح — مدين الحساب الأب كما كان
    }
  }
  const amount = r3(invoice.total);
  const dims = { customerId: invoice.customerId, contractId: invoice.contractId ?? null };

  // (إصلاح عطل M2) بوابة الحسابات الحقيقية لقيد الفاتورة — لا سقوط صامت على 2999:
  // الحسم المسبق لطرفي القيد، وفشل أي طرف (حساب ناقص من الدليل) يرفع رسالة عربية
  // تسمي الحساب المطلوب بكوده — بدل قيد على حساب التسوية أو 500 عام.
  const resolver = await buildAccountResolver(tx);
  const debitId = await resolveNamedSide(tx, { name: debitSide.name, accountId: debitSide.accountId }, resolver, accCodes);
  if (debitId === resolver.suspenseId) {
    throw new Error(
      "حساب ذمم العملاء (1121) غير موجود في دليل الحسابات — بذِر الدليل القياسي من شاشة دليل الحسابات أولًا."
    );
  }
  const creditId = await resolveNamedSide(tx, { name: sides.credit.name, accountId: sides.credit.accountId }, resolver, accCodes);
  if (creditId === resolver.suspenseId) {
    throw new Error(
      "حساب إيرادات العقود (4100) غير موجود في دليل الحسابات — بذِر الدليل القياسي من شاشة دليل الحسابات أولًا."
    );
  }

  // المرحلة (أ) — المحتجزات على مستخلص العقد فقط (§6 حدود التصميم)
  const retention = r3(Math.max(0, Number(invoice.retentionAmount ?? 0)));
  // (جولة 4 — قرار المالك): استرداد الدفعة المقدمة حركة حساب — سطر مدين 2140 داخل القيد
  const adv = r3(Math.max(0, Number(invoice.advanceRecovered ?? 0)));
  let advanceSide: { accountId: number | null; name: string } | null = null;
  if (adv > EPS && invoice.contractId) {
    // S2-2 — حساب الدفعات المقدمة من المفتاح accounts.customerAdvances بسقوط 2140 حرفيًا
    // (إعادة الصياغة): الكود واصل محسومًا في accCodes قبل المعاملة — قراءة دليل عادية هنا.
    const acc2140 = await tx.account.findFirst({
      where: { code: accCodes.customerAdvances, isActive: true },
      select: { id: true, code: true, name: true, type: true, isActive: true, isLeaf: true, allowPosting: true },
    });
    const advanceId = await resolveNamedSide(
      tx,
      { name: acc2140?.name || "دفعات مقدمة من العملاء", accountId: acc2140?.id ?? null },
      resolver,
      accCodes,
      `فاتورة ${invoice.invoiceNumber}`
    );
    if (advanceId !== resolver.suspenseId) {
      advanceSide = { accountId: advanceId, name: acc2140?.name || "دفعات مقدمة من العملاء" };
    }
  }
  if (retention > EPS && invoice.contractId && amount - retention > EPS) {
    const retentionSide = await resolveRetentionSide(tx, accCodes);
    const retentionId = await resolveNamedSide(tx, { name: retentionSide.name, accountId: retentionSide.accountId }, resolver, accCodes);
    if (retentionId === resolver.suspenseId) {
      throw new Error(
        "حساب محتجزات العملاء (1122) غير موجود في دليل الحسابات — بذِر الدليل القياسي من شاشة دليل الحسابات أولًا."
      );
    }
    const lines = buildInvoiceIssueLines({
      receivableAccountId: debitId,
      retentionAccountId: retentionId,
      revenueAccountId: creditId,
      total: amount,
      retentionAmount: retention,
      dims,
      receivableName: debitSide.name,
      retentionName: retentionSide.name,
      revenueName: sides.credit.name,
      advanceRecovered: adv,
      advanceAccountId: advanceSide?.accountId ?? null,
      advanceAccountName: advanceSide?.name || "",
    });
    const result = await postJournalEntry(
      tx,
      {
        entryDate: invoice.invoiceDate,
        description: `فاتورة ${invoice.invoiceNumber} — ${customerName}`,
        sourceType: "invoice",
        sourceId: invoice.id,
        lines: lines.map((l) => ({
          accountId: l.accountId,
          debit: l.debit,
          credit: l.credit,
          description: l.description,
          customerId: l.customerId ?? null,
          contractId: l.contractId ?? null,
        })),
      },
      actor
    );
    await tx.invoice.update({ where: { id: invoice.id }, data: { entryId: result.id } });
    return { id: result.id, entryNo: result.entryNo };
  }

  const arDebit = r3(amount - (advanceSide ? adv : 0));
  const simpleLines = [
    ...(arDebit > EPS ? [{ accountId: debitId, debit: arDebit, credit: 0, description: debitSide.name, ...dims }] : []),
    ...(advanceSide && advanceSide.accountId != null
      ? [{ accountId: advanceSide.accountId, debit: adv, credit: 0, description: advanceSide.name, ...dims }]
      : []),
    { accountId: creditId, debit: 0, credit: amount, description: sides.credit.name, ...dims },
  ];
  const result = await postJournalEntry(
    tx,
    {
      entryDate: invoice.invoiceDate,
      description: `فاتورة ${invoice.invoiceNumber} — ${customerName}`,
      sourceType: "invoice",
      sourceId: invoice.id,
      lines: simpleLines,
    },
    actor
  );
  await tx.invoice.update({ where: { id: invoice.id }, data: { entryId: result.id } });
  return { id: result.id, entryNo: result.entryNo };
}

/**
 * لقطة استرداد الدفعة المقدمة لمستخلص جديد (§2.1) — محسوبة خادميًا داخل المعاملة:
 *   min(round3(total × pct/100), advanceAmount − Σ المسترد للفواتير غير الملغاة الأخرى)
 * قرار معلن (§2.2): الاسترداد جدولة تحصيل لا حركة حساب — لا يدخل القيد.
 */
export async function computeAdvanceRecoveryForContract(
  client: DbClient,
  contractId: number,
  total: number
): Promise<number> {
  const contract = await client.contract.findUnique({
    where: { id: contractId },
    select: { advanceAmount: true, advanceRecoveryPct: true },
  });
  if (!contract) return 0;
  const agg = await client.invoice.aggregate({
    where: { contractId, status: { not: "void" } },
    _sum: { advanceRecovered: true },
  });
  return computeAdvanceRecovery(
    total,
    Number(contract.advanceRecoveryPct),
    Number(contract.advanceAmount),
    Number(agg._sum.advanceRecovered || 0)
  );
}

/**
 * (جولة 5 — P0-1) استرداد الدفعة المقدمة والمقبوضات غير المُصفّاة لمستخلص جديد —
 * محسوب خادميًا داخل المعاملة، ويشمل ويغطي آلية advanceAmount الحالية (لا تكسرها):
 *  scheduled = آلية advanceAmount القائمة: min(round3(total × pct/100), advanceAmount − Σ المسترد).
 *  uncleared = رصيد المقبوضات غير المُصفّاة للعقد على 2140: الدائن − المدين من أسطر
 *    2140 المنشورة بأبعاد العقد (القبض على العقد يدائن 2140 كاملًا منذ جولة 4، والعكسيات
 *    تصفّر أثر الفواتير الملغاة آليًا لأن مجموعها صافي). القيد العكسي للفاتورة يعكس
 *    سطرها المدين على 2140 (بناء الأسطر المعكوسة يحفظ الأبعاد) فالرصيد ذاتي التنقيح.
 *  الناتج = min(مجال الذمم total − محتجز, max(scheduled, uncleared)) — لا يقل عن آلية
 *  الجدولة القائمة ولا يتجاوز مجال الخصم على الذمم، فتُقيد الذمم بالصافي فقط وينقص
 *  التزام 2140 بمقدار ما صُرف من المقبوضات الفعلية (علاج التضخيم المزدوج).
 * الفواتير القائمة لا تُعدّل (قرار المالك) — الحساب لحظة إصدار/اعتماد فاتورة جديدة حصرًا.
 */
export async function computeInvoiceAdvanceRecoveryForContract(
  client: DbClient,
  contractId: number,
  total: number,
  retentionAmount = 0,
  accCodes: ResolvedAccountCodes
): Promise<number> {
  const scheduled = await computeAdvanceRecoveryForContract(client, contractId, total);
  const netSpace = r3(total - Math.max(0, Number(retentionAmount || 0)));
  if (netSpace <= EPS) return 0;
  // S2-2 — حساب الدفعات المقدمة من المفتاح accounts.customerAdvances بسقوط 2140 حرفيًا
  // (إعادة الصياغة): الكود واصل محسومًا في accCodes قبل المعاملة — قراءة دليل عادية هنا.
  const acc2140 = await client.account.findFirst({
    where: { code: accCodes.customerAdvances, isActive: true },
    select: { id: true },
  });
  if (!acc2140) return r3(Math.min(scheduled, netSpace));
  const agg = await client.journalLine.aggregate({
    where: { accountId: acc2140.id, contractId, entry: { status: "posted" } },
    _sum: { debit: true, credit: true },
  });
  const uncleared = r3(
    Math.max(0, Number(agg._sum.credit || 0) - Number(agg._sum.debit || 0))
  );
  return r3(Math.min(netSpace, Math.max(scheduled, uncleared)));
}

/** عكس قيد الإصدار الحالي ونشر قيد جديد بقيم الفاتورة بعد التعديل (تعديل شفاف — المحتجز لقطة لا تُمس) */
export async function repostInvoiceEntry(
  tx: Tx,
  invoice: {
    id: number;
    invoiceNumber: string;
    invoiceDate: string;
    total: number;
    customerId: number;
    contractId: number | null;
    entryId: number | null;
    retentionAmount?: number;
  },
  customerName: string,
  reason: string,
  actor = "النظام (آلي)",
  accCodes: ResolvedAccountCodes
): Promise<void> {
  if (invoice.entryId) {
    await reverseJournalEntry(tx, invoice.entryId, reason, actor);
  }
  await postInvoiceIssueEntry(tx, invoice, customerName, actor, accCodes);
}

// ==================== تخصيص السداد (المصدر الوحيد لحالة الفاتورة) ====================

/**
 * إعادة تخصيص سند على فواتير العميل المفتوحة — تُستدعى داخل معاملة إنشاء/تعديل
 * وإلغاء السند: تمسح روابط السند ثم تخصص FIFO (فواتير عقد السند أولًا ثم البقية
 * بالأقدمية) على غير المرحَّلة وغير الملغاة التي لم تسدد بعد، ثم تعيد حساب
 * paidAmount/status لكل فاتورة متأثرة. تُرجع التخصيصات لبناء قيد السند.
 */
export async function reallocateVoucherInvoiceLinks(
  tx: Tx,
  v: {
    id: number;
    voucherNumber: string;
    vtype: string;
    cancelled: boolean;
    amount: number;
    customerId: number | null;
    contractId: number | null;
  }
): Promise<VoucherJournalInvoiceAllocation[]> {
  // الفواتير المتأثرة قبل المسح (تُعاد أرصدتها ولو لم يخصص شيء جديد)
  const oldLinks = await tx.invoicePaymentLink.findMany({
    where: { voucherId: v.id },
    select: { invoiceId: true, amount: true },
  });
  await tx.invoicePaymentLink.deleteMany({ where: { voucherId: v.id } });
  // (إصلاح جولة التسوية 2) paidAmount المحفوظ ما زال يحمل روابط هذا السند المحذوفة
  // للتو — نصيب السند يُطرح من الكاش قبل احتساب المستحق، وإلا خُصص أقل من المبلغ
  // (سيناريو المراجعة: فاتورة 50 مخصصة 40 ثم تعديل السند 45 ⇒ خُصص 10 بدل 45).
  const freedByInvoice = new Map<number, number>();
  for (const ol of oldLinks) {
    freedByInvoice.set(ol.invoiceId, r3((freedByInvoice.get(ol.invoiceId) || 0) + Number(ol.amount)));
  }

  const allocs: VoucherJournalInvoiceAllocation[] = [];
  let left = r3(v.amount);

  if (v.vtype === "receipt" && !v.cancelled && left > EPS) {
    // عميل السند: الطرف الصريح → عميل العقد
    let customerId = v.customerId;
    if (customerId == null && v.contractId != null) {
      const contract = await tx.contract.findUnique({
        where: { id: v.contractId },
        select: { customerId: true },
      });
      customerId = contract?.customerId ?? null;
    }

    if (customerId != null) {
      const open = await tx.invoice.findMany({
        where: {
          customerId,
          legacy: false,
          status: { not: "void" },
          state: INV_STATE_APPROVED, // ز2 — التخصيص على المعتمد حصرًا (§3: لا روابط سداد إلا على state=معتمد)
        },
        select: {
          id: true,
          invoiceNumber: true,
          invoiceNo: true,
          total: true,
          paidAmount: true,
          contractId: true,
        },
        orderBy: { invoiceNo: "asc" },
      });
      // المفتوح فعليًا — paidAmount كاش يصحّه هذا المحرك بمقدار روابط السند المحذوفة أعلاه
      const openSpaceOf = (i: { id: number; total: unknown; paidAmount: unknown }) =>
        r3(Number(i.total) - Number(i.paidAmount) + (freedByInvoice.get(i.id) || 0));
      const candidates = open.filter((i) => openSpaceOf(i) > EPS);
      // عقد السند أولًا ثم البقية بالأقدمية (ترتيب invoiceNo محفوظ بالفلترة)
      const sameContract = v.contractId != null ? candidates.filter((i) => i.contractId === v.contractId) : [];
      const others = v.contractId != null ? candidates.filter((i) => i.contractId !== v.contractId) : candidates;

      for (const inv of [...sameContract, ...others]) {
        if (left <= EPS) break;
        const openAmt = openSpaceOf(inv);
        const t = r3(Math.min(left, openAmt));
        if (t > EPS) {
          await tx.invoicePaymentLink.create({
            data: { voucherId: v.id, invoiceId: inv.id, amount: t },
          });
          allocs.push({ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amount: t });
          left = r3(left - t);
        }
      }
    }
  }

  await recalcInvoices(
    tx,
    Array.from(new Set([...oldLinks.map((o) => o.invoiceId), ...allocs.map((a) => a.invoiceId)]))
  );
  void v.voucherNumber;
  return allocs;
}

/**
 * إعادة حساب paidAmount/status من الروابط حصرًا (سندات غير ملغاة) — الكاش الوحيد
 * الذي يحفظه هذا المحرك داخل معاملة تغيّر الروابط، فلا انحراف عن المصدر.
 */
export async function recalcInvoices(tx: Tx, invoiceIds: number[]): Promise<void> {
  for (const id of Array.from(new Set(invoiceIds))) {
    const inv = await tx.invoice.findUnique({
      where: { id },
      select: { total: true, status: true },
    });
    if (!inv) continue;
    const agg = await tx.invoicePaymentLink.aggregate({
      where: { invoiceId: id, voucher: { cancelled: false } },
      _sum: { amount: true },
    });
    const paid = r3(Number(agg._sum.amount || 0));
    await tx.invoice.update({
      where: { id },
      data: {
        paidAmount: paid,
        status: deriveInvoiceStatus(Number(inv.total), paid, inv.status),
      },
    });
  }
}

// ==================== إلغاء الفاتورة (بقيد عكسي مرتبط) ====================

/**
 * (جولة 6 — P0-1) خطة عكسات إلغاء الفاتورة — دالة نقية للاختبار والتوثيق:
 * الإلغاء يعكس قيد الإصدار دائمًا (للصادرة قيدًا)، وعندما سبق الإفراج عن
 * محتجزاتها يعكس قيد الإفراج (invoice_retention_release) أيضًا — وإلا
 * بقي دائن 1122 مزدوجًا (عكس الإصدار يطرح مدين 1122 والإفراج دائنه سلفًا)
 * وذمة مدينة معلقة بلا مستند. الدليل الحي (TEST #27 CON-0003): 1122 = −352
 * وذمة العقد +400 عالقة بعد إلغاء فاتورة مفرج عن محتجزها.
 * الإفراج لا يُعكس إلا مرة واحدة: وجود عكس منشور لقيد الإفراج يمنع التكرار.
 */
export function invoiceVoidReversalPlan(inv: {
  status: string;
  paidAmount: number;
  entryId: number | null;
  retentionReleased: boolean;
  retentionReleaseEntryId: number | null;
  releaseEntryAlreadyReversed: boolean;
}): { ok: true; reverseIssue: boolean; reverseRelease: boolean } | { ok: false; error: string } {
  if (inv.status === "void") return { ok: false, error: "الفاتورة ملغاة من قبل" };
  if (r3(inv.paidAmount) > EPS) {
    return { ok: false, error: "لا يمكن إلغاء فاتورة مسددة جزئيًا أو كليًا — راجع سندات السداد أولًا" };
  }
  return {
    ok: true,
    reverseIssue: inv.entryId != null,
    // الإفراج يُعكس فقط إن لم يُعكس من قبل (حماية ازدواج — العكس المنشور لا يتكرر)
    reverseRelease: Boolean(inv.retentionReleased && inv.retentionReleaseEntryId && !inv.releaseEntryAlreadyReversed),
  };
}

/** هل لقيد الإفراج عكس منشور سلفًا؟ (حارس الازدواج داخل المعاملة) */
async function releaseEntryHasPostedReversal(tx: Tx, releaseEntryId: number): Promise<boolean> {
  const r = await tx.journalEntry.findFirst({
    where: { reversalOfId: releaseEntryId, status: "posted" },
    select: { id: true },
  });
  return r != null;
}

/**
 * إلغاء فاتورة داخل معاملة: يمنع إلغاء المسددة، ويعكس قيد الإصدار للصادرة
 * قيدًا، وعندما سبق الإفراج عن محتجزاتها يعكس قيد الإفراج أيضًا (جولة 6 — P0-1)
 * فتعود أرصدة 1122 والذمم إلى ما قبل الإصدار بالضبط (إصدار + إفراج + إلغاء = صفر أثر).
 * المرحَّلة تُلغى بلا قيد (أرشيفية). حدث العقد والتدقيق على المستدعي.
 */
export async function voidInvoiceTx(
  tx: Tx,
  invoiceId: number,
  reason: string,
  actor: string
): Promise<{ invoiceNumber: string; reversedEntryId: number | null; reversedReleaseEntryId: number | null }> {
  const inv = await tx.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true, invoiceNumber: true, status: true, total: true, paidAmount: true, entryId: true,
      retentionReleased: true, retentionReleaseEntryId: true,
    },
  });
  if (!inv) throw new Error("الفاتورة غير موجودة");
  const alreadyReversed = inv.retentionReleaseEntryId
    ? await releaseEntryHasPostedReversal(tx, inv.retentionReleaseEntryId)
    : false;
  const plan = invoiceVoidReversalPlan({
    status: inv.status,
    paidAmount: Number(inv.paidAmount),
    entryId: inv.entryId,
    retentionReleased: inv.retentionReleased,
    retentionReleaseEntryId: inv.retentionReleaseEntryId,
    releaseEntryAlreadyReversed: alreadyReversed,
  });
  if (!plan.ok) throw new Error(plan.error);

  // عكس قيد الإفراج أولًا (أقدم أثرًا) — ثم قيد الإصدار
  let reversedReleaseEntryId: number | null = null;
  if (plan.reverseRelease && inv.retentionReleaseEntryId) {
    const releaseReversal = await reverseJournalEntry(
      tx,
      inv.retentionReleaseEntryId,
      `إلغاء فاتورة ${inv.invoiceNumber} — عكس إفراج المحتجزات — ${reason}`,
      actor
    );
    reversedReleaseEntryId = releaseReversal.id;
  }
  let reversedEntryId: number | null = null;
  if (plan.reverseIssue && inv.entryId) {
    const reversal = await reverseJournalEntry(
      tx,
      inv.entryId,
      `إلغاء فاتورة ${inv.invoiceNumber} — ${reason}`,
      actor
    );
    reversedEntryId = reversal.id;
  }
  await tx.invoice.update({
    where: { id: inv.id },
    data: { status: "void", voidReason: (reason || "").trim() },
  });
  return { invoiceNumber: inv.invoiceNumber, reversedEntryId, reversedReleaseEntryId };
}

// ==================== مساعدات القراءة ====================

/** مجموع المفوتر المعتمد على عقد — سقف الفوترة (القيمة الحالية − المفوتر)
 *  ز2: المعتمد حصرًا — المسودة/المقدم لا تستهلكان القيمة (تحسم منافستهما لحظة الاعتماد) */
export async function invoicedTotalForContract(client: DbClient, contractId: number): Promise<number> {
  const agg = await client.invoice.aggregate({
    where: { contractId, status: { not: "void" }, state: INV_STATE_APPROVED },
    _sum: { total: true },
  });
  return r3(Number(agg._sum.total || 0));
}

// ==================== ز2 — آلة الاعتماد (boq-state-timeline-design §3) ====================

/**
 * اعتماد مستخلص العميل داخل معاملة — «لحظة الحقيقة» (§3):
 *  1. الحواجز: موجودة · مقدم (canInvoiceApprove) · غير ملغاة · غير مرحّلة
 *  2. إعادة حارس المتاح الكمي لحظة الحقيقة (خريطة المعتمد حصرًا — مسودات منافسة تُحسم هنا:
 *     أول اعتماد يستهلك المتاح والثاني يُرفض برسالة صريحة)
 *  3. إعادة سقف الفوترة المالي: المعتمد السابق + هذه ≤ القيمة الحالية
 *  4. تجميد لقطات cumulativeQty لكل سطر من خريطة المعتمد السابق
 *  5. لقطة استرداد الدفعة المقدمة محسوبة داخل المعاملة نفسها
 *  6. نشر قيد الإصدار (بوابة الفترة المفتوحة على invoiceDate داخل النشر — فشله يتراجع كليًا)
 *  7. التأشيرة: state=معتمد + approveBy/approveAt
 * المستدعي (المسار) يضيف حدث العقد والتدقيق بعد نجاح المعاملة.
 */
export async function approveInvoiceTx(
  tx: Tx,
  invoiceId: number,
  actor: string,
  accCodes: ResolvedAccountCodes
): Promise<{ invoiceNumber: string; entryNo: number; advanceRecovered: number }> {
  const inv = await tx.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      items: { orderBy: { sortOrder: "asc" } },
      customer: { select: { name: true } },
    },
  });
  if (!inv) throw new Error("الفاتورة غير موجودة");
  if (inv.status === "void") throw new Error("الفاتورة ملغاة — لا اعتماد بعد الإلغاء");
  if (inv.legacy) throw new Error("الفاتورة الترحيلية أرشيفية معتمدة أصلًا");
  if (!canInvoiceApprove(inv.state)) {
    throw new Error(`الفاتورة بحالة ولاية «${inv.state}» — الاعتماد من «مقدم» حصرًا`);
  }

  const items = inv.items.map((it) => ({
    boqItemId: it.boqItemId,
    quantity: r3(Number(it.quantity)),
  }));

  // ز2 — إعادة حارس المتاح لحظة الحقيقة: خريطة المعتمد حصرًا (هذه الفاتورة مقدم فلا تدخل فيها)
  const boqLines = items.map((it) => ({ boqItemId: it.boqItemId, qty: it.quantity }));
  const boqIds = Array.from(new Set(boqLines.map((l) => l.boqItemId ?? 0).filter((v) => v > 0)));
  if (boqIds.length > 0) {
    if (!inv.contractId) throw new Error("أسطر بنود BOQ تتطلب عقدًا");
    const boqItems = await tx.boqItem.findMany({
      where: { id: { in: boqIds } },
      select: { id: true, contractId: true, deleted: true, qty: true },
    });
    const invoicedBefore = await invoicedQtyByBoqItem(tx, inv.contractId);
    const byId = new Map(boqItems.map((b) => [b.id, b]));
    const availability = new Map<number, number>();
    for (const boqId of boqIds) {
      const b = byId.get(boqId);
      if (!b || b.contractId !== inv.contractId || b.deleted) {
        throw new Error("أحد بنود BOQ المختارة غير موجود في بنود هذا العقد");
      }
      availability.set(boqId, boqItemAvailable(Number(b.qty), invoicedBefore.get(boqId) || 0));
    }
    const check = validateInvoiceBoqLines(boqLines, availability);
    if (!check.ok) throw new Error(check.error);
  }

  // ملاحظة السقف المالي: يُفحص في المسار قبل المعاملة عبر loadContractCore (نفس مستوى حماية
  // إنشاء الفاتورة القائم حرفيًا — القيمة الحالية حساب مركب من القبض والإشراف لا يُكرر داخلًا)

  // ز2 — تجميد لقطات التراكمي لكل سطر من خريطة المعتمد السابق (اللقطات كانت لحظة الإصدار في ز1)
  if (inv.contractId) {
    const invoicedBefore = await invoicedQtyByBoqItem(tx, inv.contractId);
    const snapshots = computeCumulativeSnapshots(boqLines, invoicedBefore);
    for (const [i, line] of inv.items.entries()) {
      const snap = snapshots[i] ?? 0;
      await tx.invoiceItem.update({ where: { id: line.id }, data: { cumulativeQty: snap } });
    }
  }

  // لقطة استرداد الدفعة المقدمة محسوبة داخل المعاملة نفسها (المسودة كانت صفرًا عند الإنشاء)
  // (جولة 5 — P0-1): تشمل الآن تصفية المقبوضات غير المُصفّاة على 2140 مع آلية advanceAmount
  const advanceRecovered = inv.contractId
    ? await computeInvoiceAdvanceRecoveryForContract(
        tx,
        inv.contractId,
        r3(Number(inv.total)),
        r3(Number(inv.retentionAmount)),
        accCodes
      )
    : 0;

  // نشر قيد الإصدار — بوابة الفترة المفتوحة على invoiceDate داخل النشر، وفشله يتراجع كليًا
  const entry = await postInvoiceIssueEntry(
    tx,
    {
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate,
      total: r3(Number(inv.total)),
      customerId: inv.customerId,
      contractId: inv.contractId,
      retentionAmount: r3(Number(inv.retentionAmount)),
      advanceRecovered,
    },
    inv.customer.name,
    actor,
    accCodes
  );

  await tx.invoice.update({
    where: { id: inv.id },
    data: {
      state: INV_STATE_APPROVED,
      advanceRecovered,
      approveBy: actor,
      approveAt: new Date().toISOString().slice(0, 10),
    },
  });
  return { invoiceNumber: inv.invoiceNumber, entryNo: entry.entryNo, advanceRecovered };
}
