import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit, todayStr } from "@/lib/api-utils";
import {
  ensureAccountByCode,
  postJournalEntry,
  reverseJournalEntry,
} from "@/lib/journal-server";
import { VOUCHER_JOURNAL_SOURCES } from "@/lib/accounting-journal";
import { resolvePostingAccountCodes } from "@/lib/default-accounts-server";
import {
  CHEQUE_ACCOUNT_INVALID,
  CHEQUE_ACCOUNT_REQUIRED,
  CHEQUE_BANK_COMMISSION_NAME,
  CHEQUE_CANCELLED,
  CHEQUE_COLLECTED,
  CHEQUE_ENTRY_SOURCE,
  CHEQUE_ISSUED,
  CHEQUE_NOT_FOUND,
  CHEQUE_PAYABLE_NAME,
  CHEQUE_RECEIVABLE_NAME,
  CHEQUE_RETURNED,
  CHEQUE_RETURN_FEE_INVALID,
  CHEQUE_UNDER_COLLECTION,
  CHEQUE_VOUCHER_CANCELLED,
  chequeTransitionAllowed,
  chequeTransitionBlockedMessage,
} from "@/lib/cheque-constants";
import {
  buildChequeReturnFeeLines,
  buildChequeTransitionLines,
  chequeReturnReversalKinds,
  type ChequeCoreLine,
} from "@/lib/cheque-core";

/**
 * cheque-server.ts — طبقة خادم جولة 12 «دورة حياة الشيك» (12-1).
 * كل انتقال مالي يرحّل قيده عبر postJournalEntry حصرًا (لا مسار كتابة آخر للأستاذ)،
 * والارتجاع بقيد عكسي مربوط (reversalOfId) عبر reverseJournalEntry. الإلغاء يمر بإلغاء
 * السند المرتبط (voucherCancelBarrier + cancelVoucherTx في مسار الـAPI) فتعكس القيود
 * وتُعلَّم حالة الشيك «ملغى». المودَع انتقال حالي بلا قيد — الحركة عند التحصيل/الارتجاع.
 */

type Tx = Prisma.TransactionClient;

export class ChequeError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** أبعاد سطور انتقال الشيك — من صف السند المرتبط للتتبع التحليلي */
function dimsOfVoucher(v: {
  contractId: number | null;
  subContractId: number | null;
  boqItemId: number | null;
  projectId: number | null;
  advanceEmployeeId: number | null;
  costCenter: string;
  partyType: string;
  partyId: number | null;
}) {
  return {
    customerId: v.partyType === "customer" ? v.partyId : null,
    contractId: v.contractId,
    subContractId: v.subContractId,
    boqItemId: v.boqItemId,
    projectId: v.projectId,
    employeeId: v.advanceEmployeeId,
    costCenter: v.costCenter || "",
  };
}

/** آخر قيد منشور بمصدر محدد — لقيد السند عند الارتجاع وقيد التحصيل عند الارتجاع بعده */
async function findPostedEntryId(
  tx: Tx,
  sourceTypes: string[],
  sourceId: number
): Promise<{ id: number; entryNo: number } | null> {
  const row = await tx.journalEntry.findFirst({
    where: { sourceType: { in: sourceTypes }, sourceId, status: "posted" },
    orderBy: { id: "desc" },
    select: { id: true, entryNo: true },
  });
  return row ?? null;
}

/**
 * إنشاء صف الشيك عند ترحيل سند قبض/صرف بطريقة «شيك» — داخل معاملة إنشاء السند.
 * idempotent بvoucherId الفريد: صف موجود يُعاد كما هو بلا تكرار.
 * الحالة الابتدائية: «تحت التحصيل» للقبض و«صادر» للصرف — والسندات القديمة (قبل الجولة)
 * بلا صف إطلاقًا فلا تُرحَّل ولا تُنشأ لها صفوف تلقائيًا.
 */
