import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit, authGuard, jsonError, moduleGuard, ok } from "@/lib/api-utils";
import { nextNumberByKey } from "@/lib/contrack-server";
import { cleanPurchaseDate, cleanPurchaseText } from "@/lib/purchase-core";
import { buildRfqQuotesFromRequest } from "@/lib/purchase-rfq-core";
import {
  RFQ_ALREADY_EXISTS,
  RFQ_CREATE_ONLY_APPROVED,
  RFQ_MIN_SUPPLIERS,
  RFQ_NUMBER_KEY,
  RFQ_NUMBER_PREFIX,
} from "@/lib/purchase-constants";

type P = { params: Promise<{ id: string }> };

/**
 * جولة 10 R10-2 — إنشاء طلب عروض الأسعار (RFQ) من طلب شراء معتمد:
 * • يُنشأ من طلب «معتمد» حصرًا (زر «إنشاء طلب عروض» على الطلب المعتمد)
 * • أسطر الاقتباس تُملأ آليًا من أسطر الطلب — لا إدخال يدوي (بناء buildRfqQuotesFromRequest النقي)
 * • موردين اثنان فأكثر من جدول الموردين الحالي (قرار المالك) — بلا تكرار
 * • ترقيم RFQ-#### ذري (نمط PO/PR حرفيًا) — معاملة واحدة وإعادة محاولة على P2002
 */

export async function POST(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_purchase");
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "purchase", "الشراء");
  if (mg) return mg;
  const { id: idStr } = await params;
  const requestId = Number(idStr);
  if (!Number.isFinite(requestId) || requestId <= 0) return jsonError("معرف غير صالح");

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  // الطلب يجب أن يكون «معتمدًا» — الاعتماد الصريح هو الحدث (قرار المالك)
  const request = await db.purchaseRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true, requestNumber: true, status: true,
      items: { select: { itemId: true, qty: true }, orderBy: { sortOrder: "asc" } },
    },
  });
  if (!request) return jsonError("طلب الشراء غير موجود", 404);
  if (request.status !== "معتمد") return jsonError(RFQ_CREATE_ONLY_APPROVED, 400);

  // موردين اثنان فأكثر — مع وجودهم ونشاطهم وبلا تكرار
  const rawSuppliers = Array.isArray(body.supplierIds) ? body.supplierIds : [];
  const supplierIds = [...new Set(rawSuppliers.map((s) => Math.trunc(Number(s)) || 0))].filter((s) => s > 0);
  if (supplierIds.length < RFQ_MIN_SUPPLIERS) {
    return jsonError(`اختيار موردين اثنين فأكثر إلزامي لطلب عروض الأسعار.`, 400);
  }
  const suppliers = await db.supplier.findMany({
    where: { id: { in: supplierIds } },
    select: { id: true, name: true, active: true },
  });
  for (const sid of supplierIds) {
    const found = suppliers.find((s) => s.id === sid);
    if (!found) return jsonError(`المورد #${sid} غير موجود.`, 400);
    if (!found.active) return jsonError(`المورد «${found.name}» غير نشط — فعّله أولًا.`, 400);
  }

  // الطلب المعتمد عليه RFQ ساري بالفعل؟ (مفتوح/مُسعَّر) — الترسية مرة واحدة ومسار واحد
  const existingRfq = await db.purchaseRfq.findFirst({
    where: { requestId, status: { in: ["مفتوح", "مُسعَّر"] } },
    select: { id: true, rfqNumber: true },
  });
  if (existingRfq) return jsonError(`${RFQ_ALREADY_EXISTS} (${existingRfq.rfqNumber})`, 400);

  // الملء الآلي من أسطر الطلب — النقي مع اختباراته
  const built = buildRfqQuotesFromRequest(
    request.items.map((it) => ({ itemId: it.itemId, qty: Number(it.qty) })),
    supplierIds
  );
  if (!built.ok) return jsonError(built.error, 400);

  const issuedDate = cleanPurchaseDate(body.issuedDate) || new Date().toISOString().slice(0, 10);
  const notes = cleanPurchaseText(body.notes);

  let created: { id: number; rfqNumber: string } | null = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      created = await db.$transaction(async (tx) => {
        // مزامنة العدّاد فوق الأرقام القائمة أول استخدام (نمط PO حرفيًا)
        const last = await tx.purchaseRfq.findFirst({ orderBy: { rfqNumber: "desc" }, select: { rfqNumber: true } });
        const m = last?.rfqNumber?.match(/RFQ-(\d+)/);
        const maxNo = m ? parseInt(m[1], 10) : 0;
        if (Number.isFinite(maxNo) && maxNo > 0) {
          const seqRow = await tx.numberSequence.findFirst({ where: { name: RFQ_NUMBER_KEY } });
          if (!seqRow) {
            await tx.numberSequence.create({ data: { name: RFQ_NUMBER_KEY, lastNo: maxNo } });
          } else if (Number(seqRow.lastNo) < maxNo) {
            await tx.numberSequence.update({
              where: { companyId_name: { companyId: seqRow.companyId, name: RFQ_NUMBER_KEY } },
              data: { lastNo: maxNo },
            });
          }
        }
        const rfqNumber = await nextNumberByKey(RFQ_NUMBER_KEY, RFQ_NUMBER_PREFIX, 4, tx);
        const row = await tx.purchaseRfq.create({
          data: {
            rfqNumber,
            requestId,
            status: "مفتوح",
            issuedDate,
            notes,
            createdBy: guard.user.id,
          },
          select: { id: true, rfqNumber: true },
        });
        // بنود الاقتباس createMany على المستوى الأعلى (درس M4 — حقن companyId على الغلاف)
        await tx.purchaseRfqQuote.createMany({
          data: built.quotes.map((q) => ({
            rfqId: row.id,
            supplierId: q.supplierId,
            itemId: q.itemId,
            qty: q.qty,
            unitPrice: null,
            supplyDays: null,
            note: "",
          })),
        });
        await audit(tx, {
          username: guard.user.username,
          action: "إنشاء طلب عروض أسعار",
          entityType: "purchase_rfq",
          entityId: row.id,
          entityName: `${row.rfqNumber} ← ${request.requestNumber}`,
          newStatus: "مفتوح",
        });
        return row;
      });
      break;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && attempt < 7) {
        lastError = e;
        continue;
      }
      lastError = e;
      break;
    }
  }
  if (!created) {
    console.error("فشل إنشاء RFQ:", lastError);
    return jsonError("تعذر إنشاء رقم RFQ غير مكرر.", 500);
  }
  return ok({ rfq: created }, 201);
}
