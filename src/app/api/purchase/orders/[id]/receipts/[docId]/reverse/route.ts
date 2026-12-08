import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminGuard, audit, jsonError, moduleGuard, ok } from "@/lib/api-utils";
import { TX_OPTS } from "@/lib/journal-server";
import { reversePurchaseReceiptTx } from "@/lib/purchase-reverse-server";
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
 *
 * جولة 7 — F-1: الجسم الكامل في purchase-reverse-server (قابل للاختبار على مستوى المسار):
 *  • القراءات كلها عبر tx الممرر حصرًا — أبرزها loadStockMovements(tx) (كانت تقرأ من db
 *    العام داخل المعاملة فتنتظر اتصالًا ثانيًا حتى المهلة ← 500 بعد 10-20 ثانية).
 *  • الفشل المتوقع يرمي DomainError ← 400 برسالتها العربية الحقيقية بدل 500 العام.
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
        const r = await reversePurchaseReceiptTx(tx, {
          poId,
          docId,
          reason,
          username: guard.user.username,
        });
        await audit(tx, r.auditPayload);
        return {
          docNumber: r.docNumber,
          orderStatus: r.orderStatus,
          receivedAmount: r.receivedAmount,
          reversalEntryNo: r.reversalEntryNo,
        };
      },
      TX_OPTS
    );
    return ok({ reversed: true, ...result });
  } catch (e) {
    const split = splitWriteError("po-receipt-reverse", e);
    return jsonError(split.message, split.status);
  }
}
