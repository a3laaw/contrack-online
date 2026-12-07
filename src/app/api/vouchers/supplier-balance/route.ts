import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { authGuard, jsonError, ok } from "@/lib/api-utils";
import { computeSupplierBalance } from "@/lib/voucher-server";

/**
 * (جولة 6 — P1-4) رصيد المورد المستحق لشاشة السندات — GET /api/vouchers/supplier-balance
 *  • ?supplierId=N → { supplier, balance } — رصيد مورد بعينه
 *  • بلا معرف → { suppliers: [...مع الأرصدة] } — قائمة الموردين بأرصدتهم
 * شاشة السندات بلا صلاحية الشراء، فمسار خفيف بحارس screen_vouchers يغذي
 * عرض «الرصيد المستحق» في سند الصرف لمورد (بالربط المعرفي: استلامات أوامر
 * الشراء الآجلة المرحّلة − سندات الصرف السارية).
 */
export async function GET(req: NextRequest) {
  const guard = await authGuard(req, "screen_vouchers");
  if ("response" in guard) return guard.response;
  const sp = req.nextUrl.searchParams;
  const supplierId = Number(sp.get("supplierId") || 0);

  if (supplierId) {
    if (!Number.isInteger(supplierId) || supplierId <= 0) return jsonError("معرف المورد غير صالح");
    const sup = await db.supplier.findUnique({
      where: { id: supplierId },
      select: { id: true, name: true, supplierCode: true, active: true },
    });
    if (!sup) return jsonError("المورد غير موجود", 404);
    const balance = await computeSupplierBalance(db, supplierId);
    return ok({ supplier: sup, balance });
  }

  const suppliers = await db.supplier.findMany({
    where: { active: true },
    orderBy: [{ supplierCode: "asc" }, { id: "asc" }],
    select: { id: true, name: true, supplierCode: true, active: true },
    take: 500,
  });
  const withBalances = await Promise.all(
    suppliers.map(async (s) => ({ ...s, balance: await computeSupplierBalance(db, s.id) }))
  );
  return ok({ suppliers: withBalances });
}
