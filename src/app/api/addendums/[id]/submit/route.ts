import { contractingOperationGuard } from "@/lib/contracting-operation-server";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, authGuard, jsonError, ok } from "@/lib/api-utils";
import { todayStr } from "@/lib/contrack-core";
import { ADDENDUM_STATUS_DRAFT } from "@/lib/addendum-constants";

type P = { params: Promise<{ id: string }> };

/** إرسال الملحق للمراجعة: مسودة ⇒ تحت المراجعة */
export async function POST(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "action_edit_contract");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "write");
  if (entitlement) return entitlement;
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id)) return jsonError("معرف غير صالح");

  const a = await db.addendum.findUnique({ where: { id } });
  if (!a) return jsonError("الملحق غير موجود", 404);
  if (a.status !== ADDENDUM_STATUS_DRAFT) return jsonError("يمكن الإرسال من المسودة فقط");
  if (a.appliedAt) return jsonError("تم تنفيذ هذا الملحق مسبقًا");

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.addendum.update({ where: { id }, data: { status: "تحت المراجعة" } });
    await tx.contractEvent.create({
      data: {
        contractId: a.contractId,
        eventType: "إرسال ملحق للمراجعة",
        description: `${a.addendumNumber} · المسودة ⇒ تحت المراجعة`,
        username: guard.user.username,
      },
    });
    await audit(tx, {
      username: guard.user.username,
      action: "إرسال للمراجعة",
      entityType: "addendum",
      entityId: id,
      entityName: a.addendumNumber,
      oldStatus: ADDENDUM_STATUS_DRAFT,
      newStatus: "تحت المراجعة",
    });
    return row;
  });

  return ok({
    addendum: { id: updated.id, addendumNumber: updated.addendumNumber, status: updated.status },
    submittedAt: todayStr(),
  });
}