export async function ensureChequeForVoucherTx(
  tx: Tx,
  voucher: { id: number; voucherNumber: string; vtype: string; amount: number; vdate: string; chequeDueDate: string },
  extras: { chequeNumber?: string; chequeBankName?: string } = {}
): Promise<{ id: number; status: string }> {
  const existing = await tx.cheque.findUnique({ where: { voucherId: voucher.id }, select: { id: true, status: true } });
  if (existing) return existing;
  const direction = voucher.vtype === "receipt" ? "receipt" : "payment";
  const status = direction === "receipt" ? CHEQUE_UNDER_COLLECTION : CHEQUE_ISSUED;
  const created = await tx.cheque.create({
    data: {
      voucherId: voucher.id,
      direction,
      chequeNumber: (extras.chequeNumber || voucher.voucherNumber || "").trim(),
      bankName: (extras.chequeBankName || "").trim(),
      dueDate: voucher.chequeDueDate || voucher.vdate,
      amount: voucher.amount,
      status,
      statusChangedAt: todayStr(),
    },
  });
  await audit(tx, {
    username: "النظام (آلي)",
    action: "إنشاء",
    entityType: "cheque",
    entityId: created.id,
    entityName: created.chequeNumber,
    newStatus: status,
    reason: `سند ${voucher.voucherNumber}`,
  });
  return { id: created.id, status };
}

/** تعليم الشيك «ملغى» بعد إلغاء السند المرتبط (الحاجز يمنع الوصول بحالة مستقرة) */
export async function markChequeCancelledTx(tx: Tx, voucherId: number, reason: string): Promise<void> {
  const rows = await tx.cheque.findMany({ where: { voucherId }, select: { id: true, status: true, chequeNumber: true } });
  for (const ch of rows) {
    if (ch.status === CHEQUE_CANCELLED) continue;
    await tx.cheque.update({
      where: { id: ch.id },
      data: { status: CHEQUE_CANCELLED, statusChangedAt: todayStr() },
    });
    await audit(tx, {
      username: "النظام (آلي)",
      action: "إلغاء",
      entityType: "cheque",
      entityId: ch.id,
      entityName: ch.chequeNumber,
      oldStatus: ch.status,
      newStatus: CHEQUE_CANCELLED,
      reason: reason || "إلغاء السند المرتبط",
    });
  }
}

export interface ChequeTransitionBody {
  to: string;
  /** حساب البنك المختار للتحصيل/الصرف أو حمل رسوم الارتجاع */
  accountId?: number;
  /** حساب الإيداع عند انتقال «مودَع» (اختياري) */
  depositAccountId?: number;
  /** رسوم الارتجاع الاختيارية (تُرحَّل عمولات بنكية 5260 / دائن البنك) */
  returnFee?: number;
  notes?: string;
}

export interface ChequeTransitionResult {
  cheque: { id: number; status: string; statusChangedAt: string; voucherId: number };
  entryNos: number[];
}

/**
 * تطبيق انتقال حالة الشيك بأزرار اللوحة — كل انتقال مالي بقيدِه في المعاملة نفسها.
 * مرفوض 409 برسالة عربية لأي انتقال خارج الخريطة المغلقة (cheque-constants).
 * «ملغى» لا يمر من هنا — الإلغاء بإلغاء السند (مسار السندات) فتعكس القيود مربوطةً.
 */
