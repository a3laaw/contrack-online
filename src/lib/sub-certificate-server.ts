// ============================================================
// sub-certificate-server.ts — خادم مستخلصات الباطن SubIPC
// (المرحلة أ — docs/retention-subipc-advance-design.md §3)
// المنطق النقي في phase-a-core.ts — هنا فقط الوصول للبيانات
// ============================================================

import "server-only";
import type { PrismaClient } from "@prisma/client";
import { EPS, r3 } from "@/lib/contrack-core";
import { buildSubCertApprovalLines, SUBCERT_CANCELLED } from "@/lib/phase-a-core";
import type { ResolvedAccountCodes } from "@/lib/default-accounts-server";
import {
  buildAccountResolver,
  postJournalEntry,
  resolveNamedSide,
  reverseJournalEntry,
} from "@/lib/journal-server";
import { todayStr } from "@/lib/api-utils";

type Tx = import("@prisma/client").Prisma.TransactionClient;
type DbClient = Tx | PrismaClient;

/** المتاح الكمي لكل بند عقد باطن = الكمية − Σ كميات المستخلصات غير الملغاة (§3.4) */
export async function loadSubCertAvailability(
  client: DbClient,
  subContractId: number
): Promise<Map<number, number>> {
  const items = await client.subContractItem.findMany({
    where: { subContractId },
    select: { id: true, qty: true },
  });
  const used = await client.subCertificateLine.groupBy({
    by: ["subItemId"],
    where: {
      subItemId: { not: null },
      certificate: { subContractId, status: { not: SUBCERT_CANCELLED } },
    },
    _sum: { qty: true },
  });
  const usedMap = new Map<number, number>();
  for (const u of used) {
    if (u.subItemId != null) usedMap.set(u.subItemId, Number(u._sum.qty || 0));
  }
  const available = new Map<number, number>();
  for (const it of items) {
    available.set(it.id, Math.max(0, Number(it.qty) - (usedMap.get(it.id) || 0)));
  }
  return available;
}

/** بنود العقد الباطن مع المتاح الكمي — لقائمة الإنشاء في الواجهة (الوصف لقطة من بند BOQ) */
export async function loadSubCertItemsWithAvailability(client: DbClient, subContractId: number) {
  const [items, availability] = await Promise.all([
    client.subContractItem.findMany({
      where: { subContractId },
      orderBy: { id: "asc" },
      select: {
        id: true,
        qty: true,
        unitPrice: true,
        amount: true,
        boqItemId: true,
        boqItem: { select: { description: true, unit: true } },
      },
    }),
    loadSubCertAvailability(client, subContractId),
  ]);
  return items.map((it) => ({
    id: it.id,
    description: it.boqItem?.description || `بند #${it.id}`,
    unit: it.boqItem?.unit || "",
    qty: Number(it.qty),
    unitPrice: Number(it.unitPrice),
    amount: Number(it.amount),
    boqItemId: it.boqItemId,
    availableQty: availability.get(it.id) ?? 0,
  }));
}

/** تسلسل certNo لكل عقد باطن (unique معه) — أعلى رقم قائم + 1 */
export async function nextCertNo(client: DbClient, subContractId: number): Promise<number> {
  const agg = await client.subCertificate.aggregate({
    where: { subContractId },
    _max: { certNo: true },
  });
  return (agg._max.certNo ?? 0) + 1;
}

// ==================== قيد اعتماد المستخلص (جولة 6 — P0-2) ====================

