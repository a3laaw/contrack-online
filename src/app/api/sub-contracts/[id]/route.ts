import { hasPermission } from "@/lib/auth";
import { contractingOperationGuard } from "@/lib/contracting-operation-server";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit, authGuard, jsonError, ok, parseDay, todayStr } from "@/lib/api-utils";
import { contractCurrentValue, EPS, r3 } from "@/lib/contrack-core";
import { SUBCONTRACT_CANCELLED_DB_STATUSES, SUBCONTRACT_STATUS_CANCELLED } from "@/lib/subcontract-constants";
import {
  CLAIM_BLOCK_STATUSES,
  cancelVoucherTx,
  subPaymentCap,
  computeSubPlan,
} from "@/lib/voucher-server";
import { canTransition, transitionError } from "@/lib/lifecycle-transitions";
import { createEntityBackup } from "@/lib/backup-server";

type P = { params: Promise<{ id: string }> };

/** تفاصيل عقد باطن: البنود + الخطة المحسوبة + paid + cap */
export async function GET(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_subcontractors");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "history");
  if (entitlement) return entitlement;
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id)) return jsonError("معرف غير صالح");

  const sc = await db.subContract.findUnique({
    where: { id },
    include: {
      subcontractor: { select: { id: true, name: true, subCode: true } },
      contract: {
        select: {
          id: true,
          contractNumber: true,
          contractName: true,
          status: true,
          customer: { select: { id: true, name: true } },
        },
      },
      items: { include: { boqItem: { select: { id: true, description: true, unit: true } } }, orderBy: { id: "asc" } },
    },
  });
  if (!sc) return jsonError("عقد الباطن غير موجود", 404);

  const paidAgg = await db.voucher.aggregate({
    where: { subContractId: sc.id, vtype: "payment", cancelled: false, allocation: "" },
    _sum: { amount: true },
  });
  const paid = r3(Number(paidAgg._sum.amount || 0));
  const cap = await subPaymentCap(db, { contractId: sc.contractId, subcontractorId: sc.subcontractorId });
  const plan = await computeSubPlan(sc.id);

  return ok({
    // «item» مرآة التوافق — نافذة التفاصيل تقرأ detail.item (نفس الكائن)
    item: {
      id: sc.id,
      subcontractorId: sc.subcontractorId,
      subcontractor: sc.subcontractor,
      contract: { id: sc.contract.id, contractNumber: sc.contract.contractNumber, contractName: sc.contract.contractName, status: sc.contract.status },
      contractId: sc.contractId,
      subcontractorName: sc.subcontractor.name,
      subCode: sc.subcontractor.subCode,
      contractNumber: sc.contract.contractNumber,
      contractName: sc.contract.contractName,
      customerName: sc.contract.customer.name,
      amount: Number(sc.amount),
      startDate: sc.startDate,
      endDate: sc.endDate,
      status: sc.status,
      description: sc.description,
      cancelReason: sc.cancelReason,
      cancelledAt: sc.cancelledAt,
      // (إصلاح عطل M5-ب) الماليات على كائن item نفسها — بطاقات «المدفوع» و«سقف الصرف المتبقي»
      // ومنتقي السند تقرأها من item (كانت خارج الاستجابة فتظهر 0.000)
      paid,
      remaining: r3(Number(sc.amount) - paid),
      capRemaining: cap.remaining,
      capPaid: cap.paid,
      capTotal: cap.total,
    },
    subContract: {
      id: sc.id,
      subcontractorId: sc.subcontractorId,
      subcontractorName: sc.subcontractor.name,
      subCode: sc.subcontractor.subCode,
      contractId: sc.contractId,
      contractNumber: sc.contract.contractNumber,
      contractName: sc.contract.contractName,
      customerName: sc.contract.customer.name,
      amount: Number(sc.amount),
      startDate: sc.startDate,
      endDate: sc.endDate,
      status: sc.status,
      description: sc.description,
      cancelReason: sc.cancelReason,
      cancelledAt: sc.cancelledAt,
    },
    items: sc.items.map((it) => ({
      id: it.id,
      boqItemId: it.boqItemId,
      description: it.boqItem?.description || "",
      unit: it.boqItem?.unit || "",
      qty: Number(it.qty),
      unitPrice: Number(it.unitPrice),
      amount: Number(it.amount),
      sourceKind: it.sourceKind,
    })),
    paid,
    remaining: r3(Number(sc.amount) - paid),
    cap,
    plan: plan
      ? { lines: plan.lines, paid: plan.paid, planTotal: plan.planTotal, capRemaining: plan.capRemaining, gateEnabled: plan.gateEnabled }
      : null,
  });
}

