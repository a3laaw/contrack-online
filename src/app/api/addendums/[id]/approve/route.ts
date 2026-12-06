import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminGuard, audit, jsonError, ok } from "@/lib/api-utils";
import { AddendumError, approveAddendumTx } from "@/lib/addendum-server";

type P = { params: Promise<{ id: string }> };

/**
 * اعتماد الملحق (مدير فقط) — من مسودة أو تحت المراجعة ⇒ معاملة واحدة apply_parts:
 * إنشاء/حذف البنود والدفعات وفك روابط المراحل + الحارسان الماليان + سقف الخطة
 * ثم status=معتمد + approvedDate + appliedAt + itemsCount + تدقيق وحدث عقد.
 */
export async function POST(req: NextRequest, { params }: P) {
  const guard = await adminGuard(req);
  if ("response" in guard) return guard.response;
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id)) return jsonError("معرف غير صالح");

  try {
    const result = await db.$transaction(async (tx) => {
      // (م4-ب): اعتماد أمر تغيير على عقد موقّع إلكترونيًا يجعل التوقيع السابق غير سارٍ —
      // سطر في سجل العقد موثق بالأمر المسبب، وشارة «يتطلب إعادة توقيع» مشتقة منه بعده.
      const add = await tx.addendum.findUnique({ where: { id }, select: { contractId: true } });
      const res = await approveAddendumTx(tx, id, guard.user.username);
      const signedSig = add
        ? await tx.contractSignature.findFirst({
            where: { contractId: add.contractId, status: "signed", decidedAt: { not: null } },
            orderBy: [{ sentAt: "desc" }, { id: "desc" }],
            select: { id: true },
          })
        : null;
      if (signedSig) {
        await tx.contractEvent.create({
          data: {
            contractId: add!.contractId,
            eventType: "إبطال توقيع",
            description: `التوقيع الإلكتروني السابق أصبح غير سارٍ بسبب اعتماد أمر التغيير ${res.addendumNumber} — يتطلب إعادة توقيع`,
            username: guard.user.username,
          },
        });
      }
      await audit(tx, {
        username: guard.user.username,
        action: "اعتماد",
        entityType: "addendum",
        entityId: id,
        entityName: res.addendumNumber,
        oldStatus: "مسودة",
        newStatus: "معتمد",
      });
      return { ...res, hadSignedSignature: Boolean(signedSig) };
    });
    return ok({
      approved: true,
      hadSignedSignature: result.hadSignedSignature === true,
      addendum: {
        id: result.id,
        addendumNumber: result.addendumNumber,
        status: result.status,
        itemsCount: result.appliedCount,
        clientAdd: result.clientAdd,
        clientDeduct: result.clientDeduct,
        net: result.clientNet,
      },
    });
  } catch (e) {
    if (e instanceof AddendumError) return jsonError(e.message, e.status);
    console.error(e);
    return jsonError("تعذر اعتماد الملحق", 500);
  }
}
