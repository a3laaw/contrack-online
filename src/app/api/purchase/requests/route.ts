import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit, authGuard, jsonError, moduleGuard, ok } from "@/lib/api-utils";
import { nextNumberByKey } from "@/lib/contrack-server";
import { cleanPurchaseDate, cleanPurchaseText } from "@/lib/purchase-core";
import {
  isPurchaseRequestStatus,
  PR_INVALID_STATUS,
  PR_ITEMS_REQUIRED,
  PR_NUMBER_KEY,
  PR_NUMBER_PREFIX,
} from "@/lib/purchase-constants";

/**
 * جولة 10 R10-1 — طلبات الشراء (docs/purchase-design.md ر10-1):
 * • جدول طلبات الشراء وأسطره: صنف مخزني إلزامي + كمية موجبة + تاريخ حاجة + ملاحظات
 * • رأس الطلب: تاريخ، مقدّم الطلب، عقد/مشروع اختياري (معرفي للعرض حصرًا)، ملاحظات
 * • الإنشاء بحالة «مسودة» حصرًا — التقديم/الاعتماد/الرفض/الإلغاء انتقالات صريحة عبر PATCH
 * • ترقيم PR-#### ذريًا بمزامنة العدّاد (نمط PO حرفيًا) وبإعادة المحاولة على P2002
 */

