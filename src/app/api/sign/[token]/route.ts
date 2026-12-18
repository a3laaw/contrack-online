import { NextRequest, NextResponse } from "next/server";
import { allowsContractingLinkOperation } from "@/lib/contracting-operation-server";
import { db } from "@/lib/db";
import {
  canDecide,
  deriveSignatureState,
  hashSignatureToken,
  signatureApprovedEvent,
  signatureRejectedEvent,
  signViewForPublic,
  validateDecision,
} from "@/lib/e-sign-core";
import {
  signatureClientIp,
  signatureIpFailsStore,
  signaturePublicHeaders,
  signatureTokenHitsStore,
  verifySignatureRequest,
} from "@/lib/sign-server";

export const runtime = "nodejs";

type P = { params: Promise<{ token: string }> };

// د6 — نسخة المسار الخاصة بحدود النافذة (القرار POST يستهلك ميزانيته فلا يغلق العرض GET ولا العكس)
const viewTokenHits = signatureTokenHitsStore();
const viewIpFails = signatureIpFailsStore();
const decideTokenHits = signatureTokenHitsStore();
const decideIpFails = signatureIpFailsStore();

/**
 * ر6-أ — المسار العام للتوقيع (docs/e-signature-design.md §1) — **بلا authGuard
 * إطلاقًا** — الرمز 256-bit هو الهوية والأنبوب الموحد verifySignatureRequest
 * (الترتيب الحرفي لأنبوب البوابة ر5) يفحص بالترتيب نفسه للرفض العام الموحد.
 *
 * GET  /api/sign/[token] — العرض الآمن: الحقول المعلنة حصرًا (signViewForPublic)
 *      + الحالة المشتقة (awaiting بطاقة القرار · signed/rejected شاشة تأكيد ·
 *      expired رسالة انتهاء واضحة — لا 404 صامت لمن انتهت صلاحيته).
 * POST /api/sign/[token] — القرار النهائي: approve/reject (قائمة مغلقة — الرفض
 *      بلا سبب مرفوض بالنواة) — canDecide: pending ساري حصرًا — لا قرار ثانٍ —
 *      معاملة ذرية: القرار + حدث ContractEvent حرفي (د5).
 */
export async function GET(req: NextRequest, { params }: P) {
  const { token: rawToken } = await params;
  const verified = await verifySignatureRequest(req, rawToken, viewTokenHits, viewIpFails);
  if (!verified.ok) return verified.response;
  if (!(await allowsContractingLinkOperation(verified.row.companyId))) {
    return NextResponse.json({ error: "هذا الرابط مغلق." }, { status: 403, headers: signaturePublicHeaders() });
  }
  const { contractId } = verified.row;

  const fc = db;
  const contract = await fc.contract.findUnique({
    where: { id: contractId },
    select: {
      contractNumber: true,
      contractName: true,
      contractType: true,
      amount: true,
      description: true,
      contractDate: true,
      startDate: true,
      endDate: true,
      customer: { select: { name: true } },
      status: true,
    },
  });
  if (!contract) {
    // العقد حُذف (Cascade يسقط السجل معه نظريًا) — الرفض العام الموحد
    return NextResponse.json({ error: "الرابط غير صالح." }, { status: 404, headers: signaturePublicHeaders() });
  }

  const sig = await fc.contractSignature.findUnique({
    where: { tokenHash: hashSignatureToken(rawToken) },
    select: { status: true, sentAt: true, expiresAt: true, decidedAt: true, decidedNote: true },
  });
  if (!sig) {
    return NextResponse.json({ error: "الرابط غير صالح." }, { status: 404, headers: signaturePublicHeaders() });
  }

  const state = deriveSignatureState(sig, new Date());

  return NextResponse.json(
    {
      state,
      view: signViewForPublic(contract),
      signature: {
        status: sig.status,
        sentAt: sig.sentAt.toISOString(),
        expiresAt: sig.expiresAt.toISOString(),
        decidedAt: sig.decidedAt ? sig.decidedAt.toISOString() : null,
        decidedNote: sig.decidedNote,
      },
    },
    { headers: signaturePublicHeaders() },
  );
}

