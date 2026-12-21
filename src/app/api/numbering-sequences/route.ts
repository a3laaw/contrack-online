import { NextRequest } from "next/server";
import { authGuard, forbidden, jsonError, ok } from "@/lib/api-utils";
import { isSuperRole } from "@/lib/auth";
import { forCompany } from "@/lib/db";
import { readNumberingSnapshot } from "@/lib/numbering-sequences-server";

export async function GET(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;
  if (!isSuperRole(guard.user.role)) return forbidden("عرض تسلسل الأرقام للإدارة فقط.");
  const companyId = guard.user.companyId;
  if (companyId <= 0) return jsonError("اختر شركة أولًا.", 400);
  const expected = req.headers.get("x-expected-company-id");
  if (expected !== null && expected !== String(companyId)) return jsonError("تغيّرت الشركة المفتوحة. أعد تحميل الصفحة.", 409);
  // A single consistent read snapshot; the selected tenant comes only from the session.
  const snapshot = await forCompany(companyId).$transaction((tx) => readNumberingSnapshot(tx), { isolationLevel: "RepeatableRead" });
  const response = ok({ companyId, ...snapshot });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
