import { NextRequest } from "next/server";
import { authGuard, forbidden, jsonError, ok } from "@/lib/api-utils";
import type { SessionUser } from "@/lib/auth";
import { parseCompanyIdentifiersSave } from "@/lib/company-profile-identifiers-core";
import { readCompanyIdentifiers, saveCompanyIdentifiers } from "@/lib/company-profile-identifiers-server";

function privateResponse(response: Response) {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

async function access(req: NextRequest, saving: boolean): Promise<{ user: SessionUser } | { response: Response }> {
  const auth = await authGuard(req);
  if ("response" in auth) return auth;
  const user = auth.user;
  if (user.role !== "admin" || user.companyId <= 0 || user.homeCompanyId !== user.companyId) {
    return { response: forbidden("أرقام التسجيل خاصة بمدير الشركة المسجّل فيها.") };
  }
  const expected = req.headers.get("x-expected-company-id");
  if (saving && expected === null) return { response: jsonError("أعد تحميل ملف الشركة قبل الحفظ.", 400) };
  if (expected !== null && expected !== String(user.companyId)) return { response: jsonError("تغيّرت الشركة المفتوحة. أعد تحميل الصفحة.", 409) };
  return { user };
}

function errorResponse(error: unknown) {
  const status = (error as { status?: number })?.status;
  if (error instanceof Error && (status === 409 || status === 503)) return privateResponse(jsonError(error.message, status));
  console.error("[company-profile-identifiers] operation failed", (error as { code?: string })?.code);
  return privateResponse(jsonError("تعذر الوصول إلى أرقام تسجيل الشركة.", 500));
}

export async function GET(req: NextRequest) {
  const result = await access(req, false);
  if ("response" in result) return privateResponse(result.response);
  try { return privateResponse(ok(await readCompanyIdentifiers(result.user.companyId))); }
  catch (error) { return errorResponse(error); }
}

export async function PUT(req: NextRequest) {
  const result = await access(req, true);
  if ("response" in result) return privateResponse(result.response);
  const input = parseCompanyIdentifiersSave(await req.json().catch(() => null));
  if (!input) return privateResponse(jsonError("أرقام التسجيل غير صالحة. استخدم أحرفًا أو أرقامًا أو فواصل بسيطة.", 400));
  try { return privateResponse(ok(await saveCompanyIdentifiers(result.user.companyId, result.user.username, input.expectedVersion, input.identifiers))); }
  catch (error) { return errorResponse(error); }
}
