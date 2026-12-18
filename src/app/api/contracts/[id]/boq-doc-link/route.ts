import { contractingOperationGuard } from "@/lib/contracting-operation-server";
// GET /api/contracts/[id]/boq-doc-link — «BOQ المرتبط» + مقارنة الفروق مع الأصل
// (docs/boq-doc-design.md §9-ج): قراءة حصراً — الربط مشتق من بنود العقد الحاملة
// للأصل (G9 مشتق لا مخزن)، والمقارنة نواة نقية فوق الأصل الحالي (فروق لاحقية —
// التعديلات اللاحقة على الأصل لا تلمس العقد: مقترحات لا أفعال).
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authGuard, jsonError, ok } from "@/lib/api-utils";
import { r3 } from "@/lib/contrack-core";
import {
  compareDocWithContract,
  deriveLinkedDocId,
  type ContractBoqItemLike,
  type DocItemLike,
} from "@/lib/boq-doc-link-core";

type P = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: P) {
  const guard = await authGuard(req, "screen_contracts");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "history");
  if (entitlement) return entitlement;
  const { id: idStr } = await params;
  const contractId = Number(idStr);
  if (!Number.isFinite(contractId)) return jsonError("معرف غير صالح");

  const contract = await db.contract.findUnique({ where: { id: contractId } });
  if (!contract) return jsonError("العقد غير موجود", 404);

  // عمودا الأثر بلا FK عمداً — الأثر المعلق يبقى بعد حذف بند الأصل أو الوثيقة (§9-اكتشاف حي):
  // اشتقاق الوثيقة مباشرة من sourceDocId، والمقارنة تقرأ بنود الأصل القائمة مقابل كل الأثر
  const items = await db.boqItem.findMany({
    where: { contractId, deleted: false },
    orderBy: [{ sortOrder: "asc" as const }, { id: "asc" as const }],
  });

  const docId = deriveLinkedDocId(items.map((it) => ({ docId: it.sourceDocId ?? null })));
  if (docId === null) return ok({ linked: false });

  const doc = await db.boqDoc.findUnique({
    where: { id: docId },
    include: { items: { orderBy: [{ sortOrder: "asc" as const }, { id: "asc" as const }] } },
  });
  if (!doc) return ok({ linked: false }); // الأصل حُذف كاملاً — النسخ قائمة (نسخ لا مرجع)

  const docItems: DocItemLike[] = doc.items.map((it) => ({
    id: it.id,
    itemNo: it.itemNo,
    divisionCode: it.divisionCode,
    divisionName: it.divisionName,
    description: it.description,
    qty: Number(it.qty),
    unit: it.unit,
    unitPrice: Number(it.unitPrice),
    amount: Number(it.amount),
    sortOrder: it.sortOrder,
  }));
  const contractItems: ContractBoqItemLike[] = items.map((it) => ({
    id: it.id,
    itemNo: it.itemNo,
    description: it.description,
    qty: Number(it.qty),
    unit: it.unit,
    unitPrice: Number(it.unitPrice),
    amount: Number(it.amount),
    sourceDocItemId: it.sourceDocItemId ?? null,
  }));
  const comparison = compareDocWithContract(docItems, contractItems);

  return ok({
    linked: true,
    doc: {
      id: doc.id,
      name: doc.name,
      projectName: doc.projectName,
      clientName: doc.clientName,
      consultantName: doc.consultantName,
      status: doc.status === "ready" ? "ready" : "draft",
      itemCount: doc.items.length,
      grandTotal: r3(doc.items.reduce(
        (s, it) => s + (it.itemNo ? Number(it.amount) : r3(Number(it.qty) * Number(it.unitPrice))),
        0
      )),
    },
    copiedCount: contractItems.filter((it) => it.sourceDocItemId !== null).length,
    ...comparison,
  });
}