/** قائمة الطلبات — فلاتر حالة/نص/فترة التاريخ (الأحدث أولًا) */
export async function GET(req: NextRequest) {
  const guard = await authGuard(req, "screen_purchase");
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "purchase", "الشراء");
  if (mg) return mg;

  const sp = req.nextUrl.searchParams;
  const status = sp.get("status") || "";
  const from = sp.get("from") || "";
  const to = sp.get("to") || "";
  const q = (sp.get("q") || "").trim();

  const where: Record<string, unknown> = {};
  if (status && status !== "الكل") {
    if (!isPurchaseRequestStatus(status)) return jsonError(PR_INVALID_STATUS, 400);
    where.status = status;
  }
  if (from || to) {
    const range: Record<string, string> = {};
    if (/^\d{4}-\d{2}-\d{2}$/.test(from)) range.gte = from;
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) range.lte = to;
    if (Object.keys(range).length > 0) where.requestDate = range;
  }
  if (q) {
    where.OR = [
      { requestNumber: { contains: q } },
      { notes: { contains: q } },
      { requesterName: { contains: q } },
      { contract: { contractNumber: { contains: q } } },
    ];
  }

  const requests = await db.purchaseRequest.findMany({
    where,
    select: {
      id: true, requestNumber: true, requestDate: true, status: true,
      requesterName: true, contractId: true, notes: true,
      rejectReason: true, cancelReason: true, createdAt: true,
      contract: { select: { id: true, contractNumber: true } },
      items: {
        select: {
          id: true, itemId: true, qty: true, needDate: true, notes: true, sortOrder: true,
          item: { select: { id: true, name: true, unit: true } },
        },
        orderBy: { sortOrder: "asc" },
      },
      // جولة 10 R10-2 — طلبات العروض المرتبطة بالطلب (شارة الحالة في القائمة)
      rfqs: { select: { id: true, rfqNumber: true, status: true }, orderBy: { id: "desc" } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return ok({ requests });
}

/** إنشاء طلب شراء بحسطره — مسودة حصرًا وترقيم ذري ومعاملة واحدة (نمط PO) */
export async function POST(req: NextRequest) {
  const guard = await authGuard(req, "screen_purchase");
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "purchase", "الشراء");
  if (mg) return mg;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  const requestDate = cleanPurchaseDate(body.requestDate) || new Date().toISOString().slice(0, 10);
  const requesterName = cleanPurchaseText(body.requesterName).slice(0, 120);

  // عقد/مشروع اختياري — معرفي حصرًا (نمط PO د5): يُرفض الملغى فقط
  const contractId = Number(body.contractId ?? 0) || 0;
  if (contractId > 0) {
    const contract = await db.contract.findUnique({ where: { id: contractId }, select: { id: true, status: true } });
    if (!contract) return jsonError("العقد المرتبط غير موجود.", 400);
    if (contract.status === "ملغى") return jsonError("لا يمكن ربط الطلب بعقد ملغى.", 400);
  }

  // بنود الطلب: صنف مخزني إلزامي بكمية موجبة (نمط بنود PO د2 — لا سطور وصف حر)
  const rawItems = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
  const parsed: { itemId: number; qty: number; needDate: string; notes: string }[] = [];
  for (const it of rawItems) {
    const itemId = Number(it?.itemId ?? 0) || 0;
    const qty = Number(it?.qty ?? 0) || 0;
    if (!itemId) return jsonError("كل بند طلب شراء يتطلب صنفًا من المخازن.", 400);
    if (qty <= 0) return jsonError("كمية كل بند يجب أن تكون أكبر من صفر.", 400);
    const needDate = cleanPurchaseDate(it?.needDate);
    if (it?.needDate && String(it.needDate).trim() && !needDate) {
      return jsonError("تاريخ الحاجة بصيغة YYYY-MM-DD أو اتركه فارغًا.", 400);
    }
    parsed.push({ itemId, qty, needDate, notes: cleanPurchaseText(it?.notes).slice(0, 300) });
  }
  if (parsed.length === 0) return jsonError(PR_ITEMS_REQUIRED, 400);

  // تفرّد الأصناف داخل الطلب — ووجودها ونشاطها
  const itemIds = [...new Set(parsed.map((p) => p.itemId))];
  if (itemIds.length !== parsed.length) {
    return jsonError("لا يُكرر الصنف نفسه في بنود الطلب — اجمع الكميات في سطر واحد.", 400);
  }
  const stockItems = await db.stockItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, name: true, active: true } });
  for (const iid of itemIds) {
    const found = stockItems.find((s) => s.id === iid);
    if (!found) return jsonError(`الصنف #${iid} غير موجود.`, 400);
    if (!found.active) return jsonError(`الصنف «${found.name}» غير نشط.`, 400);
  }

  const notes = cleanPurchaseText(body.notes);

  let created: { id: number; requestNumber: string } | null = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      created = await db.$transaction(async (tx) => {
        // مزامنة العدّاد فوق الأرقام القائمة أول استخدام (نمط PO حرفيًا)
        const last = await tx.purchaseRequest.findFirst({ orderBy: { requestNumber: "desc" }, select: { requestNumber: true } });
        const m = last?.requestNumber?.match(/PR-(\d+)/);
        const maxNo = m ? parseInt(m[1], 10) : 0;
        if (Number.isFinite(maxNo) && maxNo > 0) {
          const seqRow = await tx.numberSequence.findFirst({ where: { name: PR_NUMBER_KEY } });
          if (!seqRow) {
            await tx.numberSequence.create({ data: { name: PR_NUMBER_KEY, lastNo: maxNo } });
          } else if (Number(seqRow.lastNo) < maxNo) {
            await tx.numberSequence.update({
              where: { companyId_name: { companyId: seqRow.companyId, name: PR_NUMBER_KEY } },
              data: { lastNo: maxNo },
            });
          }
        }
        const requestNumber = await nextNumberByKey(PR_NUMBER_KEY, PR_NUMBER_PREFIX, 4, tx);
        // البنود تُنشأ createMany على المستوى الأعلى حصرًا (درس M4 — حقن companyId على الغلاف)
        const row = await tx.purchaseRequest.create({
          data: {
            requestNumber,
            requestDate,
            status: "مسودة",
            requesterName,
            ...(contractId > 0 ? { contractId } : {}),
            notes,
            createdBy: guard.user.id,
          },
          select: { id: true, requestNumber: true },
        });
        await tx.purchaseRequestItem.createMany({
          data: parsed.map((p, i) => ({
            requestId: row.id,
            itemId: p.itemId,
            qty: p.qty,
            needDate: p.needDate,
            notes: p.notes,
            sortOrder: i,
          })),
        });
        await audit(tx, {
          username: guard.user.username,
          action: "إنشاء طلب شراء",
          entityType: "purchase_request",
          entityId: row.id,
          entityName: row.requestNumber,
          newStatus: "مسودة",
        });
        return row;
      });
      break;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && attempt < 7) {
        lastError = e; // تضارب رقم الطلب — أعِد التوليد (نمط PO)
        continue;
      }
      lastError = e;
      break;
    }
  }
  if (!created) {
    console.error("فشل إنشاء طلب شراء:", lastError);
    return jsonError("تعذر إنشاء رقم طلب شراء غير مكرر.", 500);
  }
  return ok({ request: created }, 201);
}
