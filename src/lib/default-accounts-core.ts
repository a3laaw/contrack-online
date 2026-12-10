/**
 * default-accounts-core.ts — نواة الحسابات الافتراضية النقية (الجولة S2-2).
 * قرارات التحقق والتحذير بلا DB — فوق مخطط مفاتيح الحسابات في settings-store-core
 * (ACCOUNT_FALLBACK_CODES = الأكواد الثابتة الحالية — بلا إعداد = نفس الكود القديم حرفيًا).
 * القابلة للاختبار: tests/s2-default-accounts-core.test.ts.
 */

import {
  ACCOUNT_FALLBACK_CODES,
  ACCOUNT_ROLE_EXPECTED_TYPE,
  ACCOUNT_ROLE_LABELS,
  type AccountDefaultRole,
  resolveAccountCodeFromStore,
} from "./settings-store-core";

// ==================== تحقق الحفظ — الحساب مناسب للدور ====================

/** الحقول التي يحتاجها التحقق من صف الحساب */
export interface AccountFitFields {
  type: string;
  isActive: boolean;
  isLeaf: boolean;
  allowPosting: boolean;
}

export type AccountFitResult = { ok: true } | { ok: false; error: string };

/**
 * تحقق الحفظ (S2-2): الحساب موجود، نشط، ورقة، يقبل الترحيل، ونوعه مناسب للدور —
 * كل رسالة عربية تسمي الدور والنوع المتوقع. الحركة القائمة على الحساب لا تمنع
 * الحفظ — تُرجع تحذيرًا صريحًا (لا حفظ صامت) عبر movementChangeWarning.
 */
export function accountFitsRole(
  role: AccountDefaultRole,
  acc: AccountFitFields | null
): AccountFitResult {
  if (!acc) {
    return { ok: false, error: `الحساب المحدد لدور «${ACCOUNT_ROLE_LABELS[role]}» غير موجود في دليل الشركة.` };
  }
  if (!acc.isActive) {
    return { ok: false, error: `الحساب المحدد لدور «${ACCOUNT_ROLE_LABELS[role]}» معطل — اختر حسابًا نشطًا.` };
  }
  if (!acc.isLeaf) {
    return { ok: false, error: `الحساب المحدد لدور «${ACCOUNT_ROLE_LABELS[role]}» عقدة إجمالية لا ورقة — الترحيل على الأوراق حصرًا.` };
  }
  if (!acc.allowPosting) {
    return { ok: false, error: `الحساب المحدد لدور «${ACCOUNT_ROLE_LABELS[role]}» لا يقبل الترحيل.` };
  }
  const expected = ACCOUNT_ROLE_EXPECTED_TYPE[role];
  if (acc.type !== expected) {
    return {
      ok: false,
      error: `نوع الحساب المحدد لدور «${ACCOUNT_ROLE_LABELS[role]}» (${acc.type}) لا يناسب الدور — المتوقع ${expected}.`,
    };
  }
  return { ok: true };
}

// ==================== تحذير تغيير حساب عليه حركة ====================

/**
 * تحذير صريح (لا حفظ صامت) عند تغيير الحساب الافتراضي لدور عليه حركة منشورة:
 * القيود القائمة بلا أثر رجعي — الترحيلات الجديدة بعد الحفظ فقط تتبع الحساب الجديد.
 * الرسالة null عندما لا يوجد تغيير أو لا حركة أو كان الحساب الافتراضي هو نفسه.
 */
export function movementChangeWarning(
  role: AccountDefaultRole,
  beforeCode: string,
  afterCode: string,
  postedMovementCount: number
): string | null {
  if (beforeCode === afterCode) return null;
  if (!(postedMovementCount > 0)) return null;
  return (
    `تنبيه: دور «${ACCOUNT_ROLE_LABELS[role]}» عليه حركة منشورة (${postedMovementCount} سطرًا) — ` +
    `تغيير الحساب من ${beforeCode} إلى ${afterCode} لا أثر له رجعيًا: القيود القائمة تبقى كما هي ` +
    `والترحيلات الجديدة بعد الحفظ تتبع ${afterCode}.`
  );
}

// ==================== الكود الحتمي للسقوط ====================

/** كود الدور الافتراضي من قيم مخزنة — سقوط حرفي على الكود القديم (مرآة الاختبار) */
export function pickDefaultAccountCode(
  role: AccountDefaultRole,
  stored: Record<string, unknown>
): { code: string; source: "stored" | "default" } {
  return resolveAccountCodeFromStore(role, stored);
}

/** جدول السقوط الحرفي — للتوثيق والاختبار (جرد S2-0 §1) */
export const DEFAULT_ACCOUNT_FALLBACK_TABLE = ACCOUNT_FALLBACK_CODES;
