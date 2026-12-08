// ============================================================
// ConTrack Online — عكس استلام أمر الشراء: جسم المعاملة (جولة 7 — F-1)
// ------------------------------------------------------------
// مستخرج من مسار reverse/route.ts ليكون قابلًا للاختبار على مستوى المسار
// (اختبار آلي للمسار نفسه لا للدالة النقية فقط — بند جولة 7).
// القواعد الملزمة لهذا الملف:
//  • كل القراءات عبر tx الممرر حصرًا — أبرزها loadStockMovements(tx):
//    قراءة حركات المخزون على اتصال المعاملة نفسه (كانت تقرأ من db العام
//    داخل $transaction فتنتظر اتصالًا ثانيًا مع pgbouncer connection_limit=1
//    حتى المهلة ← 500 بعد 10-20 ثانية — دليل حي TEST #27).
//  • كل الفشل المتوقع يرمي DomainError فيُعاد 400 برسالتها العربية الحقيقية
//    (كانت رسائل الحواجز تسقط في 500 العام لأنها لا تطابق الأنماط النصية).
// ============================================================

import "server-only";
import { DomainError } from "@/lib/domain-errors";
import { reverseJournalEntry, type Tx } from "@/lib/journal-server";
import { loadStockMovements } from "@/lib/warehouses-server";
import { computeBalances } from "@/lib/warehouses-core";
import {
  poReceivedAmountAfter,
  poStatusAfterReversal,
  r3,
  receiptReversalGuard,
  RECEIVE_ENTRY_SOURCE,
} from "@/lib/purchase-core";
import type { PrismaClient } from "@prisma/client";

type Client = Tx | PrismaClient;

export type PurchaseReceiptReversalResult = {
  docNumber: string;
  orderStatus: string;
  receivedAmount: number;
  reversalEntryNo: number | null;
  auditPayload: {
    username: string;
    action: string;
    entityType: string;
    entityId: number;
    entityName: string;
    oldStatus: string;
    newStatus: string;
    reason: string;
  };
};

/**
 * عكس إذن استلام أمر شراء داخل معاملة — الجسم الكامل بلا مصادقة ولا HTTP:
 *  1) التحقق من الأمر والإذن (DomainError عند كل فشل متوقع)
 *  2) الحواجز النقية: مورد مسدد بعد الاستلام / كمية صُرفت لاحقًا — بقراءة
 *     حركات المخزون عبر tx نفسه والتحقق من الرصيد داخل المعاملة
 *  3) قيد عكسي مرتبط + تعليم الإذن ملغى + إنقاص المستلم وإعادة الحالة اشتقاقيًا
 * المخرجات تحمل auditPayload — المسار يسجلها عبر audit(tx, …) داخل المعاملة نفسها.
 */
