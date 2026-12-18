import { contractingOperationGuard } from "@/lib/contracting-operation-server";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authGuard, jsonError, ok, parseDay } from "@/lib/api-utils";
import { EPS, PLAN_TRIGGER_KINDS, r3 } from "@/lib/contrack-core";
import { loadContractCore, triggerStageStartPayments } from "@/lib/contrack-server";
import { resolveRefItemIds } from "@/lib/ref-lists-shared";

type P = { params: Promise<{ id: string; lineId: string }> };

/** تعديل دفعة (amount/تاريخ/عنوان/مرحلة) مع نفس سقف مجموع الخطة */
export async function PATCH(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "action_edit_payment");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "write");
  if (entitlement) return entitlement;
  const { id: idStr, lineId: lineIdStr } = await params;
  const contractId = Number(idStr);
  const lineId = Number(lineIdStr);
  if (!Number.isFinite(contractId) || !Number.isFinite(lineId)) return jsonError("معرف غير صالح");

  const core = await loadContractCore(contractId);
  if (!core) return jsonError("العقد غير موجود", 404);
  const line = await db.paymentPlanItem.findUnique({ where: { id: lineId } });
  if (!line || line.contractId !== contractId) return jsonError("الدفعة غير موجودة", 404);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const data: Record<string, unknown> = {};
  let newAmount = Number(line.amount);

  if (body.title !== undefined) {
    const title = String(body.title).trim();
    if (!title) return jsonError("عنوان الدفعة مطلوب");
    data.title = title;
  }
  if (body.amount !== undefined) {
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || !(amount > 0)) return jsonError("قيمة الدفعة يجب أن تكون أكبر من صفر");
    data.amount = amount;
    newAmount = amount;
  }
  if (body.dueDate !== undefined) {
    const d = parseDay(body.dueDate);
    if (!d) return jsonError("تاريخ استحقاق غير صالح");
    data.dueDate = d;
  }
  if (body.notes !== undefined) data.notes = String(body.notes || "");
  // المرحلة الفعّالة بعد التعديل (الجديدة إن وُجدت وإلا الحالية)
  let effectiveStageId = line.stageId;
  let stageRow: { id: number; startDate: string; name: string } | null = null;
  if (body.stageId !== undefined) {
    if (body.stageId === null || body.stageId === "") {
      data.stageId = null;
      effectiveStageId = null;
      stageRow = null;
    } else {
      const sid = Number(body.stageId);
      const st = await db.contractStage.findUnique({ where: { id: sid }, select: { id: true, contractId: true, startDate: true, name: true } });
      if (!st || st.contractId !== contractId) return jsonError("المرحلة غير موجودة في هذا العقد");
      data.stageId = sid;
      effectiveStageId = sid;
      stageRow = st;
    }
  } else if (line.stageId != null) {
    stageRow = await db.contractStage.findUnique({ where: { id: line.stageId }, select: { id: true, startDate: true, name: true } });
  }

  // شرط الاستحقاق — طلب المالك: «عند البدا، عند الانتهاء وهكذا» (زر ربط الدفعة بالمرحلة)
  // بلا مرحلة ⇒ بتاريخ · مع مرحلة بلا شرط ⇒ عند الإنجاز (توافق القديم "")
  if (body.triggerKind !== undefined) {
    const kind = String(body.triggerKind ?? "");
    if (!["", ...PLAN_TRIGGER_KINDS].includes(kind)) return jsonError("شرط استحقاق غير معروف");
    if (!effectiveStageId) {
      if (kind === "stage_start" || kind === "stage_end") {
        return jsonError("شرط «عند البداية / عند الإنجاز» يتطلب ربط الدفعة بمرحلة أولًا");
      }
      data.triggerKind = kind || "date";
    } else {
      data.triggerKind = kind || "stage_end";
    }
  } else if (body.stageId !== undefined) {
    // ربط جديد بمرحلة دون تحديد شرط ⇒ نفس سلوك السطر القديم: "" يبقى "" (عند الإنجاز)
    if (!data.triggerKind && effectiveStageId && (line.triggerKind === "date")) {
      data.triggerKind = "stage_end";
    }
  }

  // ربط القوائم المرجعية — استبدال كامل لارتباطات السطر (تمرير [] لفك كل الروابط)
  let refItemIds: number[] | null = null;
  if (body.refItemIds !== undefined) {
    const resolved = await resolveRefItemIds(body.refItemIds);
    if (typeof resolved === "string") return jsonError(resolved);
    refItemIds = resolved;
  }

  // السقف بعد استثناء الدفعة نفسها
  const agg = await db.paymentPlanItem.aggregate({
    where: { contractId, id: { not: lineId } },
    _sum: { amount: true },
  });
  const othersSum = Number(agg._sum.amount || 0);
  if (r3(othersSum + newAmount) > r3(core.current + EPS)) {
    return jsonError("مجموع الدفعات يتجاوز القيمة الحالية");
  }

  await db.$transaction(async (tx) => {
    await tx.paymentPlanItem.update({ where: { id: lineId }, data });
    // شرط «عند البداية» على مرحلة بدأت أصلًا وبعدّاد استحقاق فارغ ⇒ استحقاق فوري
    const finalKind = (data.triggerKind as string | undefined) ?? line.triggerKind;
    if (
      finalKind === "stage_start" &&
      effectiveStageId != null &&
      stageRow?.startDate &&
      (body.triggerKind !== undefined ? line.triggeredAt === "" : true)
    ) {
      await triggerStageStartPayments(contractId, stageRow.id, stageRow.startDate, tx);
    }
    if (refItemIds !== null) {
      await tx.refItemPayment.deleteMany({ where: { paymentId: lineId } });
      if (refItemIds.length > 0) {
        await tx.refItemPayment.createMany({
          data: refItemIds.map((itemId) => ({ itemId, paymentId: lineId })),
        });
      }
    }
    const kindLabel =
      (data.triggerKind ?? line.triggerKind) === "stage_start"
        ? "عند البداية"
        : (data.triggerKind ?? line.triggerKind) === "date"
          ? "بتاريخ الاستحقاق"
          : "عند الإنجاز";
    await tx.contractEvent.create({
      data: {
        contractId,
        eventType: "تعديل دفعة",
        description:
          `تعديل دفعة «${data.title ?? line.title}» إلى ${newAmount}` +
          (body.stageId !== undefined || body.triggerKind !== undefined
            ? ` — الربط: ${effectiveStageId != null ? `مرحلة «${stageRow?.name ?? ""}» بشرط ${kindLabel}` : "بلا مرحلة (بتاريخ)"}`
            : "") +
          (refItemIds !== null ? ` — الربط المرجعي: ${refItemIds.length} بند` : ""),
        username: guard.user.username,
      },
    });
  });
  return ok({ message: "تم تعديل الدفعة", refItemIds: refItemIds ?? undefined });
}

