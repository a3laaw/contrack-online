import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminGuard, audit, authGuard, jsonError, ok } from "@/lib/api-utils";
import { getQuotationRow, QuotationError, updateQuotation } from "@/lib/quotes-server";

type P = { params: Promise<{ id: string }> };

async function quoteId(params: P["params"]): Promise<number | null> {
  const { id: idStr } = await params;
  const id = Number(idStr);
  return Number.isFinite(id) && id > 0 ? id : null;
}

/** تفاصيل عرض ببنوده الكاملة (مرآة get_quotation) */
export async function GET(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_customers");
  if ("response" in guard) return guard.response;
  const id = await quoteId(params);
  if (!id) return jsonError("معرف غير صالح");

  const quotation = await getQuotationRow(id);
  if (!quotation) return jsonError("عرض السعر غير موجود", 404);
  return ok({ quotation });
}

/**
 * تعديل عرض + استبدال بنوده — إضافة ويب توثيقية: المكتبي بلا دالة تعديل
 * لإدارة الحوار المبني (كما بلا واجهة أصلًا). الحالة لا تُعدَّل هنا —
 * لها مسار الانتقال المخصص وحده (مرآة انفصال set_quotation_status).
 * (إصلاح تعديل عرض السعر) المنطق في updateQuotation (quotes-server): غِياب
 * حقل items في الجسم ⇒ تعديل ترويسة حصرًا بلا لمس البنود أو الأسعار أو الإجمالي.
 */
export async function PUT(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_customers");
  if ("response" in guard) return guard.response;
  const id = await quoteId(params);
  if (!id) return jsonError("معرف غير صالح");

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  try {
    const quotation = await updateQuotation(id, body, guard.user.username);
    return ok({ quotation });
  } catch (e) {
    if (e instanceof QuotationError) return jsonError(e.message, e.status);
    throw e;
  }
}

/**
 * حذف عرض — إضافة ويب أمانًا للمدير (المكتبي بلا دالة حذف ولا واجهة؛
 * كحذف المجموعات والمشاريع في البنود الشقيقة). حارس الارتباط المدمج:
 * customer_id RESTRICT يمنع حذف عميل له عروض، والبنود تُحذف كاسكيد.
 */
export async function DELETE(req: NextRequest, { params }: P) {
  const guard = await adminGuard(req);
  if ("response" in guard) return guard.response;
  const id = await quoteId(params);
  if (!id) return jsonError("معرف غير صالح");

  const quotation = await db.quotation.findUnique({
    where: { id },
    select: { id: true, quotationNumber: true },
  });
  if (!quotation) return jsonError("عرض السعر غير موجود", 404);

  await db.$transaction(async (tx) => {
    await tx.quotation.delete({ where: { id } });
    await audit(tx, {
      username: guard.user.username,
      action: "حذف عرض سعر",
      entityType: "quotation",
      entityId: quotation.id,
      entityName: quotation.quotationNumber,
    });
  });

  return ok({ ok: true, id });
}