/** حسم حساب بالكود مع بوابة الحساب الحقيقي — فشل الحسم رسالة تسمي الحساب لا سقوط صامت */
async function resolveCertAccount(
  tx: Tx,
  code: string,
  fallbackName: string,
  context: string,
  accCodes: ResolvedAccountCodes
): Promise<{ id: number; name: string }> {
  const acc = await tx.account.findFirst({
    where: { code: { startsWith: code }, isActive: true },
    select: { id: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
  const resolver = await buildAccountResolver(tx);
  const accountId = await resolveNamedSide(
    tx,
    { name: acc?.name || fallbackName, accountId: acc?.id ?? null },
    resolver,
    accCodes,
    context
  );
  if (accountId === resolver.suspenseId) {
    throw new Error(
      `حساب قيد اعتماد المستخلص (${code} ${fallbackName}) غير موجود في دليل الحسابات — بذِر الدليل القياسي أولًا.`
    );
  }
  return { id: accountId, name: acc?.name || fallbackName };
}

/**
 * نشر قيد اعتماد مستخلص الباطن داخل معاملة الاعتماد — «لحظة الحقيقة» (جولة 6 — P0-2):
 *   مدين 5120 إجمالي المستخلص / دائن 2121 صافي المستحق + استرداد الدفعة / دائن 2122 المحتجز / دائن 4300 الخصومات.
 * القيد بأبعاد العقد وعقد الباطن معًا (subContractId + contractId) فتقرأه الربحية وكشوف الباطن.
 * تاريخ القيد = تاريخ الاعتماد الفعلي (نمط الجولة 5 P1-2 — لا قيد مستقبلي زائف ولا تراجع لفترة مقفلة).
 * مستخلص صفر الإجمالي: بلا قيد.
 * الإلغاء يعكسه عبر reverseSubCertApprovalEntry بنفس الربط (sourceType/sourceId).
 */
export async function postSubCertApprovalEntry(
  tx: Tx,
  cert: {
    id: number;
    certNumber: string;
    grossAmount: unknown;
    retentionAmount: unknown;
    advanceRecovery: unknown;
    otherDeductions: unknown;
    netAmount: unknown;
  },
  context: { subContractId: number; contractId: number | null; subcontractorName: string },
  actor: string,
  accCodes: ResolvedAccountCodes
): Promise<{ id: number; entryNo: number } | null> {
  const built = buildSubCertApprovalLines({
    grossAmount: Number(cert.grossAmount),
    retentionAmount: Number(cert.retentionAmount),
    advanceRecovery: Number(cert.advanceRecovery),
    otherDeductions: Number(cert.otherDeductions),
    netAmount: Number(cert.netAmount),
  });
  if (!built.ok) throw new Error(built.error);
  if (built.lines.length === 0) return null;

  const cost = await resolveCertAccount(tx, "5120", "عمالة ومقاولو باطن", `اعتماد مستخلص ${cert.certNumber}`, accCodes);
  const payable = await resolveCertAccount(tx, "2121", "مستحقات مقاولي الباطن", `اعتماد مستخلص ${cert.certNumber}`, accCodes);
  const retentionAcc = await resolveCertAccount(tx, "2122", "محتجزات مقاولي الباطن", `اعتماد مستخلص ${cert.certNumber}`, accCodes);
  const deductions = await resolveCertAccount(tx, "4300", "إيرادات أخرى", `اعتماد مستخلص ${cert.certNumber}`, accCodes);
  const byCode = new Map([
    ["5120", cost],
    ["2121", payable],
    ["2122", retentionAcc],
    ["4300", deductions],
  ]);

  const dims = { contractId: context.contractId, subContractId: context.subContractId };
  const entry = await postJournalEntry(
    tx,
    {
      entryDate: todayStr(),
      description: `اعتماد مستخلص باطن ${cert.certNumber} — ${context.subcontractorName}`,
      sourceType: "sub_certificate_approve",
      sourceId: cert.id,
      lines: built.lines.map((l) => {
        const acc = byCode.get(l.accountCode);
        if (!acc) throw new Error(`حساب ${l.accountCode} لم يُحسم — حالة غير متوقعة`);
        return {
          accountId: acc.id,
          debit: l.side === "debit" ? l.amount : 0,
          credit: l.side === "credit" ? l.amount : 0,
          description: l.label,
          ...dims,
        };
      }),
    },
    actor
  );
  return { id: entry.id, entryNo: entry.entryNo };
}

/**
 * تكلفة الباطن المستحقة للعقد (جولة 6 — P0-2) — صافي مدين حسابات 5120 (أسرتها)
 * بأبعاد العقد من القيود المنشورة: قيود الاعتماد تدخل هنا وقيود العكس تطرحها
 * آليًا (العكس يحفظ الأبعاد). تشمل أي تكلفة باطن قُيّدت على 5120 ببُعد العقد.
 */
export async function subCertCostForContract(client: DbClient, contractId: number): Promise<number> {
  const accs = await client.account.findMany({
    where: { code: { startsWith: "5120" }, isActive: true },
    select: { id: true },
  });
  if (!accs.length) return 0;
  const agg = await client.journalLine.aggregate({
    where: { contractId, accountId: { in: accs.map((a) => a.id) }, entry: { status: "posted" } },
    _sum: { debit: true, credit: true },
  });
  return r3(Number(agg._sum.debit || 0) - Number(agg._sum.credit || 0));
}

/** أكواد حسابات 5120 (معرفات) — لتجميع الربحية دفعة واحدة */
export async function subCostAccountIds(client: DbClient): Promise<number[]> {
  const accs = await client.account.findMany({
    where: { code: { startsWith: "5120" }, isActive: true },
    select: { id: true },
  });
  return accs.map((a) => a.id);
}

/**
 * عكس قيد اعتماد مستخلص ملغى — بالربط المعرفي (sourceType=sub_certificate_approve + sourceId)
 * وحارس الازدواج: عكس منشور قائم ⇒ لا عكس ثانٍ. بلا قيد اعتماد (مسودة/مقدم) ⇒ null.
 */
export async function reverseSubCertApprovalEntry(
  tx: Tx,
  certId: number,
  reason: string,
  actor: string
): Promise<number | null> {
  const orig = await tx.journalEntry.findFirst({
    where: { sourceType: "sub_certificate_approve", sourceId: certId, status: "posted" },
    select: { id: true },
  });
  if (!orig) return null;
  const already = await tx.journalEntry.findFirst({
    where: { reversalOfId: orig.id, status: "posted" },
    select: { id: true },
  });
  if (already) return null;
  const reversed = await reverseJournalEntry(tx, orig.id, `إلغاء مستخلص باطن — ${reason}`, actor);
  return reversed.id;
}

/** لقطة استرداد الدفعة المقدمة للمقاول الباطن — min(gross × pct/100, المتبقي من الدفعة) */
export async function computeSubAdvanceRecovery(
  client: DbClient,
  subContractId: number,
  gross: number
): Promise<number> {
  const { computeAdvanceRecovery } = await import("@/lib/phase-a-core");
  const sc = await client.subContract.findUnique({
    where: { id: subContractId },
    select: { advanceAmount: true, advanceRecoveryPct: true },
  });
  if (!sc) return 0;
  const agg = await client.subCertificate.aggregate({
    where: { subContractId, status: { not: SUBCERT_CANCELLED } },
    _sum: { advanceRecovery: true },
  });
  return computeAdvanceRecovery(
    gross,
    Number(sc.advanceRecoveryPct),
    Number(sc.advanceAmount),
    Number(agg._sum.advanceRecovery || 0)
  );
}

// ==================== جولة 7 — F-2: سندات الصرف السارية على عقد الباطن ====================

/**
 * F-2 — سندات الصرف السارية (غير الملغاة) المرتبطة بعقد الباطن، بأحد المسارين:
 *  • مرتبطة مباشرة بالعقد (subContractId) — سند صرف المستخلص والسندات اليدوية الموجهة للعقد.
 *  • صرف لمقاول الباطن على العقد الأب نفسه بلا ربط مباشر (partyType=subcontractor
 *    + partyId + contractId) — يرحّل مدين 2121 أيضًا.
 * SELECT بلا كتابة — تُغذّي subCertCancelGuard قبل أي إلغاء.
 */
export async function loadSubActivePayments(
  client: DbClient,
  sub: { id: number; subcontractorId: number; contractId: number }
): Promise<{ id: number; voucherNumber: string; amount: number }[]> {
  const rows = await client.voucher.findMany({
    where: {
      vtype: "payment",
      cancelled: false,
      OR: [
        { subContractId: sub.id },
        { partyType: "subcontractor", partyId: sub.subcontractorId, contractId: sub.contractId },
      ],
    },
    select: { id: true, voucherNumber: true, amount: true },
    orderBy: [{ id: "asc" }],
  });
  // الشرطان قد يتقاطعان على نفس السند — إزالة التكرار بالمعرف
  const seen = new Set<number>();
  const out: { id: number; voucherNumber: string; amount: number }[] = [];
  for (const v of rows) {
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    out.push({ id: v.id, voucherNumber: v.voucherNumber, amount: Number(v.amount) });
  }
  return out;
}
