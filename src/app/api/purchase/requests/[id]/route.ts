import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, authGuard, jsonError, moduleGuard, ok } from "@/lib/api-utils";
import { cleanPurchaseDate, cleanPurchaseText } from "@/lib/purchase-core";
import {
  prTransitionAllowed,
  prTransitionBlockedMessage,
  PR_REASON_REQUIRED,
} from "@/lib/purchase-constants";

type P = { params: Promise<{ id: string }> };

/**
 * جولة 10 R10-1 — تفصيل/تعديل/انتقالات طلب الشراء:
 * • التعديل الكامل على «مسودة» فقط — الانتقالات بمصفوفة مغلقة (PR_TRANSITIONS)
 * • الاعتماد الصريح هو الحدث (قرار المالك) — والتكرار مستحيل بمصفوفة الحالات النهائية
 * • الرفض والإلغاء يطلبان سببًا نصيًا إلزاميًا يُحفظ موثقًا (rejectReason/cancelReason)
 * • «تمت الترسية» لا تُضبط من هنا حصرًا — الترسية (R10-4) هي من يضبطها آليًا
 */

async function loadDetail(id: number) {
  return db.purchaseRequest.findUnique({
    where: { id },
    select: {
      id: true, requestNumber: true, requestDate: true, status: true,
      requesterName: true, contractId: true, notes: true,
      rejectReason: true, cancelReason: true, submittedAt: true, decidedAt: true, createdAt: true,
      contract: { select: { id: true, contractNumber: true } },
      items: {
        select: {
          id: true, itemId: true, qty: true, needDate: true, notes: true, sortOrder: true,
          item: { select: { id: true, name: true, unit: true } },
        },
        orderBy: { sortOrder: "asc" },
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
  if (!row) return jsonError("طلب الشراء غير موجود", 404);
  return ok({ request: row });
}

/** الانتقالات الصريحة + تعديل المسودة — جسم واحد بحقل action أو حقول تعديل مباشرة */
export async function PATCH(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_purchase");
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "purchase", "الشراء");
  if (mg) return mg;
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id) || id <= 0) return jsonError("معرف غير صالح");

  const existing = await db.purchaseRequest.findUnique({
    where: { id },
    select: { id: true, requestNumber: true, status: true },
  });
  if (!existing) return jsonError("طلب الشراء غير موجود", 404);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "";

  // ===== انتقال صريح: تقديم | اعتماد | رفض | إلغاء =====
  if (action) {
    const targetMap: Record<string, string> = {
      "submit": "مقدّم",
      "approve": "معتمد",
      "reject": "مرفوض",
      "cancel": "ملغى",
    };
    const target = targetMap[action];
    if (!target) return jsonError("إجراء غير معروف — الإجراءات: submit/approve/reject/cancel.", 400);
    if (!prTransitionAllowed(existing.status, target)) {
      return jsonError(prTransitionBlockedMessage(existing.status, target), 400);
    }
    // الرفض والإلغاء بسبب إلزامي موثق (R10-1) — والتقديم/الاعتماد بلا سبب
    const reason = cleanPurchaseText(body.reason);
    if ((action === "reject" || action === "cancel") && !reason) {
      return jsonError(PR_REASON_REQUIRED, 400);
    }
    const data: Record<string, unknown> = { status: target };
    if (action === "submit") data.submittedAt = new Date();
    if (action === "approve" || action === "reject") {
      data.decidedAt = new Date();
      data.decidedBy = guard.user.id;
    }
    if (action === "reject") data.rejectReason = reason;
    if (action === "cancel") data.cancelReason = reason;

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.purchaseRequest.update({
        where: { id },
        data,
        select: { id: true, requestNumber: true, status: true },
      });
      await audit(tx, {
        username: guard.user.username,
        action:
          action === "submit" ? "تقديم طلب شراء"
          : action === "approve" ? "اعتماد طلب شراء"
          : action === "reject" ? "رفض طلب شراء"
          : "إلغاء طلب شراء",
        entityType: "purchase_request",
        entityId: row.id,
        entityName: row.requestNumber,
        oldStatus: existing.status,
        newStatus: row.status,
        ...(reason ? { reason } : {}),
      });
      return row;
    });
    return ok({ request: updated });
  }

  // ===== تعديل بيانات المسودة (رأس + أسطر) =====
  if (existing.status !== "مسودة") {
    return jsonError("التعديل متاح على الطلب في حالة «مسودة» فقط — ألغِ وأنشئ طلبًا جديدًا.", 400);
  }

  const requestDate = body.requestDate !== undefined ? cleanPurchaseDate(body.requestDate) : undefined;
  if (body.requestDate !== undefined && String(body.requestDate).trim() && !requestDate) {
    return jsonError("تاريخ الطلب بصيغة YYYY-MM-DD.", 400);
  }
  const requesterName = body.requesterName !== undefined ? cleanPurchaseText(body.requesterName).slice(0, 120) : undefined;
  const notes = body.notes !== undefined ? cleanPurchaseText(body.notes) : undefined;

  const contractId = body.contractId !== undefined ? (Number(body.contractId ?? 0) || 0) : undefined;
  if (contractId !== undefined && contractId > 0) {
    const contract = await db.contract.findUnique({ where: { id: contractId }, select: { id: true, status: true } });
    if (!contract) return jsonError("العقد المرتبط غير موجود.", 400);
    if (contract.status === "ملغى") return jsonError("لا يمكن ربط الطلب بعقد ملغى.", 400);
  }

  let parsed: { itemId: number; qty: number; needDate: string; notes: string }[] | undefined;
  if (body.items !== undefined) {
    const rawItems = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
    parsed = [];
    for (const it of rawItems) {
      const itemId = Number(it?.itemId ?? 0) || 0;
      const qty = Number(it?.qty ?? 0) || 0;
      if (!itemId) return jsonError("كل بند طلب شراء يتطلب صنفًا من المخازن.", 400);
      if (qty <= 0) return jsonError("كمية كل بند يجب أن تكون أكبر من صفر.", 400);
      const needDate = cleanPurchaseDate(it?.needDate);
      if (it?.needDate && String(it.needDate).trim() && !needDate) {
        return jsonError("تاريخ الحاجة بصيغة YYYY-MM-DD أو اتركه فارغًا.", 400);
      }
      parsed.push({ itemId, qty, needDate, notes: cleanPurchaseText(it?.notes).slice(0, 300) });
    }
    if (parsed.length === 0) return jsonError("يجب إضافة بند واحد على الأقل لطلب الشراء.", 400);
    const itemIds = [...new Set(parsed.map((p) => p.itemId))];
    if (itemIds.length !== parsed.length) {
      return jsonError("لا يُكرر الصنف نفسه في بنود الطلب — اجمع الكميات في سطر واحد.", 400);
    }
    const stockItems = await db.stockItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, name: true, active: true } });
    for (const iid of itemIds) {
      const found = stockItems.find((s) => s.id === iid);
      if (!found) return jsonError(`الصنف #${iid} غير موجود.`, 400);
      if (!found.active) return jsonError(`الصنف «${found.name}» غير نشط.`, 400);
    }
  }

  const data: Record<string, unknown> = {};
  if (requestDate !== undefined) data.requestDate = requestDate || new Date().toISOString().slice(0, 10);
  if (requesterName !== undefined) data.requesterName = requesterName;
  if (notes !== undefined) data.notes = notes;
  if (contractId !== undefined) {
    if (contractId > 0) data.contractId = contractId;
    else data.contractId = null;
  }

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.purchaseRequest.update({
      where: { id },
      data,
      select: { id: true, requestNumber: true, status: true },
    });
    if (parsed) {
      await tx.purchaseRequestItem.deleteMany({ where: { requestId: id } });
      await tx.purchaseRequestItem.createMany({
        data: parsed.map((p, i) => ({
          requestId: id,
          itemId: p.itemId,
          qty: p.qty,
          needDate: p.needDate,
          notes: p.notes,
          sortOrder: i,
        })),
      });
    }
    await audit(tx, {
      username: guard.user.username,
      action: "تعديل طلب شراء",
      entityType: "purchase_request",
      entityId: row.id,
      entityName: row.requestNumber,
    });
    return row;
  });
  return ok({ request: updated });
}

/** الحذف على «مسودة» فقط — النهائيات تبقى موثقة في السجل */
export async function DELETE(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_purchase");
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "purchase", "الشراء");
  if (mg) return mg;
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id) || id <= 0) return jsonError("معرف غير صالح");

  const existing = await db.purchaseRequest.findUnique({
    where: { id },
    select: { id: true, requestNumber: true, status: true },
  });
  if (!existing) return jsonError("طلب الشراء غير موجود", 404);
  if (existing.status !== "مسودة") {
    return jsonError("الحذف متاح على الطلب في حالة «مسودة» فقط — استخدم الإلغاء الموثق للحالات الأخرى.", 400);
  }
  await db.$transaction(async (tx) => {
    await tx.purchaseRequestItem.deleteMany({ where: { requestId: id } });
    await tx.purchaseRequest.delete({ where: { id } });
    await audit(tx, {
      username: guard.user.username,
      action: "حذف طلب شراء (مسودة)",
      entityType: "purchase_request",
      entityId: id,
      entityName: existing.requestNumber,
    });
  });
  return ok({ deleted: true });
}
