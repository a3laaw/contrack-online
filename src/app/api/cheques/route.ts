import { NextRequest } from "next/server";
import { authGuard, moduleGuard, ok } from "@/lib/api-utils";
import { listChequeBankAccounts, listCheques } from "@/lib/cheque-server";

/**
 * جولة 12 — 12-1: لوحة الشيكات — قائمة بفلاتر الحالة والاتجاه وتاريخ الاستحقاق والبحث،
 * و?accounts=1 يعيد حسابات الأصول الورقية النشطة (بنوك الاختيار للإيداع/التحصيل/الصرف).
 * authGuard + moduleGuard (عمود النظام) — والاستعلامات كلها محصورة بالشركة من غلاف db.
 */
export async function GET(req: NextRequest) {
  const guard = await authGuard(req, "screen_vouchers");
  if ("response" in guard) return guard.response;
  const mg = await moduleGuard(guard.user.companyId, "accounting", "المحاسبة والخزينة");
  if (mg) return mg;

  const sp = req.nextUrl.searchParams;
  if (sp.get("accounts") === "1") {
    return ok(await listChequeBankAccounts());
  }
  const result = await listCheques({
    status: (sp.get("status") || "").trim(),
    direction: (sp.get("direction") || "").trim(),
    dueFrom: (sp.get("dueFrom") || "").trim(),
    dueTo: (sp.get("dueTo") || "").trim(),
    q: (sp.get("q") || "").trim(),
  });
  return ok(result);
}