export async function POST(req: NextRequest, { params }: P) {
  const { token: rawToken } = await params;
  const verified = await verifySignatureRequest(req, rawToken, decideTokenHits, decideIpFails);
  if (!verified.ok) return verified.response;
  if (!(await allowsContractingLinkOperation(verified.row.companyId))) {
    return NextResponse.json({ error: "هذا الرابط مغلق." }, { status: 403, headers: signaturePublicHeaders() });
  }
  const { contractId } = verified.row;

  // حارس الشكل للجسم — قرار من القائمة المغلقة حصرًا والنواة تحكم
  // (م4-ج): الاسم إلزامي والتوقيع المرسوم إلزامي للموافقة — لا قبول بضغطة زر.
  let body: { decision?: unknown; note?: unknown; signerName?: unknown; signatureImage?: unknown } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "طلب غير صالح." }, { status: 400, headers: signaturePublicHeaders() });
  }
  const verdict = validateDecision(body?.decision, body?.note);
  if (!verdict.ok) {
    const msg = verdict.reason === "note" ? "سبب الرفض مطلوب." : "قرار غير صالح.";
    return NextResponse.json({ error: msg }, { status: 400, headers: signaturePublicHeaders() });
  }
  const signerName = String(body?.signerName ?? "").trim();
  const signatureImage = String(body?.signatureImage ?? "");
  if (signerName.length < 2) {
    return NextResponse.json({ error: "اسم الموقّع مطلوب (حرفان فأكثر)." }, { status: 400, headers: signaturePublicHeaders() });
  }
  if (verdict.decision === "approve") {
    if (!signatureImage.startsWith("data:image/png;base64,")) {
      return NextResponse.json({ error: "التوقيع المرسوم مطلوب — ارسم توقيعك في اللوحة قبل الحفظ." }, { status: 400, headers: signaturePublicHeaders() });
    }
    if (signatureImage.length > 400_000) {
      return NextResponse.json({ error: "التوقيع المرسوم كبير جدًا — أعِد الرسم بحجم أبسط." }, { status: 400, headers: signaturePublicHeaders() });
    }
  }

  const fc = db;
  const sig = await fc.contractSignature.findUnique({
    where: { tokenHash: hashSignatureToken(rawToken) },
    select: { id: true, status: true, sentAt: true, expiresAt: true, decidedAt: true },
  });
  if (!sig) {
    return NextResponse.json({ error: "الرابط غير صالح." }, { status: 404, headers: signaturePublicHeaders() });
  }

  // لا قرار ثانٍ — pending ساري حصرًا (د2/د3 — النواة الحاكمة)
  if (!canDecide(sig, new Date())) {
    return NextResponse.json(
      { error: "هذا الرابط مغلق — القرار نهائي أو انتهت صلاحيته." },
      { status: 409, headers: signaturePublicHeaders() },
    );
  }

  const ip = signatureClientIp(req);
  const ua = String(req.headers.get("user-agent") || "").slice(0, 300);
  const now = new Date();
  const note = verdict.note;

  // معاملة ذرية — القرار النهائي + حدث حرفي (د5 — أثر موثق لا انقلاب حالة عقد)
  await fc.$transaction(async (tx) => {
    await tx.contractSignature.update({
      where: { id: sig.id },
      data: {
        status: verdict.decision === "approve" ? "signed" : "rejected",
        decidedAt: now,
        decidedIp: ip,
        decidedNote: note,
        // (م4-ج) هوية الموقّع الكاملة في السجل
        signerName,
        signatureImage: verdict.decision === "approve" ? signatureImage : null,
        signerUa: ua,
      },
    });
    await tx.contractEvent.create({
      data: {
        contractId,
        eventType: "توقيع إلكتروني",
        description:
          verdict.decision === "approve"
            ? signatureApprovedEvent(ip, note) + ` — الموقّع: ${signerName}`
            : signatureRejectedEvent(ip, note),
        username: "عميل — بوابة التوقيع",
      },
    });
  });

  return NextResponse.json(
    {
      ok: true,
      state: verdict.decision === "approve" ? "signed" : "rejected",
      decidedNote: note,
    },
    { headers: signaturePublicHeaders() },
  );
}
