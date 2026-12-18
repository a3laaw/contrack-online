import { contractingOperationGuard } from "@/lib/contracting-operation-server";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authGuard, jsonError, ok } from "@/lib/api-utils";

type P = { params: Promise<{ id: string }> };

/**
 * ر6-أ — سجل التوقيعات (docs/e-signature-design.md §1):
 * GET /api/contracts/[id]/signatures — قائمة الإرسالات والقرارات **الأحدث أولاً**
 * (د3 — السوابق أثر تاريخي يبقى: كل إرسال جديد لا يمحو ما قبله) — قراءة حصراً
 * بحرس screen_contracts — حد عرض 20 دفاعي (الصفحة تقتصر على الأحدث بالواجهة).
 * (م4-ب/ج — الجولة الثانية): needsResign — أمر تغيير معتمد بعد التوقيع يجعل
 * التوقيع السابق غير سارٍ ⇒ الحالة المشتقة «يتطلب إعادة توقيع» — وحقول هوية
 * الموقّع (الاسم + الصورة المرسومة + بصمة المتصفح) تعود مع كل سجل.
 */
export async function GET(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_contracts");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "history");
  if (entitlement) return entitlement;
  const { id: idStr } = await params;
  const contractId = Number(idStr);
  if (!Number.isFinite(contractId)) return jsonError("معرف غير صالح");

  const contract = await db.contract.findUnique({ where: { id: contractId }, select: { id: true } });
  if (!contract) return jsonError("العقد غير موجود", 404);

  const rows = await db.contractSignature.findMany({
    where: { contractId },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    take: 20,
    select: {
      id: true, status: true, sentAt: true, expiresAt: true,
      decidedAt: true, decidedIp: true, decidedNote: true, sentBy: true,
      signerName: true, signatureImage: true, signerUa: true,
    },
  });

  // (م4-ب) needsResign — أحدث توقيع معتمد سبقه اعتماد ملحق/أمر تغيير بعده:
  // نحكم من أحداث العقد (اعتماد ملحق) الأحدث زمنيًا من قرار التوقيع الموقّع —
  // أدق من تاريخ الملحق النصي (يحسم الوقت الفعلي للاعتماد حتى بنفس اليوم).
  const latestSigned = rows.find((r) => r.status === "signed" && r.decidedAt);
  let needsResign = false;
  if (latestSigned?.decidedAt) {
    const approvingEvent = await db.contractEvent.findFirst({
      where: { contractId, eventType: { startsWith: "اعتماد" }, eventTime: { gt: latestSigned.decidedAt } },
      select: { id: true, description: true },
      orderBy: { eventTime: "desc" },
    });
    if (approvingEvent) needsResign = true;
  }

  return ok({
    needsResign,
    items: rows.map((r) => ({
      id: r.id,
      status: r.status,
      sentAt: r.sentAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      decidedIp: r.decidedIp,
      decidedNote: r.decidedNote,
      sentBy: r.sentBy,
      signerName: r.signerName,
      signatureImage: r.signatureImage,
      signerUa: r.signerUa,
    })),
  });
}
