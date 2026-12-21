import { NextRequest } from "next/server";
import { authGuard, forbidden, jsonError, ok } from "@/lib/api-utils";
import { isSuperRole } from "@/lib/auth";
import { parseObligationSave } from "@/lib/annual-obligations-core";
import { readAnnualObligations, saveAnnualObligations } from "@/lib/annual-obligations-server";

function companyError(req: NextRequest, companyId: number, saving: boolean) {
  if (companyId <= 0) return jsonError("اختر شركة أولًا.", 400);
  const expected = req.headers.get("x-expected-company-id");
  if (saving && expected === null) return jsonError("أعد تحميل إعدادات الشركة قبل الحفظ.", 400);
  if (expected !== null && expected !== String(companyId)) return jsonError("تغيّرت الشركة المفتوحة. أعد تحميل الصفحة.", 409);
}

function noStore(response: Response) {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function GET(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return noStore(guard.response);
  if (!isSuperRole(guard.user.role)) return noStore(forbidden("إعداد الالتزامات السنوية للإدارة فقط."));
  const error = companyError(req, guard.user.companyId, false);
  if (error) return noStore(error);
  try {
    return noStore(ok(await readAnnualObligations(guard.user.companyId)));
  } catch (error) {
    console.error("[annual-obligations] read failed", (error as { code?: string })?.code);
    return noStore(jsonError("تعذرت قراءة إعداد الالتزامات السنوية.", 500));
  }
}

export async function PUT(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return noStore(guard.response);
  if (!isSuperRole(guard.user.role)) return noStore(forbidden("إعداد الالتزامات السنوية للإدارة فقط."));
  const error = companyError(req, guard.user.companyId, true);
  if (error) return noStore(error);
  const input = parseObligationSave(await req.json().catch(() => null));
  if (!input) return noStore(jsonError("بيانات المراجعة غير صالحة.", 400));
  try {
    return noStore(ok(await saveAnnualObligations(guard.user.companyId, guard.user.username, input.expectedVersion, input.reviews)));
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (error instanceof Error && (status === 409 || status === 503)) return noStore(jsonError(error.message, status));
    console.error("[annual-obligations] save failed", (error as { code?: string })?.code);
    return noStore(jsonError("تعذر حفظ مراجعة الالتزامات السنوية.", 500));
  }
}