/** حذف دفعة — ممنوع إن كانت مغطاة بروابط صريحة أو مرتبطة بمطالبة */
export async function DELETE(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "action_edit_payment");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "write");
  if (entitlement) return entitlement;
  const { id: idStr, lineId: lineIdStr } = await params;
  const contractId = Number(idStr);
  const lineId = Number(lineIdStr);
  if (!Number.isFinite(contractId) || !Number.isFinite(lineId)) return jsonError("معرف غير صالح");

  const line = await db.paymentPlanItem.findUnique({ where: { id: lineId } });
  if (!line || line.contractId !== contractId) return jsonError("الدفعة غير موجودة", 404);

  const link = await db.voucherPaymentLink.findFirst({
    where: { lineId, kind: "receipt" },
    select: { id: true },
  });
  if (link) return jsonError("لا يمكن حذف دفعة مرتبطة بسند قبض");

  const claim = await db.claim.findFirst({ where: { custLineId: lineId }, select: { id: true } });
  if (claim) return jsonError("لا يمكن حذف دفعة مرتبطة بمطالبة");

  await db.$transaction(async (tx) => {
    await tx.paymentPlanItem.delete({ where: { id: lineId } });
    await tx.contractEvent.create({
      data: {
        contractId,
        eventType: "حذف دفعة",
        description: `حُذفت دفعة «${line.title}» بمبلغ ${Number(line.amount)}`,
        username: guard.user.username,
      },
    });
  });
  return ok({ message: "تم حذف الدفعة" });
}
