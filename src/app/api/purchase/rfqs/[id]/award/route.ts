import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, authGuard, jsonError, moduleGuard, ok } from "@/lib/api-utils";
import { nextNumberByKey } from "@/lib/contrack-server";
import { poTotalAmount } from "@/lib/purchase-core";
import {
  AWARD_CONFLICT_MESSAGE,
  groupAwardBySupplier,
  rfqAwardGuard,
  validateAwardPicks,
  type AwardPick,
  type QuoteCellLike,
} from "@/lib/purchase-rfq-core";
import { PO_NUMBER_KEY, PO_NUMBER_PREFIX, RFQ_AWARDABLE_STATUSES } from "@/lib/purchase-constants";

type P = { params: Promise<{ id: string }> };

/**
 * جولة 10 R10-4 — اعتماد الترسية المجزأة (زر «اعتماد الترسية»):
 * • اختيار المورد الفائز لكل صنف بشكل مستقل — افتراضيًا أقل سعر، والتجاوز بسبب نصي إلزامي
 * • التوليد: أمر شراء «مسودة» واحد لكل مورد فائز، أسطره الأصناف المرسّاة عليه بأسعار عرضه (لقطة)
 * • الربط العكسي: PO.requestId + PO.rfqId (معرفي — لا قيد يتأثر)
 * • الترسية مرة واحدة (idempotent): بعد التوليد يُقفل RFQ بحالة «مرسّى» — النقر المزدوج مرفوض بالبنية
 * • لا إرسال ولا استلام تلقائي — بعدها يسير مسار الأوامر الحالي (إرسال، استلام، عكس) بلا تغيير
 */

/** جولة 11 R11-3 — فشل القفل الذري: طلب متزامن أو حالة نهائية — المعاملة كلها تتراجع بلا PO */
class AwardConflictError extends Error {}

