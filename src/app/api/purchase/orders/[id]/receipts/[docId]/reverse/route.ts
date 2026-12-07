import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminGuard, audit, jsonError, moduleGuard, ok } from "@/lib/api-utils";
import { TX_OPTS, reverseJournalEntry } from "@/lib/journal-server";
import { docHeadOf, docLinesOf, loadStockMovements } from "@/lib/warehouses-server";
import { computeBalances } from "@/lib/warehouses-core";
import {
  poReceivedAmountAfter,
  poStatusAfterReversal,
  r3,
  receiptReversalGuard,
  RECEIVE_ENTRY_SOURCE,
} from "@/lib/purchase-core";
import { splitWriteError } from "@/lib/domain-errors";

type P = { params: Promise<{ id: string; docId: string }> };

/**
 * (جولة 6 — P1-5) عكس استلام أمر شراء — POST /api/purchase/orders/[id]/receipts/[docId]/reverse
 * الإجراء الموثق بسبب إلزامي على إذن الإدخال الآلي للاستلام:
 *  • يعكس حركة المخزون (الإذن يُعلَّم ملغى — الأرصدة الاشتقاقية تعود آليًا G9) وقيد الإدخال
 *    الائتماني (مدين 1160 / دائن 2111) بقيد عكسي مرتبط.
 *  • الحواجز (receiptReversalGuard): الإذن غير معكوس سلفًا · الكمية لم تُصرف من المخزون
 *    لاحقًا (الرصيد الاشتقاقي يتحمل السحب) · المورد لم يُسدَّد بعد الاستلام.
 *  • يعيد حالة الأمر والمستلم اشتقاقيًا من السطور بعد إنقاص المستلم — فيُسمح بعدها
 *    بإلغاء الأمر أو إعادة الاستلام.
 * مدير حصرًا (adminGuard) — نمط إلغاء الأذون المخزنية.
 */
export async function POST(req: NextRequest, { params }: P) {
  const guard = await adminGuard(req);
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "purchase", "الشراء");
  if (mg) return mg;
  const { id: poIdStr, docId: docIdStr } = await params;
  const poId = Number(poIdStr);
  const docId = Number(docIdStr);
  if (!Number.isInteger(poId) || poId <= 0 || !Number.isInteger(docId) || docId <= 0) {
    return jsonError("معرف غير صالح");
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  if (!reason) return jsonError("سبب العكس إلزامي");

  try {
    const result = await db.$transaction(
      async (tx) => {
        const po = await tx.purchaseOrder.findUnique({
          where: { id: poId },
          select: { id: true, poNumber: true, status: true, supplierId: true, supplier: { select: { name: true } } },
        });
        if (!po) throw new Error("أمر الشراء غير موجود");
        if (po.status === "ملغى") throw new Error("أمر الشراء ملغى — لا عكس استلام عليه");

        const doc = await tx.stockDoc.findFirst({
          where: { id: docId, purchaseOrderId: poId, kind: "entry", entrySource: RECEIVE_ENTRY_SOURCE },
          select: {
            id: true, docNumber: true, kind: true, status: true, vdate: true, warehouseId: true,
            journalEntryId: true,
          },
        });
        if (!doc) throw new Error("إذن الاستلام غير موجود على هذا الأمر أو ليس إذن استلام");
        if (doc.status === "cancelled") throw new Error("إذن الاستلام مُعكوس/ملغى من قبل — لا عكس ثانٍ.");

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
        const movements = await loadStockMovements();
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
        if (!guard_.ok) throw new Error(guard_.error);

        // 1) عكس القيد الائتماني (مدين 1160 / دائن 2111) — بقيد عكسي مرتبط
        let reversalEntryNo: number | null = null;
        if (doc.journalEntryId) {
          const reversed = await reverseJournalEntry(
            tx,
            doc.journalEntryId,
            `عكس استلام أمر شراء ${po.poNumber} — ${reason}`,
            guard.user.username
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

        await audit(tx, {
          username: guard.user.username,
          action: "عكس استلام أمر شراء",
          entityType: "purchase_order",
          entityId: poId,
          entityName: `${updated.poNumber} — إذن الاستلام ${doc.docNumber}${reversalEntryNo ? ` (قيد عكسي #${reversalEntryNo})` : ""}`,
          oldStatus: po.status,
          newStatus: updated.status,
          reason,
        });
        return { docNumber: doc.docNumber, orderStatus: updated.status, receivedAmount: updated.receivedAmount, reversalEntryNo };
      },
      TX_OPTS
    );
    return ok({ reversed: true, ...result });
  } catch (e) {
    const split = splitWriteError("po-receipt-reverse", e);
    return jsonError(split.message, split.status);
  }
}
