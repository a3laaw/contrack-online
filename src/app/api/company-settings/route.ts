import { NextRequest } from "next/server";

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
export async function GET(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;
  const result = await readCompanySettingsResolved();
  return ok(result);
}

export async function PUT(req: NextRequest) {
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;
  if (guard.user.role !== "admin" && guard.user.role !== "developer") {
    return jsonError("حفظ الإعدادات الموحدة للمدير والمطور فقط", 403);
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError("جسم الطلب ليس JSON صالحًا", 400);
  }
  const changes = (body as { changes?: unknown })?.changes;
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
    return jsonError("أرسل التغييرات بالشكل { changes: { المفتاح: القيمة } }", 400);
  }
  const changeMap = changes as Record<string, unknown>;
  // تحقق مفاتيح الحسابات الحقلي (S2-2) قبل أي كتابة — أي رفق يرفض الدفعة كلها
  const warnings: string[] = [];
  for (const [key, raw] of Object.entries(changeMap)) {
    const v = await validateAccountDefaultChange(key, raw);
    if (!v.ok) return jsonError(v.error || `قيمة غير صالحة للمفتاح «${key}»`, 400);
    warnings.push(...v.warnings);
  }
  try {
    const result = await writeCompanySettings(changeMap, guard.user.username);
    const after = await readCompanySettingsResolved();
    return ok({ written: result.written, warnings, audits: result.audits, ...after });
  } catch (e) {
    const status = (e as { status?: number })?.status;
    if (status) return jsonError(e instanceof Error ? e.message : "خطأ في حفظ الإعدادات", status);
    return jsonError(e instanceof Error ? e.message : "خطأ في حفظ الإعدادات", 500);
  }
}