export async function reversePurchaseReceiptTx(
  tx: Client,
  args: { poId: number; docId: number; reason: string; username: string }
): Promise<PurchaseReceiptReversalResult> {
  const { poId, docId, reason, username } = args;

  const po = await tx.purchaseOrder.findUnique({
    where: { id: poId },
    select: { id: true, poNumber: true, status: true, supplierId: true, supplier: { select: { name: true } } },
  });
  if (!po) throw new DomainError("أمر الشراء غير موجود");
  if (po.status === "ملغى") throw new DomainError("أمر الشراء ملغى — لا عكس استلام عليه");

  const doc = await tx.stockDoc.findFirst({
    where: { id: docId, purchaseOrderId: poId, kind: "entry", entrySource: RECEIVE_ENTRY_SOURCE },
    select: {
      id: true, docNumber: true, kind: true, status: true, vdate: true, warehouseId: true,
      journalEntryId: true,
    },
  });
  if (!doc) throw new DomainError("إذن الاستلام غير موجود على هذا الأمر أو ليس إذن استلام");
  if (doc.status === "cancelled") throw new DomainError("إذن الاستلام مُعكوس/ملغى من قبل — لا عكس ثانٍ.");

  // الحواجز النقية: المورد المسدد بعد الاستلام + الكميات المصروفة لاحقًا
  const paidAfter = await tx.voucher.findFirst({
    where: {
      supplierId: po.supplierId,
      vtype: "payment",
      cancelled: false,
      vdate: { gte: doc.vdate },
    },
    select: { id: true },
  });
  // (F-1-أ) قراءة حركات المخزون عبر tx نفسه — والرصيد يتحقق داخل المعاملة
  const movements = await loadStockMovements(tx);
  const balances = computeBalances(movements);
  const balanceKey = (itemId: number, warehouseId: number) => `${itemId}:${warehouseId}`;
  const balanceMap = new Map(balances.map((b) => [balanceKey(b.itemId, b.warehouseId), b.qty]));

  const docLines = await tx.stockDocLine.findMany({
    where: { docId: doc.id },
    select: { id: true, itemId: true, qty: true, item: { select: { name: true } } },
  });
  const guard_ = receiptReversalGuard({
    docStatus: doc.status,
    supplierPaidAfterReceipt: paidAfter != null,
    supplierName: po.supplier.name,
    lines: docLines.map((l) => ({
      itemId: l.itemId,
      itemName: l.item?.name,
      balanceNow: balanceMap.get(balanceKey(l.itemId, doc.warehouseId)) ?? 0,
      receiptQty: Number(l.qty),
    })),
  });
  // (F-1-ب) رسائل الحواجز ترجع 400 برسالتها الحقيقية — DomainError لا تسقط في 500 العام
  if (!guard_.ok) throw new DomainError(guard_.error);

  // 1) عكس القيد الائتماني (مدين 1160 / دائن 2111) — بقيد عكسي مرتبط
  let reversalEntryNo: number | null = null;
  if (doc.journalEntryId) {
    const reversed = await reverseJournalEntry(
      tx,
      doc.journalEntryId,
      `عكس استلام أمر شراء ${po.poNumber} — ${reason}`,
      username
    );
    reversalEntryNo = reversed.entryNo;
  }
  // 2) تعليم الإذن ملغى — حركة المخزون تصفر اشتقاقيًا (الأذون الملغاة شفافة في النواة)
  await tx.stockDoc.update({
    where: { id: doc.id },
    data: { status: "cancelled", cancelReason: `عكس استلام: ${reason}`, cancelledAt: new Date() },
  });
  // 3) إنقاص المستلم من سطور الأمر (لا سالب) وإعادة الحالة اشتقاقيًا
  for (const l of docLines) {
    const row = await tx.purchaseOrderItem.findFirst({
      where: { poId, itemId: l.itemId },
      select: { id: true, receivedQty: true },
    });
    if (!row) continue;
    const next = Math.max(0, r3(Number(row.receivedQty) - Number(l.qty)));
    await tx.purchaseOrderItem.update({ where: { id: row.id }, data: { receivedQty: next } });
  }
  const freshItems = await tx.purchaseOrderItem.findMany({
    where: { poId },
    select: { itemId: true, qty: true, receivedQty: true, unitPrice: true },
  });
  const nextStatus = poStatusAfterReversal(
    freshItems.map((it) => ({ itemId: it.itemId, qty: Number(it.qty), receivedQty: Number(it.receivedQty), unitPrice: Number(it.unitPrice) })),
    po.status
  );
  const nextReceived = poReceivedAmountAfter(
    freshItems.map((it) => ({ itemId: it.itemId, qty: Number(it.qty), receivedQty: Number(it.receivedQty), unitPrice: Number(it.unitPrice) })),
    []
  );
  const updated = await tx.purchaseOrder.update({
    where: { id: poId },
    data: { status: nextStatus, receivedAmount: nextReceived },
    select: { poNumber: true, status: true, receivedAmount: true },
  });

  return {
    docNumber: doc.docNumber,
    orderStatus: updated.status,
    receivedAmount: r3(Number(updated.receivedAmount)),
    reversalEntryNo,
    auditPayload: {
      username,
      action: "عكس استلام أمر شراء",
      entityType: "purchase_order",
      entityId: poId,
      entityName: `${updated.poNumber} — إذن الاستلام ${doc.docNumber}${reversalEntryNo ? ` (قيد عكسي #${reversalEntryNo})` : ""}`,
      oldStatus: po.status,
      newStatus: updated.status,
      reason,
    },
  };
}