/** تعديل عقد باطن: amount/startDate/endDate/description/status */
export async function PATCH(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_subcontractors");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "write");
  if (entitlement) return entitlement;
  if (!(await hasPermission(guard.user.id, guard.user.role, "action_edit_contract"))) return jsonError("لا تملك صلاحية هذا الإجراء.", 403);
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id)) return jsonError("معرف غير صالح");

  const sc = await db.subContract.findUnique({ where: { id } });
  if (!sc) return jsonError("عقد الباطن غير موجود", 404);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const data: Prisma.SubContractUpdateInput = {};
  let newAmount: number | null = null;
  if (body.amount !== undefined) {
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || !(amount > 0)) return jsonError("قيمة عقد الباطن يجب أن تكون أكبر من صفر");
    newAmount = amount;
    data.amount = amount;
  }

  // (جولة 5 — P0-8) تحذير التجاوز عند تعديل القيمة — نفس منطق الإنشاء: رفض 422
  // بلا «سبب التجاوز»، وتمر مع تسجيل السبب بالتدقيق.
  let subOverReason = "";
  if (newAmount != null) {
    const contract = await db.contract.findUnique({ where: { id: sc.contractId }, select: { amount: true } });
    if (contract) {
      const mainAddendums = await db.addendum.findMany({
        where: { contractId: sc.contractId, status: "معتمد" },
        select: { amountAdd: true, amountDeduct: true },
      });
      const mainValue = contractCurrentValue(
        r3(Number(contract.amount)),
        mainAddendums.map((a) => ({ status: "معتمد", amountAdd: Number(a.amountAdd), amountDeduct: Number(a.amountDeduct) }))
      );
      const othersAgg = await db.subContract.aggregate({
        where: { contractId: sc.contractId, status: { notIn: SUBCONTRACT_CANCELLED_DB_STATUSES }, id: { not: id } },
        _sum: { amount: true },
      });
      const subsTotalWithNew = r3(Number(othersAgg._sum.amount || 0) + newAmount);
      if (subsTotalWithNew > r3(mainValue + EPS)) {
        subOverReason = String(body.overrideReason || "").trim();
        if (!subOverReason) {
          return NextResponse.json(
            {
              error: `إجمالي عقود الباطن (${subsTotalWithNew} د.ك) يتجاوز قيمة العقد الرئيسي الحالية (${r3(mainValue)} د.ك) — أكمل «سبب التجاوز» للمتابعة`,
              overContract: true,
              mainValue: r3(mainValue),
              subsTotal: subsTotalWithNew,
              excess: r3(subsTotalWithNew - mainValue),
            },
            { status: 422 }
          );
        }
      }
    }
  }
  if (body.startDate !== undefined) data.startDate = parseDay(body.startDate);
  if (body.endDate !== undefined) data.endDate = parseDay(body.endDate);
  if (body.description !== undefined) data.description = String(body.description || "");
  if (body.status !== undefined) {
    const status = String(body.status || "");
    if (!["نشط", "متوقف", "منتهي", SUBCONTRACT_STATUS_CANCELLED].includes(status)) return jsonError("حالة عقد الباطن غير صالحة (نشط/متوقف/منتهي/ملغى)");
    // G7 — حرس الانتقالات الموحدة (المكتبي TRANSITIONS)
    if (!canTransition("sub_contract", sc.status, status)) {
      return jsonError(transitionError("sub_contract", sc.status, status));
    }
    if (status === SUBCONTRACT_STATUS_CANCELLED) {
      const reason = String(body.cancelReason || body.reason || "").trim();
      if (!reason) return jsonError("سبب الإلغاء مطلوب — استخدم الحذف الموثق بوضع contract");
      data.status = status;
      data.cancelReason = reason;
      data.cancelledAt = todayStr();
    } else {
      data.status = status;
      if (sc.status === SUBCONTRACT_STATUS_CANCELLED) {
        data.cancelReason = "";
        data.cancelledAt = "";
      }
    }
  }
  if (body.cancelCloseAmount !== undefined) {
    const close = Number(body.cancelCloseAmount);
    if (!Number.isFinite(close) || close < 0) return jsonError("مبلغ إقفال الإلغاء يجب أن يكون صفرًا أو موجبًا");
    data.cancelCloseAmount = close;
  }

  await db.$transaction(async (tx) => {
    // G7 — نسخة احتياطية كاملة قبل الإلغاء (المكتبي _create_backup)
    if (String(data.status || "") === SUBCONTRACT_STATUS_CANCELLED) {
      await createEntityBackup(tx, "sub_contract", id, guard.user.username);
    }
    await tx.subContract.update({ where: { id }, data });
    if (Object.keys(data).length > 0) {
      await tx.contractEvent.create({
        data: {
          contractId: sc.contractId,
          eventType: "تعديل عقد باطن",
          description: `تعديل عقد الباطن رقم ${id} للمقاول — ${Object.keys(data).join("، ")}`,
          username: guard.user.username,
        },
      });
      await audit(tx, {
        username: guard.user.username,
        action: "تعديل",
        entityType: "sub_contract",
        entityId: id,
        entityName: `باطن ${id}`,
      });
      // (جولة 5 — P0-8) تجاوز قيمة الباطن للرئيسي بعد التعديل — سبب مسجل بالتدقيق
      if (subOverReason) {
        await audit(tx, {
          username: guard.user.username,
          action: "تجاوز قيمة العقد",
          entityType: "sub_contract",
          entityId: id,
          entityName: `باطن ${id}`,
          reason: subOverReason,
        });
      }
    }
  });
  return ok({ updated: true });
}

