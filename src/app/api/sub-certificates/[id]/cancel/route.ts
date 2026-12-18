import { hasPermission } from "@/lib/auth";
import { contractingOperationGuard } from "@/lib/contracting-operation-server";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, authGuard, jsonError, ok } from "@/lib/api-utils";
import {
  canSubCertCancel,
  subCertCancelGuard,
  SUBCERT_APPROVED,
  SUBCERT_CANCELLED,
  SUBCERT_PAID,
} from "@/lib/phase-a-core";
import { loadSubActivePayments, reverseSubCertApprovalEntry } from "@/lib/sub-certificate-server";
import { DomainError, splitWriteError } from "@/lib/domain-errors";

type P = { params: Promise<{ id: string }> };

/**
 * إلغاء المستخلص بسبب — من الثلاثة الأولى حصرًا (المدفوع يُعالج عبر إلغاء سند صرفه).
 *
 * جولة 7 — F-2: قبل إلغاء «معتمد» يُحسب أثر الإلغاء على رصيد مستحقات المقاول (2121):
 * إلغاء المعتمد يعكس قيد الاستحقاق بالكامل — فإن بقيت سندات صرف سارية على عقد الباطن
 * (مدين 2121) دون مستخلصات معتمدة/مدفوعة أخرى أو دفعة مقدمة تسددها، صار رصيد
 * المقاول مدينة بلا استحقاق (دليل حي: SUBIPC-0002 أُلغيت بعد PV-0011 بـ300).
 *  • الرفض: 400 برسالة تذكر أرقام السندات ومبلغ المدين بعد الإلغاء (DomainError).
 *  • التجاوز الواعي: allowAdvance:true + سبب إلزامي — يمر ويُسجل في التدقيق بأرقام السندات.
 * الحساب كله داخل المعاملة (SELECT ثم كتابة بنفس tx) — فشل الحارس يتراجع كليًا.
 */
export async function POST(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_contracts");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "write");
  if (entitlement) return entitlement;
  if (!(await hasPermission(guard.user.id, guard.user.role, "action_cancel_contract"))) return jsonError("لا تملك صلاحية هذا الإجراء.", 403);
  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isFinite(id)) return jsonError("معرف غير صالح");

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const reason = String(body.reason || "").trim();
  if (!reason) return jsonError("سبب الإلغاء مطلوب");
  const allowAdvance = body.allowAdvance === true;
  // (جولة 8 — F-2b) التجاوز الواعي للأدمن/المطور حصرًا — الحارس نفسه لا يتغير
  if (allowAdvance && guard.user.role !== "admin" && guard.user.role !== "developer") {
    return jsonError("تجاوز حارس المستحقات (اعتبار السندات دفعةً مقدمة) للأدمن حصرًا", 403);
  }

  const cert = await db.subCertificate.findUnique({ where: { id } });
  if (!cert) return jsonError("المستخلص غير موجود", 404);
  if (!canSubCertCancel(cert.status)) {
    return jsonError(
      cert.status === "مدفوع"
        ? "المستخلص مدفوع — ألغِ سند الصرف ويعود تلقائيًا إلى «معتمد»"
        : `المستخلص بحالة «${cert.status}» — لا إلغاء`
    );
  }

  try {
    const result = await db.$transaction(async (tx) => {
      // (F-2) حارس المستحقات — للمعتمد المرتبط بعقد باطن حصرًا (المسودة/المقدم بلا استحقاق)
      let overrideNote = "";
      if (cert.status === SUBCERT_APPROVED && cert.subContractId) {
        const sc = await tx.subContract.findUnique({
          where: { id: cert.subContractId },
          select: { id: true, subcontractorId: true, contractId: true, advanceAmount: true },
        });
        if (sc) {
          const payments = await loadSubActivePayments(tx, sc);
          const otherAgg = await tx.subCertificate.aggregate({
            where: {
              subContractId: cert.subContractId,
              id: { not: cert.id },
              status: { in: [SUBCERT_APPROVED, SUBCERT_PAID] },
            },
            _sum: { netAmount: true },
          });
          const check = subCertCancelGuard({
            certStatus: cert.status,
            payments: payments.map((p) => ({ voucherNumber: p.voucherNumber, amount: p.amount })),
            otherApprovedNet: Number(otherAgg._sum.netAmount ?? 0),
            advanceAmount: Number(sc.advanceAmount ?? 0),
          });
          if (!check.ok) {
            if (!allowAdvance) throw new DomainError(check.error);
            overrideNote =
              `تجاوز حارس المستحقات (allowAdvance) — السندات اعتُبرت دفعةً مقدمة: ` +
              payments.map((p) => `${p.voucherNumber} (${p.amount} د.ك)`).join("، ");
          }
        }
      }

      // عكس قيد الاعتماد إن وُجد (المعتمد حصرًا) — فشل العكس يتراجع كليًا
      const reversedEntryId = await reverseSubCertApprovalEntry(tx, id, reason, guard.user.username);
      await tx.subCertificate.update({
        where: { id },
        data: { status: SUBCERT_CANCELLED, cancelReason: reason },
      });
      await audit(tx, {
        username: guard.user.username,
        action: "إلغاء",
        entityType: "subCertificate",
        entityId: id,
        entityName: cert.certNumber,
        oldStatus: cert.status,
        newStatus: SUBCERT_CANCELLED,
        reason: overrideNote ? `${reason} — ${overrideNote}` : reason,
      });
      return { reversedEntryId, overrideUsed: Boolean(overrideNote) };
    });
    return ok({ status: SUBCERT_CANCELLED, ...(result.overrideUsed ? { allowAdvance: true } : {}) });
  } catch (e) {
    const split = splitWriteError("sub-cert-cancel", e);
    return jsonError(split.message, split.status);
  }
}
