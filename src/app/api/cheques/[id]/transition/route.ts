import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authGuard, moduleGuard, ok } from "@/lib/api-utils";
import { forbidden, hasPermission, isSuperRole } from "@/lib/auth";
import { cancelVoucherTx, voucherCancelBarrier } from "@/lib/voucher-server";
import { ChequeError, applyChequeTransition, markChequeCancelledTx } from "@/lib/cheque-server";
import { CHEQUE_CANCELLED } from "@/lib/cheque-constants";

type P = { params: Promise<{ id: string }> };

/**
 * جولة 12 — 12-1: تطبيق انتقال حالة الشيك من زر اللوحة.
 *  • كل انتقال مالي يرحّل قيده عبر postJournalEntry داخل المعاملة نفسها (cheque-server) —
 *    مرفوض 409 برسالة عربية لأي انتقال خارج الخريطة المغلقة.
 *  • «ملغى» = إلغاء السند المرتبط بالحواجز الكاملة ثم عكس القيود المربوطة وتعليم الشيك —
 *    صلاحيته action_cancel_voucher، وبقية الانتقالات action_add_voucher (مثل إنشاء السند).
 */
export async function POST(req: NextRequest, { params }: P) {
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "accounting", "المحاسبة والخزينة");
  if (mg) return mg;

  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id)) return Response.json({ error: "معرف غير صالح" }, { status: 400 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const to = String(body.to || "").trim();
  if (!to) return Response.json({ error: "حالة الانتقال مطلوبة" }, { status: 400 });

  if (!isSuperRole(guard.user.role)) {
    const perm = to === CHEQUE_CANCELLED ? "action_cancel_voucher" : "action_add_voucher";
    const allowed = await hasPermission(guard.user.id, guard.user.role, perm);
    if (!allowed) return forbidden(to === CHEQUE_CANCELLED ? "إلغاء الشيك للسندات بصلاحية الإلغاء" : "انتقالات الشيك بصلاحية إنشاء السندات");
  }

  try {
    if (to === CHEQUE_CANCELLED) {
      const cheque = await db.cheque.findUnique({
        where: { id },
        select: { voucherId: true, chequeNumber: true },
      });
      if (!cheque) return Response.json({ error: "الشيك غير موجود." }, { status: 404 });
      const reason = String(body.reason || "").trim() || `إلغاء الشيك ${cheque.chequeNumber || String(id)}`;
      const barrier = await voucherCancelBarrier(cheque.voucherId);
      if (barrier) return Response.json({ error: barrier }, { status: 409 });
      const result = await db.$transaction(async (tx) => {
        const cancelled = await cancelVoucherTx(tx, cheque.voucherId, reason, guard.user.username);
        // ضمان تعليم الشيك «ملغى» بعد عكس قيود السند داخل المعاملة نفسها
        await markChequeCancelledTx(tx, cheque.voucherId, reason);
        return cancelled;
      });
      return ok({ cancelled: true, voucherNumber: result.voucherNumber, status: CHEQUE_CANCELLED });
    }

    const result = await applyChequeTransition(
      id,
      {
        to,
        accountId: body.accountId ? Number(body.accountId) : undefined,
        depositAccountId: body.depositAccountId ? Number(body.depositAccountId) : undefined,
        returnFee: body.returnFee !== undefined && body.returnFee !== "" ? Number(body.returnFee) : undefined,
        notes: body.notes !== undefined ? String(body.notes) : undefined,
      },
      guard.user
    );
    return ok(result);
  } catch (e) {
    if (e instanceof ChequeError) {
      return Response.json({ error: e.message }, { status: e.status });
    }
    console.error(e);
    return Response.json({ error: "تعذر تطبيق انتقال الشيك" }, { status: 500 });
  }
}
