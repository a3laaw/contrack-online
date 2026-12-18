import { contractingOperationGuard } from "@/lib/contracting-operation-server";
// GET /api/boq-docs/ready — الجاهزة للربط (الجاهزة ذات البنود حصراً) — ب+ج الربط
// (docs/boq-doc-design.md §9): منتقي «ربط BOQ» بصفحة إنشاء العقد — الصلاحية
// screen_contracts (إنشاء العقد متاح لغير المدير — والقائمة القائمة adminGuard
// للإعدادات حصراً بالمسار /api/boq-docs).
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authGuard, ok } from "@/lib/api-utils";
import { r3 } from "@/lib/contrack-core";

/** إجمالي البند: المستورد (له رقم بند) يأخذ مبلغ الملف الأصلي — واليدوي كمية×سعر
 *  (نفس قاعدة §4 الموحدة — مطابقة مسار boq-docs ونواة الربط) */
function itemAmount(itemNo: string, amount: number, qty: number, unitPrice: number): number {
  return itemNo ? r3(amount) : r3(qty * unitPrice);
}

export async function GET(req: NextRequest) {
  const guard = await authGuard(req, "screen_contracts");
  if ("response" in guard) return guard.response;
  const entitlement = await contractingOperationGuard(guard.user, "operate");
  if (entitlement) return entitlement;

  const [docs, items] = await Promise.all([
    db.boqDoc.findMany({ where: { status: "ready" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
    db.boqDocItem.findMany({
      where: { doc: { status: "ready" } },
      select: { docId: true, itemNo: true, amount: true, qty: true, unitPrice: true },
    }),
  ]);
  const countBy = new Map<number, number>();
  const totalBy = new Map<number, number>();
  for (const it of items) {
    countBy.set(it.docId, (countBy.get(it.docId) ?? 0) + 1);
    totalBy.set(it.docId, r3((totalBy.get(it.docId) ?? 0) + itemAmount(it.itemNo, Number(it.amount), Number(it.qty), Number(it.unitPrice))));
  }

  return ok({
    docs: docs
      // الجاهزة ذات البنود حصراً — ربط وثيقة فارغة بلا معنى (فحص §9)
      .filter((d) => (countBy.get(d.id) ?? 0) > 0)
      .map((d) => ({
        id: d.id,
        name: d.name,
        projectName: d.projectName,
        clientName: d.clientName,
        consultantName: d.consultantName,
        itemCount: countBy.get(d.id) ?? 0,
        grandTotal: totalBy.get(d.id) ?? 0,
      })),
  });
}
