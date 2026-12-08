import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authGuard, jsonError, moduleGuard, ok } from "@/lib/api-utils";
import { priceVsHistoryAlert } from "@/lib/purchase-rfq-core";

/**
 * جولة 10 R10-5 — تاريخ شراء الصنف لتنبيه السعر:
 * • المصدر حصرًا أسطر أوامر الشراء غير الملغاة (PurchaseOrderItem عبر PO.status ≠ ملغى)
 * • المتوسط المرجّح بالكمية (قرار الموثق) + آخر سعر — الترتيب الأحدث أولًا (orderDate ثم id)
 * • يستهلكه تحذير السعر في تسعير RFQ وسطر PO — تحذير فقط لا يمنع الحفظ
 */
export async function GET(req: NextRequest) {
  const guard = await authGuard(req, "screen_purchase");
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "purchase", "الشراء");
  if (mg) return mg;

  const itemId = Number(req.nextUrl.searchParams.get("itemId") || 0);
  if (!Number.isFinite(itemId) || itemId <= 0) return jsonError("معرف الصنف مطلوب.", 400);

  // أسطر التاريخ: أوامر غير ملغاة لنفس الصنف — الأحدث أولًا (orderDate ثم id تنازليًا)
  const lines = await db.purchaseOrderItem.findMany({
    where: { itemId, po: { status: { not: "ملغى" } } },
    select: {
      unitPrice: true, qty: true,
      po: { select: { id: true, poNumber: true, orderDate: true, status: true } },
    },
    orderBy: [{ po: { orderDate: "desc" } }, { id: "desc" }],
    take: 100,
  });

  const history = lines.map((l) => ({ unitPrice: Number(l.unitPrice), qty: Number(l.qty) }));
  const historyWithMeta = lines.map((l) => ({
    unitPrice: Number(l.unitPrice),
    qty: Number(l.qty),
    poNumber: l.po.poNumber,
    orderDate: l.po.orderDate,
  }));

  // قراءة التحذير من النقي — الحد الافتراضي 15% (المُدخل يُقيّم في الواجهة لحظيًا)
  const latest = history[0]?.unitPrice ?? null;
  const alertForLatest = priceVsHistoryAlert({ unitPrice: latest ?? 0, history: history.slice(1) });

  return ok({
    itemId,
    count: history.length,
    history: historyWithMeta.slice(0, 10),
    avgQtyWeighted:
      history.length > 0
        ? priceVsHistoryAlert({ unitPrice: history[0].unitPrice, history }).avgQtyWeighted
        : null,
    lastPrice: latest,
    lastOrderNumber: lines[0]?.po.poNumber ?? null,
    lastOrderDate: lines[0]?.po.orderDate ?? null,
    // توقع التحذير عند آخر سعر مسجل (مؤشر عرضي فقط)
    latestWouldAlert: alertForLatest.alert,
  });
}
