import { hasPermission } from "@/lib/auth";
import { contractingOperationGuard } from "@/lib/contracting-operation-server";
import { NextRequest } from "next/server";
import { db, sysDb } from "@/lib/db";
import { authGuard, jsonError, ok } from "@/lib/api-utils";
import {
  coerceValidityDays,
  deriveSignatureState,
  generateSignatureToken,
  signatureExpiry,
  signatureSentEvent,
  SIGN_PROVIDER,
} from "@/lib/e-sign-core";

type P = { params: Promise<{ id: string }> };

/** شكل رد GET — أحدث سجل + الحالة المشتقة (د3 الأحدث يحكم) */
function shapeLatest(row: {
  id: number;
  status: string;
  sentAt: Date;
  expiresAt: Date;
  decidedAt: Date | null;
  decidedIp: string;
  decidedNote: string;
  sentBy: string;
} | null, now: Date) {
  const state = deriveSignatureState(row, now);
  return {
    state,
    provider: SIGN_PROVIDER,
    latest: row
      ? {
          id: row.id,
          status: row.status,
          sentAt: row.sentAt.toISOString(),
          expiresAt: row.expiresAt.toISOString(),
          decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
          decidedIp: row.decidedIp,
          decidedNote: row.decidedNote,
          sentBy: row.sentBy,
        }
      : null,
  };
}

/**
 * ر6-أ — التوقيع الإلكتروني (docs/e-signature-design.md §1):
 * GET  /api/contracts/[id]/signature — أحدث سجل + الحالة المشتقة (شارة الرأس).
 * POST /api/contracts/[id]/signature — إرسال جديد: يولّد الرمز ويعيده **مرة واحدة
 *      حواريًا حصرًا** (د1 — لا يُخزن إطلاقًا إلا هاشه) — معاملة ذرية: سجل + حدث
 *      ContractEvent حرفي (د5 — أثر موثق لا انقلاب حالة).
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

  const latest = await db.contractSignature.findFirst({
    where: { contractId },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    select: {
      id: true, status: true, sentAt: true, expiresAt: true,
      decidedAt: true, decidedIp: true, decidedNote: true, sentBy: true,
    },
  });

  return ok(shapeLatest(latest, new Date()));
}

export async function POST(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_contracts");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "write");
  if (entitlement) return entitlement;
  if (!(await hasPermission(guard.user.id, guard.user.role, "action_edit_contract"))) return jsonError("لا تملك صلاحية هذا الإجراء.", 403);
  const { id: idStr } = await params;
  const contractId = Number(idStr);
  if (!Number.isFinite(contractId)) return jsonError("معرف غير صالح");

  const contract = await db.contract.findUnique({
    where: { id: contractId },
    select: { id: true, contractNumber: true },
  });
  if (!contract) return jsonError("العقد غير موجود", 404);

  // حارس الشكل — الصلاحية من القائمة المعلنة حصرًا (7/14/30 — خارجها الافتراض بالنواة)
  let body: { days?: unknown } = {};
  try {
    body = (await req.json()) as { days?: unknown };
  } catch {
    // بلا جسم — الافتراض 14
  }
  const days = coerceValidityDays(body?.days);

  const now = new Date();
  const expiresAt = signatureExpiry(days, now);
  // د1 — الرمز الصريح مرة واحدة حواريًا: يُولّد هنا ويُعاد حرفيًا ولا يُخزن إلا هاشه
  const { token, tokenHash } = generateSignatureToken();

  const username = guard.user.username;

  // معاملة ذرية — إنشاء سجل + حدث حرفي (د5)
  await db.$transaction(async (tx) => {
    await tx.contractSignature.create({
      data: {
        contractId,
        tokenHash,
        status: "pending",
        sentAt: now,
        expiresAt,
        sentBy: username,
      },
    });
    await tx.contractEvent.create({
      data: {
        contractId,
        eventType: "توقيع إلكتروني",
        description: signatureSentEvent(username, days),
        username,
      },
    });
  });

  // سطر تدقيق واحد خارج المعاملة — لا يعكس نجاح العملية الأصلية ولا يغلقها
  await sysDb.auditLog
    .create({
      data: {
        username,
        action: "signature_send",
        entityType: "contract",
        entityId: contractId,
        entityName: contract.contractNumber,
        newStatus: "pending",
      },
    })
    .catch(() => undefined);

  return ok({
    ...shapeLatest(
      {
        id: 0,
        status: "pending",
        sentAt: now,
        expiresAt,
        decidedAt: null,
        decidedIp: "",
        decidedNote: "",
        sentBy: username,
      },
      now,
    ),
    // الرمز والرابط — الرد الحواري الوحيد (د1)
    token,
    url: `/sign/${token}`,
  });
}
