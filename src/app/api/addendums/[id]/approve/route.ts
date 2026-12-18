import { contractingOperationGuard } from "@/lib/contracting-operation-server";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminGuard, audit, jsonError, ok } from "@/lib/api-utils";
import { AddendumError, approveAddendumTx } from "@/lib/addendum-server";
import { contractCurrentValue, r3 } from "@/lib/contrack-core";

type P = { params: Promise<{ id: string }> };

/**
 * اعتماد الملحق (مدير فقط) — من مسودة أو تحت المراجعة ⇒ معاملة واحدة apply_parts:
 * إنشاء/حذف البنود والدفعات وفك روابط المراحل + الحارسان الماليان + سقف الخطة
 * ثم status=معتمد + approvedDate + appliedAt + itemsCount + تدقيق وحدث عقد.
 */
export async function POST(req: NextRequest, { params }: P) {
  const guard = await adminGuard(req);
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "write");
  if (entitlement) return entitlement;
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
      return { ...res, hadSignedSignature: Boolean(signedSig), contractId: add?.contractId ?? null };
    });
    // (جولة 5 — P1-9) حساب فرق خطة الدفعات بعد الاعتماد — خارج المعاملة (قراءة فقط):
    // القيمة الحالية بعد الاعتماد (الملحق أصبح معتمدًا فيدخل في الحساب) مقابل مجموع الخطة
    let planGapInfo = { gap: 0, planTotal: 0, newValueAfter: 0 };
    if (result.clientNet > 0) {
      const cid = result.contractId ?? 0;
      if (cid) {
        const [contractRow, addRows, planAgg] = await Promise.all([
          db.contract.findUnique({ where: { id: cid }, select: { amount: true } }),
          db.addendum.findMany({ where: { contractId: cid, status: "معتمد" }, select: { amountAdd: true, amountDeduct: true } }),
          db.paymentPlanItem.aggregate({ where: { contractId: cid }, _sum: { amount: true } }),
        ]);
        if (contractRow) {
          const valueAfter = contractCurrentValue(
            r3(Number(contractRow.amount)),
            addRows.map((a) => ({ status: "معتمد", amountAdd: Number(a.amountAdd), amountDeduct: Number(a.amountDeduct) }))
          );
          const planTotal = r3(Number(planAgg._sum.amount || 0));
          planGapInfo = { gap: r3(Math.max(0, valueAfter - planTotal)), planTotal, newValueAfter: valueAfter };
        }
      }
    }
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
      // (جولة 5 — P1-9) فرق خطة الدفعات بعد أمر تغييري يرفع القيمة: خطة العميل
      // بقيت على القديم (دليل حي CON-0003: قيمة 25,500 وخطة 25,000 بلا تنبيه) —
      // الفرق يعود للواجهة للتنبيه الإلزامي وإتاحة توزيعه على دفعة قائمة أو جديدة.
      planGap: planGapInfo.gap,
      planTotal: planGapInfo.planTotal,
      newValueAfter: planGapInfo.newValueAfter,
    });
  } catch (e) {
    if (e instanceof AddendumError) return jsonError(e.message, e.status);
    console.error(e);
    return jsonError("تعذر اعتماد الملحق", 500);
  }
}