export async function applyChequeTransition(
  chequeId: number,
  body: ChequeTransitionBody,
  user: { id: number; username: string; role: string }
): Promise<ChequeTransitionResult> {
  const to = String(body.to || "").trim();
  if (!to) throw new ChequeError("حالة الانتقال مطلوبة.");
  if (to === CHEQUE_CANCELLED) throw new ChequeError("إلغاء الشيك يتم بإلغاء السند المرتبط من لوحة الشيكات.", 400);
  const fee = Math.round(Number(body.returnFee ?? 0) * 1000) / 1000;
  if (!(fee >= 0) || !Number.isFinite(fee)) throw new ChequeError(CHEQUE_RETURN_FEE_INVALID, 400);

  // (إعادة الصياغة — قاعدة المالك): الحسم قبل بدء المعاملة حصرًا — قراءة مخزن واحدة على
  // الاتصال العادي ثم تُمرَّر الأكواد لداخل المعاملة كقيم جاهزة؛ سبب الإعادة: القراءة
  // داخل المعاملة على جدول غير مُطبَّق تقتل المعاملة (25P02) فلا يعيد الـcatch شيئًا.
  const accCodes = await resolvePostingAccountCodes();

  return db.$transaction(async (tx) => {
    const cheque = await tx.cheque.findUnique({
      where: { id: chequeId },
      include: {
        voucher: {
          select: {
            id: true,
            voucherNumber: true,
            cancelled: true,
            vdate: true,
            contractId: true,
            subContractId: true,
            boqItemId: true,
            projectId: true,
            advanceEmployeeId: true,
            costCenter: true,
            partyType: true,
            partyId: true,
          },
        },
      },
    });
    if (!cheque) throw new ChequeError(CHEQUE_NOT_FOUND, 404);
    if (cheque.voucher.cancelled) throw new ChequeError(CHEQUE_VOUCHER_CANCELLED, 409);
    const from = cheque.status;
    if (!chequeTransitionAllowed(cheque.direction, from, to)) {
      throw new ChequeError(chequeTransitionBlockedMessage(from, to), 409);
    }

    const dims = dimsOfVoucher(cheque.voucher);
    const entryNos: number[] = [];
    const now = todayStr();
    const chequeLabel = cheque.chequeNumber || `#${cheque.id}`;
    const notes = body.notes !== undefined ? String(body.notes) : cheque.notes;

    // ===== الإيداع: انتقال حالي بلا قيد — تثبيت حساب الإيداع للاستخدام عند التحصيل =====
    if (to === "مودَع") {
      let depositAccountId = cheque.depositAccountId;
      if (body.depositAccountId) {
        const acc = await tx.account.findFirst({
          where: { id: Number(body.depositAccountId), isActive: true, allowPosting: true, type: "asset" },
          select: { id: true },
        });
        if (!acc) throw new ChequeError(CHEQUE_ACCOUNT_INVALID, 400);
        depositAccountId = acc.id;
      }
      await tx.cheque.update({
        where: { id: cheque.id },
        data: { status: to, statusChangedAt: now, depositAccountId, notes },
      });
      await audit(tx, {
        username: user.username,
        action: "انتقال حالة",
        entityType: "cheque",
        entityId: cheque.id,
        entityName: chequeLabel,
        oldStatus: from,
        newStatus: to,
        reason: "إيداع الشيك في البنك للتحصيل",
      });
      return { cheque: { id: cheque.id, status: to, statusChangedAt: now, voucherId: cheque.voucherId }, entryNos };
    }

    // ===== التحصيل/الصرف: قيد مالي متوازن من النواة عبر postJournalEntry =====
    if (to === CHEQUE_COLLECTED || to === "مصروف") {
      const bankAccId = Number(body.accountId || 0) || (to === CHEQUE_COLLECTED ? cheque.depositAccountId ?? 0 : 0);
      if (!bankAccId) throw new ChequeError(CHEQUE_ACCOUNT_REQUIRED, 400);
      const bank = await tx.account.findFirst({
        where: { id: bankAccId, isActive: true, allowPosting: true, type: "asset" },
        select: { id: true, name: true },
      });
      if (!bank) throw new ChequeError(CHEQUE_ACCOUNT_INVALID, 400);
      const receivableId =
        cheque.direction === "receipt"
          ? await ensureAccountByCode(tx, accCodes.chequesReceivable, CHEQUE_RECEIVABLE_NAME) // S2-2 — سقوط 1130 (كود محسوم قبل المعاملة)
          : null;
      const payableId =
        cheque.direction === "payment"
          ? await ensureAccountByCode(tx, accCodes.chequesPayable, CHEQUE_PAYABLE_NAME) // S2-2 — سقوط 2130 (كود محسوم قبل المعاملة)
          : null;
      const built = buildChequeTransitionLines(cheque.direction as "receipt" | "payment", to, {
        amount: Number(cheque.amount),
        receivableAccId: receivableId ?? 0,
        payableAccId: payableId ?? 0,
        bankAccId: bank.id,
        bankLabel: bank.name,
        chequeNumber: chequeLabel,
        voucherNumber: cheque.voucher.voucherNumber,
      });
      if (!built.ok) throw new ChequeError(built.error, 400);
      const description =
        to === CHEQUE_COLLECTED
          ? `تحصيل الشيك ${chequeLabel} — سند ${cheque.voucher.voucherNumber}`
          : `صرف الشيك ${chequeLabel} من البنك — سند ${cheque.voucher.voucherNumber}`;
      const posted = await postJournalEntry(
        tx,
        {
          entryDate: now,
          description,
          sourceType: CHEQUE_ENTRY_SOURCE,
          sourceId: cheque.id,
          lines: built.lines.map((l) => ({ ...l, ...dims })),
        },
        user.username
      );
      entryNos.push(posted.entryNo);
      await tx.cheque.update({
        where: { id: cheque.id },
        data: {
          status: to,
          statusChangedAt: now,
          ...(to === CHEQUE_COLLECTED ? { collectedAt: now } : {}),
          notes,
        },
      });
      await audit(tx, {
        username: user.username,
        action: "انتقال حالة",
        entityType: "cheque",
        entityId: cheque.id,
        entityName: chequeLabel,
        oldStatus: from,
        newStatus: to,
        reason: `${description} — قيد #${posted.entryNo}`,
      });
      return { cheque: { id: cheque.id, status: to, statusChangedAt: now, voucherId: cheque.voucherId }, entryNos };
    }

    // ===== الارتجاع: عكسيات مربوطة (reversalOfId) حسب المرحلة + رسوم اختيارية =====
    if (to === CHEQUE_RETURNED) {
      const kinds = chequeReturnReversalKinds(from);
      if (kinds.length === 0) throw new ChequeError(chequeTransitionBlockedMessage(from, to), 409);
      const voucherEntry = await findPostedEntryId(tx, VOUCHER_JOURNAL_SOURCES, cheque.voucherId);
      if (!voucherEntry) throw new ChequeError("قيد السند المرتبط بالشيك غير منشور — لا يمكن الارتجاع.", 409);
      let collectionEntry: { id: number; entryNo: number; bankAccId: number | null } | null = null;
      if (kinds.includes("collection")) {
        const row = await tx.journalEntry.findFirst({
          where: { sourceType: CHEQUE_ENTRY_SOURCE, sourceId: cheque.id, status: "posted" },
          orderBy: { id: "desc" },
          include: { lines: { orderBy: { sort: "asc" } } },
        });
        if (!row) throw new ChequeError("قيد تحصيل الشيك غير موجود — لا يمكن الارتجاع.", 409);
        const debitLine = row.lines.find((l) => Number(l.debit) > 0);
        collectionEntry = { id: row.id, entryNo: row.entryNo, bankAccId: debitLine ? debitLine.accountId : null };
      }
      if (fee > 0) {
        const bankAccId =
          Number(body.accountId || 0) || collectionEntry?.bankAccId || 0;
        if (!bankAccId) throw new ChequeError(CHEQUE_ACCOUNT_REQUIRED, 400);
        const bank = await tx.account.findFirst({
          where: { id: bankAccId, isActive: true, allowPosting: true },
          select: { id: true, name: true },
        });
        if (!bank) throw new ChequeError(CHEQUE_ACCOUNT_INVALID, 400);
        const feeAccId = await ensureAccountByCode(tx, accCodes.bankFees, CHEQUE_BANK_COMMISSION_NAME); // S2-2 — سقوط 5260 (كود محسوم قبل المعاملة)
        const builtFee = buildChequeReturnFeeLines({
          fee,
          feeAccId: feeAccId ?? 0,
          bankAccId: bank.id,
          bankLabel: bank.name,
          chequeNumber: chequeLabel,
        });
        if (!builtFee.ok) throw new ChequeError(builtFee.error, 400);
        const feePosted = await postJournalEntry(
          tx,
          {
            entryDate: now,
            description: `رسوم ارتجاع الشيك ${chequeLabel} — سند ${cheque.voucher.voucherNumber}`,
            sourceType: CHEQUE_ENTRY_SOURCE,
            sourceId: cheque.id,
            lines: builtFee.lines.map((l) => ({ ...l, ...dims })),
          },
          user.username
        );
        entryNos.push(feePosted.entryNo);
      }
      // العكس المربوط: قيد التحصيل أولًا ثم قيد السند — صافي الأثر مدين العميل / دائن البنك بعد التحصيل
      if (collectionEntry) {
        const rev = await reverseJournalEntry(tx, collectionEntry.id, `ارتجاع الشيك ${chequeLabel}`, user.username);
        entryNos.push(rev.entryNo);
      }
      const revVoucher = await reverseJournalEntry(tx, voucherEntry.id, `ارتجاع الشيك ${chequeLabel}`, user.username);
      entryNos.push(revVoucher.entryNo);
      await tx.cheque.update({
        where: { id: cheque.id },
        data: {
          status: CHEQUE_RETURNED,
          statusChangedAt: now,
          returnedAt: now,
          returnFee: fee > 0 ? fee : null,
          notes,
        },
      });
      await audit(tx, {
        username: user.username,
        action: "انتقال حالة",
        entityType: "cheque",
        entityId: cheque.id,
        entityName: chequeLabel,
        oldStatus: from,
        newStatus: CHEQUE_RETURNED,
        reason: `ارتجاع الشيك${fee > 0 ? ` برسوم ${fee}` : ""} — عكس القيود ${entryNos.join("، ")}`,
      });
      return { cheque: { id: cheque.id, status: CHEQUE_RETURNED, statusChangedAt: now, voucherId: cheque.voucherId }, entryNos };
    }

    throw new ChequeError(chequeTransitionBlockedMessage(from, to), 409);
  });
}

