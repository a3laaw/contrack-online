import { NextRequest } from "next/server";

import { FISCAL_START_MONTH_KEY } from "@/lib/fiscal-calendar";
import { COMPANY_TIME_ZONE_KEY } from "@/lib/company-localization";
import { authGuard, jsonError, ok } from "@/lib/api-utils";
import { validateAccountDefaultChange } from "@/lib/default-accounts-server";
import { readCompanySettingsResolved, writeCompanySettings } from "@/lib/settings-store-server";

/**
 * الجولة S2 — مخزن الإعدادات الموحدة: مسار /api/company-settings (مستقل عن /api/settings
 * الذي يبقى حرفيًا كما هو — التعايش وفق docs/proposals/settings-store-proposal.md).
 *   GET  ⇒ كل المفاتيح المعلنة بحسمها (المخزن يفوز وإلا الافتراضي) + applied يبيّن إن كان
 *          جدول company_settings مُطبَّقًا — القراءة تعمل قبل المايجريشن (الافتراضي).
 *   PUT  ⇒ للمدير/المطور — دفعة جزئية { changes: { key: value } } بتحقق مخطط النواة
 *          (غير المعلن/النوع المخالف يرفض 400 بلا أي كتابة)، ومفاتيح accounts.* فوقها
 *          التحقق الحقلي (S2-2: موجود/نشط/ورقة/يقبل الترحيل/النوع يناسب الدور) وتحذير
 *          صريح في الاستجابة عند تغيير حساب عليه حركة (بلا أثر رجعي) — وسجل تدقيق
 *          قبل/بعد داخل المعاملة نفسها. الجدول غير المُطبَّق ⇒ 503 برسالة عربية صريحة.
 */
function sessionCompanyError(req: NextRequest, companyId: number) {
  if (companyId <= 0) return jsonError("اختر شركة أولًا.", 400);
  const expected = req.headers.get("x-expected-company-id");
  // This is only a precondition for a stale page, never a way to select the company.
  if (expected !== null && expected !== String(companyId)) {
    return jsonError("تغيّرت الشركة المفتوحة. أعد تحميل الصفحة.", 409);
  }
}

function settingMap(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export async function GET(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;
  const companyId = guard.user.companyId;
  const contextError = sessionCompanyError(req, companyId);
  if (contextError) return contextError;
  const response = ok({ companyId, ...await readCompanySettingsResolved(companyId) });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function PUT(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;
  if (guard.user.role !== "admin" && guard.user.role !== "developer") {
    return jsonError("حفظ الإعدادات الموحدة للمدير والمطور فقط", 403);
  }
  const companyId = guard.user.companyId;
  const contextError = sessionCompanyError(req, companyId);
  if (contextError) return contextError;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("جسم الطلب ليس JSON صالحًا", 400);
  }
  const { changes, expected } = (body ?? {}) as { changes?: unknown; expected?: unknown };
  if (!settingMap(body) || Object.hasOwn(body, "companyId")
    || !settingMap(changes) || (expected !== undefined && !settingMap(expected))) {
    return jsonError("أرسل التغييرات بالشكل { changes: { المفتاح: القيمة } }", 400);
  }
  for (const key of [COMPANY_TIME_ZONE_KEY, FISCAL_START_MONTH_KEY]) {
    if (Object.hasOwn(changes, key)
      && (!expected || !Object.hasOwn(expected, key) || !req.headers.has("x-expected-company-id"))) {
      return jsonError("أعد تحميل إعدادات الشركة قبل تعديلها.", 400);
    }
  }
  // تحقق مفاتيح الحسابات الحقلي (S2-2) قبل أي كتابة — أي رفق يرفض الدفعة كلها
  const warnings: string[] = [];
  for (const [key, raw] of Object.entries(changes)) {
    const v = await validateAccountDefaultChange(key, raw);
    if (!v.ok) return jsonError(v.error || `قيمة غير صالحة للمفتاح «${key}»`, 400);
    warnings.push(...v.warnings);
  }
  try {
    const result = await writeCompanySettings(companyId, changes, guard.user.username, expected);
    return ok({ companyId, warnings, ...result });
  } catch (e) {
    const status = (e as { status?: number })?.status;
    if (status) return jsonError(e instanceof Error ? e.message : "خطأ في حفظ الإعدادات", status);
    console.error("[company-settings] فشل حفظ إعدادات الشركة:", e);
    return jsonError("تعذر حفظ إعدادات الشركة.", 500);
  }
}