export async function POST(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_purchase");
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "purchase", "الشراء");
  if (mg) return mg;
  const { id: idStr } = await params;
  const rfqId = Number(idStr);
  if (!Number.isFinite(rfqId) || rfqId <= 0) return jsonError("معرف غير صالح");

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  const rfq = await db.purchaseRfq.findUnique({
    where: { id: rfqId },
    select: {
      id: true, rfqNumber: true, status: true, requestId: true,
      quotes: {
        select: { supplierId: true, itemId: true, qty: true, unitPrice: true, supplier: { select: { name: true } } },
      },
      request: { select: { id: true, requestNumber: true, status: true, contractId: true } },
    },
  });
  if (!rfq) return jsonError("طلب عروض الأسعار غير موجود", 404);

  // حارس الترسية مرة واحدة — النقي مع اختباراته (حماية النقر المزدوج)
  const guardResult = rfqAwardGuard(rfq.status);
  if (!guardResult.ok) return jsonError(guardResult.error, 400);

  // الطلب الأصل يبقى «معتمدًا» حتى لحظة الترسية — «تمت الترسية» تضبط بنجاح الاعتماد حصرًا
  if (rfq.request.status !== "معتمد") {
    return jsonError("الطلب الأصل ليس في حالة «معتمد» — لا ترسية عليه.", 400);
  }

  // اختيارات الفائزين — تحقق نقي: فائز لكل صنف + سعره موجود + سبب التجاوز إلزامي
  const rawPicks = Array.isArray(body.picks) ? (body.picks as Record<string, unknown>[]) : [];
  const picks: AwardPick[] = rawPicks.map((p) => ({
    itemId: Math.trunc(Number(p?.itemId) || 0),
    supplierId: Math.trunc(Number(p?.supplierId) || 0),
    reason: typeof p?.reason === "string" ? p.reason : "",
  }));
  const quoteCells: QuoteCellLike[] = rfq.quotes.map((q) => ({
    supplierId: q.supplierId,
    itemId: q.itemId,
    qty: Number(q.qty),
    unitPrice: q.unitPrice == null ? null : Number(q.unitPrice),
    supplierName: q.supplier?.name,
  }));
  const check = validateAwardPicks(quoteCells, picks);
  if (!check.ok) return jsonError(check.error, 400);

  // مجموعات الموردين الفائزين — أمر مسودة لكل مورد بأسطره اللقطة
  const groups = groupAwardBySupplier(quoteCells, picks);
  if (groups.length === 0) return jsonError("لا موردين فائزين — راجع الاختيارات.", 400);

  const awardedAt = new Date();
  const supplierNames = new Map<number, string>(quoteCells.map((q) => [q.supplierId, q.supplierName || `#${q.supplierId}`]));

  // أسباب التجاوز لكل صنف (تُكتب على خلايا الفائزين الموثقة)
  const awardReasons = new Map<number, string>(
    picks.filter((p) => String(p.reason || "").trim()).map((p) => [p.itemId, String(p.reason).trim()])
  );

  // جولة 11 R11-3 — تعارض القفل الذري (سباق طلبين متزامنين أو حالة نهائية) ⇒ 409
  // والمستخدم يراجع — لا أمر شراء مولّد (المعاملة كلها تتراجع). الأخطاء الأخرى تصعد كما هي.
  let created: { id: number; poNumber: string; supplierId: number; total: number }[];
  try {
    created = await db.$transaction(async (tx) => {
    // جولة 11 R11-3 — القفل الذري على مستوى القاعدة (أول خطوة قبل توليد أي PO):
    // أول طلب واصل يحجز الحالة بشرط status ∈ RFQ_AWARDABLE_STATUSES (نفس قائمة rfqAwardGuard)،
    // والطلب المتزامن الثاني أو الحالة النهائية يعود count=0 ⇒ 409 ومعاملة فارغة.
    // الغلاف المحصور يضيف companyId تلقائيًا على updateMany (فصل الشركات محفوظ).
    const lock = await tx.purchaseRfq.updateMany({
      where: { id: rfq.id, status: { in: RFQ_AWARDABLE_STATUSES } },
      data: { status: "مرسّى", awardedAt },
    });
    if (lock.count !== 1) throw new AwardConflictError();

    // مزامنة عدّاد PO فوق الأرقام القائمة (نمط PO حرفيًا) — مرة قبل توليد المجموعة
    const last = await tx.purchaseOrder.findFirst({ orderBy: { poNumber: "desc" }, select: { poNumber: true } });
    const m = last?.poNumber?.match(/PO-(\d+)/);
    const maxNo = m ? parseInt(m[1], 10) : 0;
    if (Number.isFinite(maxNo) && maxNo > 0) {
      const seqRow = await tx.numberSequence.findFirst({ where: { name: PO_NUMBER_KEY } });
      if (!seqRow) {
        await tx.numberSequence.create({ data: { name: PO_NUMBER_KEY, lastNo: maxNo } });
      } else if (Number(seqRow.lastNo) < maxNo) {
        await tx.numberSequence.update({
          where: { companyId_name: { companyId: seqRow.companyId, name: PO_NUMBER_KEY } },
          data: { lastNo: maxNo },
        });
      }
    }

    const poRows: { id: number; poNumber: string; supplierId: number; total: number }[] = [];
    for (const g of groups) {
      const poNumber = await nextNumberByKey(PO_NUMBER_KEY, PO_NUMBER_PREFIX, 4, tx);
      const orderDate = new Date().toISOString().slice(0, 10);
      // رأس الأمر المسودة — أسطره createMany على المستوى الأعلى (درس M4)
      const row = await tx.purchaseOrder.create({
        data: {
          poNumber,
          supplierId: g.supplierId,
          orderDate,
          status: "مسودة",
          totalAmount: poTotalAmount(g.lines),
          receivedAmount: 0,
          notes: `ترسية آلية من ${rfq.rfqNumber} ← ${rfq.request.requestNumber}`,
          // الربط العكسي المعرفي (R10-4)
          requestId: rfq.requestId,
          rfqId: rfq.id,
          ...(rfq.request.contractId ? { contractId: rfq.request.contractId } : {}),
          createdBy: guard.user.id,
        },
        select: { id: true, poNumber: true },
      });
      await tx.purchaseOrderItem.createMany({
        data: g.lines.map((l, i) => ({
          poId: row.id,
          itemId: l.itemId,
          qty: l.qty,
          receivedQty: 0,
          unitPrice: l.unitPrice,
          amount: l.amount,
          sortOrder: i,
        })),
      });
      poRows.push({ id: row.id, poNumber: row.poNumber, supplierId: g.supplierId, total: g.total });

      await audit(tx, {
        username: guard.user.username,
        action: "ترسية — توليد أمر شراء مسودة",
        entityType: "purchase_order",
        entityId: row.id,
        entityName: `${row.poNumber} — ${supplierNames.get(g.supplierId)}`,
        newStatus: "مسودة",
        reason: `ترسية ${rfq.rfqNumber} — قيمة الأمر ${g.total.toFixed(3)}`,
      });
    }

    // قفل الترسية: خلايا الفائزين awarded=true مع سبب التجاوز — الحالة نفسها حُجزت ذريًا في أول خطوة (R11-3)
    for (const pick of picks) {
      await tx.purchaseRfqQuote.updateMany({
        where: { rfqId: rfq.id, itemId: pick.itemId, supplierId: pick.supplierId },
        data: { awarded: true, awardReason: awardReasons.get(pick.itemId) ?? "" },
      });
    }
    await tx.purchaseRequest.update({
      where: { id: rfq.requestId },
      data: { status: "تمت الترسية" },
    });
    await audit(tx, {
      username: guard.user.username,
      action: "اعتماد الترسية",
      entityType: "purchase_rfq",
      entityId: rfq.id,
      entityName: rfq.rfqNumber,
      oldStatus: rfq.status,
      newStatus: "مرسّى",
    });

    return poRows;
    });
  } catch (e) {
    if (e instanceof AwardConflictError) return jsonError(AWARD_CONFLICT_MESSAGE, 409);
    throw e;
  }

  return ok(
    {
      awarded: true,
      rfqStatus: "مرسّى",
      orders: created.map((o) => ({
        id: o.id,
        poNumber: o.poNumber,
        supplierId: o.supplierId,
        supplierName: supplierNames.get(o.supplierId),
        total: o.total,
      })),
    },
    201
  );
}