export interface ChequeListFilters {
  status?: string;
  direction?: string;
  dueFrom?: string;
  dueTo?: string;
  q?: string;
}

/** قائمة الشيكات بفلاتر الحالة والاتجاه وتاريخ الاستحقاق — محصورة بالشركة من غلاف db */
export async function listCheques(filters: ChequeListFilters) {
  const where: Prisma.ChequeWhereInput = {};
  if (filters.status) where.status = filters.status;
  if (filters.direction) where.direction = filters.direction;
  if (filters.dueFrom || filters.dueTo) {
    where.dueDate = {
      ...(filters.dueFrom ? { gte: filters.dueFrom } : {}),
      ...(filters.dueTo ? { lte: filters.dueTo } : {}),
    };
  }
  const rows = await db.cheque.findMany({
    where,
    include: {
      voucher: {
        select: {
          id: true,
          voucherNumber: true,
          vtype: true,
          vdate: true,
          party: true,
          partyType: true,
          amount: true,
          description: true,
          cancelled: true,
        },
      },
      depositAccount: { select: { id: true, code: true, name: true } },
    },
    orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    take: 1000,
  });
  const q = String(filters.q || "").trim();
  const items = rows
    .filter((r) => {
      if (!q) return true;
      const hay = `${r.chequeNumber} ${r.bankName} ${r.voucher.voucherNumber} ${r.voucher.party}`;
      return hay.includes(q);
    })
    .map((r) => ({
      id: r.id,
      voucherId: r.voucherId,
      direction: r.direction,
      chequeNumber: r.chequeNumber,
      bankName: r.bankName,
      dueDate: r.dueDate,
      amount: Number(r.amount),
      status: r.status,
      statusChangedAt: r.statusChangedAt,
      depositAccountId: r.depositAccountId,
      depositAccountName: r.depositAccount ? `${r.depositAccount.code} ${r.depositAccount.name}` : "",
      collectedAt: r.collectedAt,
      returnedAt: r.returnedAt,
      returnFee: r.returnFee == null ? null : Number(r.returnFee),
      notes: r.notes,
      createdAt: r.createdAt,
      voucher: {
        id: r.voucher.id,
        voucherNumber: r.voucher.voucherNumber,
        vtype: r.voucher.vtype,
        vdate: r.voucher.vdate,
        party: r.voucher.party,
        amount: Number(r.voucher.amount),
        description: r.voucher.description,
        cancelled: r.voucher.cancelled,
      },
    }));
  return { cheques: items };
}

/** حسابات البنوك المتاحة لاختيار الإيداع/التحصيل/الصرف — أصول ورقية نشطة تقبل النشر */
export async function listChequeBankAccounts() {
  const rows = await db.account.findMany({
    where: { type: "asset", isActive: true, allowPosting: true, isLeaf: true },
    select: { id: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
  return { accounts: rows };
}