/**
 * حذف موثق لعقد الباطن (الإلغاء):
 * body {mode: 'contract' (افتراضي) | 'vouchers', reason, cancelCloseAmount?}
 * contract: إلغاء عقد الباطن — يُرفض مع سندات صرف سارية أو مطالبات سارية.
 * vouchers: إلغاء سنداته فقط.
 * الحذف الفعلي حكر على المطور (purge لاحقًا).
 */
export async function DELETE(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "action_cancel_contract");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "write");
  if (entitlement) return entitlement;
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id)) return jsonError("معرف غير صالح");

  const sc = await db.subContract.findUnique({
    where: { id },
    include: { contract: { select: { id: true, contractNumber: true } } },
  });
  if (!sc) return jsonError("عقد الباطن غير موجود", 404);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const mode = String(body.mode || "contract");
  const reason = String(body.reason || "").trim();

  if (mode === "vouchers") {
    // إلغاء سندات الصرف السارية لهذا عقد الباطن فقط
    if (!reason) return jsonError("سبب الإلغاء مطلوب");
    const activeVouchers = await db.voucher.findMany({
      where: { subContractId: id, vtype: "payment", cancelled: false },
      select: { id: true, voucherNumber: true },
      orderBy: { id: "asc" },
    });
    // حاجز المطالبات السارية على عقد العميل الأب
    const claims = await db.claim.findMany({
      where: { contractId: sc.contractId, status: { notIn: CLAIM_BLOCK_STATUSES } },
      select: { claimNumber: true },
      take: 6,
    });
    if (claims.length > 0) {
      return jsonError(`توجد مطالبات مالية سارية (${claims.map((c) => c.claimNumber).join("، ")}) — لا يمكن إلغاء السندات`);
    }
    const cancelled: string[] = [];
    for (const v of activeVouchers) {
      await db.$transaction(async (tx) => {
        await cancelVoucherTx(tx, v.id, reason, guard.user.username, { childReason: "إلغاء مع عقد الباطن" });
      });
      cancelled.push(v.voucherNumber);
    }
    return ok({ mode, cancelledVouchers: cancelled, count: cancelled.length });
  }

  if (mode === "contract") {
    // حاجز: سندات صرف سارية
    const activeVouchers = await db.voucher.count({
      where: { subContractId: id, vtype: "payment", cancelled: false },
    });
    if (activeVouchers > 0) return jsonError("لا يمكن إلغاء عقد باطن عليه سندات صرف سارية — ألغِ السندات أولًا (mode=vouchers)");
    // حاجز: مطالبات سارية
    const claims = await db.claim.findMany({
      where: { subContractId: id, status: { notIn: CLAIM_BLOCK_STATUSES } },
      select: { claimNumber: true },
      take: 6,
    });
    if (claims.length > 0) {
      return jsonError(`لا يمكن إلغاء عقد باطن عليه مطالبات مالية سارية (${claims.map((c) => c.claimNumber).join("، ")})`);
    }
    if (!reason) return jsonError("سبب إلغاء عقد الباطن مطلوب");
    let cancelCloseAmount: number | null = null;
    if (body.cancelCloseAmount !== undefined && body.cancelCloseAmount !== null && body.cancelCloseAmount !== "") {
      const close = Number(body.cancelCloseAmount);
      if (!Number.isFinite(close) || close < 0) return jsonError("مبلغ إقفال الإلغاء يجب أن يكون صفرًا أو موجبًا");
      cancelCloseAmount = close;
    }

    await db.$transaction(async (tx) => {
      await tx.subContract.update({
        where: { id },
        data: {
          status: SUBCONTRACT_STATUS_CANCELLED,
          cancelReason: reason,
          cancelledAt: todayStr(),
          ...(cancelCloseAmount !== null ? { cancelCloseAmount } : {}),
        },
      });
      await tx.contractEvent.create({
        data: {
          contractId: sc.contractId,
          eventType: "إلغاء عقد باطن",
          description: `أُلغي عقد الباطن رقم ${id} — السبب: ${reason}`,
          username: guard.user.username,
        },
      });
      await audit(tx, {
        username: guard.user.username,
        action: "إلغاء",
        entityType: "sub_contract",
        entityId: id,
        entityName: `باطن ${id} — ${sc.contract.contractNumber}`,
        reason,
      });
    });
    return ok({ mode, cancelled: true, subContractId: id });
  }

  return jsonError("mode غير صالح (contract|vouchers)");
}
