import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, authGuard, jsonError, moduleGuard, ok } from "@/lib/api-utils";
import { cleanPurchaseText, r3 } from "@/lib/purchase-core";
import {
  rfqTransitionAllowed,
  rfqTransitionBlockedMessage,
  RFQ_REASON_REQUIRED,
} from "@/lib/purchase-constants";

type P = { params: Promise<{ id: string }> };

/**
 * جولة 10 R10-2 — تفصيل طلب عروض الأسعار وإجراءاته:
 * • GET: التفصيل الكامل — RFQ + أسطر الطلب الأصلية + خلايا الاقتباس (مورد × صنف) + أسماء الموردين/الأصناف
 * • PATCH action=price: حفظ التسعير اليدوي من عرض المورد — سعر وحدة ومدة توريد وملاحظة لكل خلية.
 *   الحالة مفتوح → مُسعَّر أول حفظ فيه سعر واحد على الأقل. الفارغ (null) يبقى «—» في المقارنة.
 * • PATCH action=cancel: إلغاء بسبب إلزامي — من مفتوح/مُسعَّر فقط.
 *   (الترسية action=award تُضاف في R10-4 على مسارها الخاص.)
 */

async function loadDetail(id: number) {
  return db.purchaseRfq.findUnique({
    where: { id },
    select: {
      id: true, rfqNumber: true, status: true, issuedDate: true, notes: true, cancelReason: true, awardedAt: true, createdAt: true,
      requestId: true,
      request: {
        select: {
          id: true, requestNumber: true, requestDate: true, requesterName: true, status: true,
          contract: { select: { id: true, contractNumber: true } },
          items: {
            select: {
              id: true, itemId: true, qty: true, needDate: true, notes: true, sortOrder: true,
              item: { select: { id: true, name: true, unit: true } },
            },
            orderBy: { sortOrder: "asc" },
          },
        },
      },
      quotes: {
        select: {
          id: true, supplierId: true, itemId: true, qty: true, unitPrice: true, supplyDays: true, note: true,
          awarded: true, awardReason: true,
          supplier: { select: { id: true, name: true, supplierCode: true } },
          item: { select: { id: true, name: true, unit: true } },
        },
        orderBy: [{ itemId: "asc" }, { supplierId: "asc" }],
      },
    },
  });
}

export async function GET(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_purchase");
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "purchase", "الشراء");
  if (mg) return mg;
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id) || id <= 0) return jsonError("معرف غير صالح");
  const row = await loadDetail(id);
  if (!row) return jsonError("طلب عروض الأسعار غير موجود", 404);
  return ok({ rfq: row });
}

export async function PATCH(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_purchase");
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "purchase", "الشراء");
  if (mg) return mg;
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id) || id <= 0) return jsonError("معرف غير صالح");

  const existing = await db.purchaseRfq.findUnique({
    where: { id },
    select: { id: true, rfqNumber: true, status: true, requestId: true },
  });
  if (!existing) return jsonError("طلب عروض الأسعار غير موجود", 404);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "";

  // ===== الإلغاء بسبب إلزامي =====
  if (action === "cancel") {
    if (!rfqTransitionAllowed(existing.status, "ملغى")) {
      return jsonError(rfqTransitionBlockedMessage(existing.status, "ملغى"), 400);
    }
    const reason = cleanPurchaseText(body.reason);
    if (!reason) return jsonError(RFQ_REASON_REQUIRED, 400);
    const updated = await db.$transaction(async (tx) => {
      const row = await tx.purchaseRfq.update({
        where: { id },
        data: { status: "ملغى", cancelReason: reason },
        select: { id: true, rfqNumber: true, status: true },
      });
      await audit(tx, {
        username: guard.user.username,
        action: "إلغاء طلب عروض أسعار",
        entityType: "purchase_rfq",
        entityId: row.id,
        entityName: row.rfqNumber,
        oldStatus: existing.status,
        newStatus: row.status,
        reason,
      });
      return row;
    });
    return ok({ rfq: updated });
  }

  // ===== حفظ التسعير (مورد × صنف) =====
  if (action === "price") {
    if (!rfqTransitionAllowed(existing.status, "مُسعَّر")) {
      return jsonError(`التسعير متاح على طلب العروض في حالة «مفتوح» أو «مُسعَّر» فقط — الحالة الحالية «${existing.status}».`, 400);
    }
    const rawQuotes = Array.isArray(body.quotes) ? (body.quotes as Record<string, unknown>[]) : [];
    if (rawQuotes.length === 0) return jsonError("لا أسطر تسعير للحفظ.", 400);

    const current = await db.purchaseRfqQuote.findMany({
      where: { rfqId: id },
      select: { id: true, supplierId: true, itemId: true, qty: true },
    });
    const byId = new Map(current.map((q) => [q.id, q]));

    // تطبيع الخلايا: السعر رقم غير سالب أو null — والمدة عدد أيام صحيح موجب أو null
    const updates: { id: number; unitPrice: number | null; supplyDays: number | null; note: string }[] = [];
    for (const q of rawQuotes) {
      const quoteId = Number(q?.id ?? 0) || 0;
      const row = byId.get(quoteId);
      if (!row) return jsonError(`سطر اقتباس #${quoteId} غير موجود على هذا الطلب.`, 400);
      let unitPrice: number | null = null;
      if (q.unitPrice !== null && q.unitPrice !== undefined && String(q.unitPrice).trim() !== "") {
        const p = Number(q.unitPrice);
        if (!Number.isFinite(p) || p < 0) return jsonError("سعر الوحدة رقم غير سالب أو اتركه فارغًا (لم يسعّر).", 400);
        unitPrice = r3(p);
      }
      let supplyDays: number | null = null;
      if (q.supplyDays !== null && q.supplyDays !== undefined && String(q.supplyDays).trim() !== "") {
        const d = Math.trunc(Number(q.supplyDays));
        if (!Number.isFinite(d) || d < 0) return jsonError("مدة التوريد عدد أيام صحيح غير سالب أو اتركها فارغة.", 400);
        supplyDays = d;
      }
      updates.push({ id: quoteId, unitPrice, supplyDays, note: cleanPurchaseText(q.note).slice(0, 300) });
    }

    const anyPriced = updates.some((u) => u.unitPrice != null);
    const targetStatus = anyPriced ? "مُسعَّر" : existing.status;
    if (!rfqTransitionAllowed(existing.status, targetStatus) && targetStatus !== existing.status) {
      return jsonError(rfqTransitionBlockedMessage(existing.status, targetStatus), 400);
    }

    const updated = await db.$transaction(async (tx) => {
      for (const u of updates) {
        await tx.purchaseRfqQuote.update({
          where: { id: u.id },
          data: { unitPrice: u.unitPrice, supplyDays: u.supplyDays, note: u.note },
        });
      }
      const row =
        targetStatus !== existing.status
          ? await tx.purchaseRfq.update({
              where: { id },
              data: { status: targetStatus },
              select: { id: true, rfqNumber: true, status: true },
            })
          : { id: existing.id, rfqNumber: existing.rfqNumber, status: existing.status };
      await audit(tx, {
        username: guard.user.username,
        action: "تسعير طلب عروض أسعار",
        entityType: "purchase_rfq",
        entityId: row.id,
        entityName: row.rfqNumber,
        oldStatus: existing.status,
        newStatus: row.status,
      });
      return row;
    });
    return ok({ rfq: updated });
  }

  return jsonError("إجراء غير معروف — الإجراءات: price/cancel (والترسية award في مسارها الخاص).", 400);
}
