/**
 * default-accounts-server.ts — دالة الحسم الواحدة للحسابات الافتراضية (الجولة S2 — إعادة الصياغة).
 *
 * القاعدة الصارمة من المالك (لا استثناء): ممنوع أي قراءة من company_settings أو
 * settings_audit داخل معاملة ترحيل ($transaction أو tx ممرَّر). سبب الإعادة: القراءة
 * داخل المعاملة على جدول غير مُطبَّق ترمي P2021، والـcatch في جافاسكربت لا يرجّع
 * معاملة بوستجرس ميتة (25P02 current transaction is aborted) — فكل استعلام بعدها
 * في المعاملة نفسها يفشل وكل ترحيل يرجع 500.
 *
 * لذلك الفصل هنا بنيوي لا اتفاقي:
 *  • دوال الحسم (resolvePostingAccountCodes / resolveDefaultAccountCode / Row)
 *    لا تستقبل عميل قاعدة بيانات إطلاقًا — تقرأ المخزن على اتصال عادي (db الجذري
 *    خارج أي معاملة) وتسقط على الأكواد الثابتة حرفيًا عند غياب الجدول (P2021/P2022)
 *    أو المفتاح — تُنادى في بداية مسار الترحيل أو قبل سطر $transaction مباشرة.
 *  • دوال الترحيل (voucher/cheque/invoice/subsidiary/journal/fiscal-close/posting-rules)
 *    تستقبل الأكواد المحسومة كمعامل (ResolvedAccountCodes) — ولا تستدعي داخلها أي
 *    دالة حسم أو companySetting. تمرير tx لدالة حسم صار خطأ ترجيعة (لا باراميتر عميل).
 *  • قراءة صفوف الحسابات نفسها (account.findFirst بالكود المحسوم) تبقى داخل المعاملة
 *    كما هي — قراءة دليل عادية لا علاقة لها بالمخزن.
 */

import "server-only";

import type { Prisma, PrismaClient } from "@prisma/client";

import {
  type AccountDefaultRole,
  ACCOUNT_DEFAULT_ROLES,
  accountSettingKey,
  resolveAccountCodeFromStore,
  validateStoreValue,
} from "./settings-store-core";
import { isStoreNotApplied, readStoredSettingRows, storedRowsToMap } from "./settings-store-server";
import { db } from "@/lib/db";
import { accountFitsRole, movementChangeWarning } from "./default-accounts-core";

type DbClient = Prisma.TransactionClient | PrismaClient;

/** الأكواد المحسومة للأدوار الثمانية — تُبنى قبل المعاملة وتُمرَّر لدوال الترحيل */
export type ResolvedAccountCodes = Record<AccountDefaultRole, string>;

/**
 * خريطة المخزن من الاتصال العادي حصرًا — هذه الدالة لا تُنادى بعميل معاملة أبدًا
 * (لا باراميتر عميل أصلًا في توقيعها) — الجدول غير مُطبَّق ⇒ {} فترجع الافتراضيات.
 */
async function storedMap(): Promise<Record<string, unknown>> {
  try {
    return storedRowsToMap(await readStoredSettingRows());
  } catch (e) {
    if (isStoreNotApplied(e)) return {};
    throw e;
  }
}

/**
 * حسم أكواد الأدوار الثمانية دفعة واحدة بقراءة مخزن واحدة على الاتصال العادي —
 * نقطة الدخول الوحيدة لمسارات الترحيل: تُنادى في بداية مسار الترحيل أو قبل سطر
 * $transaction مباشرة، ثم تُمرَّر قيمتها لدوال الترحيل كمعامل.
 */
export async function resolvePostingAccountCodes(): Promise<ResolvedAccountCodes> {
  const map = await storedMap();
  const out = {} as ResolvedAccountCodes;
  for (const role of ACCOUNT_DEFAULT_ROLES) out[role] = resolveAccountCodeFromStore(role, map).code;
  return out;
}

/** كود الحساب الافتراضي لدور — المخزن يفوز وإلا الكود الثابت القديم حرفيًا (اتصال عادي حصرًا) */
export async function resolveDefaultAccountCode(role: AccountDefaultRole): Promise<string> {
  return resolveAccountCodeFromStore(role, await storedMap()).code;
}

/**
 * الصف المُحسم للدور على الاتصال العادي حصرًا — خارج المعاملات (للقراءات التقريرية
 * والتحقق قبل المعاملة). دوال الترحيل تبحث عن صف الحساب بنفسها داخل المعاملة
 * بالكود المحسوم الممرَّر (قراءة دليل عادية).
 */
export async function resolveDefaultAccountRow(
  role: AccountDefaultRole,
  opts?: { isActive?: boolean; type?: string }
): Promise<Prisma.AccountGetPayload<{ select: { id: true; code: true; name: true; type: true; isActive: true; isLeaf: true; allowPosting: true } }> | null> {
  const code = await resolveDefaultAccountCode(role);
  return db.account.findFirst({
    where: {
      code,
      ...(opts?.isActive === undefined ? {} : { isActive: opts.isActive }),
      ...(opts?.type ? { type: opts.type } : {}),
    },
    select: { id: true, code: true, name: true, type: true, isActive: true, isLeaf: true, allowPosting: true },
  });
}

/** عدد أسطر الحركة المنشورة على حساب — أساس التحذير الصريح عند تغيير حساب عليه حركة */
export async function accountPostedMovementCount(client: DbClient, accountId: number): Promise<number> {
  if (!accountId || accountId <= 0) return 0;
  const agg = await client.journalLine.aggregate({
    where: { accountId, entry: { status: "posted" } },
    _count: { id: true },
  });
  return agg._count.id ?? 0;
}

// ==================== تحقق الحفظ — مفتاح حساب واحد (S2-2) ====================

export interface AccountDefaultChangeValidation {
  ok: boolean;
  /** رسالة الرفض العربية — الحفظ لا يجري عند وجودها (لا حفظ صامت) */
  error?: string;
  /** تحذيرات صريحة تُعرض للمستخدم مع نجاح الحفظ (تغيير حساب عليه حركة) */
  warnings: string[];
  value?: string;
}

/**
 * تحقق حفظ مفتاح accounts.* واحد فوق تحقق المخطط الشكلي — على الاتصال العادي حصرًا
 * (مسار /api/company-settings قبل أي كتابة): الحساب موجود، نشط، ورقة، يقبل الترحيل،
 * ونوعه مناسب للدور (accountFitsRole) — وعند تغيير حساب عليه حركة منشورة: تحذير
 * صريح بلا أثر رجعي (movementChangeWarning). المفاتيح غير الحسابية تمر (ok=true).
 */
export async function validateAccountDefaultChange(key: string, rawValue: unknown): Promise<AccountDefaultChangeValidation> {
  const role = ACCOUNT_DEFAULT_ROLES.find((r) => accountSettingKey(r) === key);
  if (!role) return { ok: true, warnings: [] };
  const v = validateStoreValue(key, rawValue);
  if (!v.ok) return { ok: false, error: v.error, warnings: [] };
  const code = v.value as string;
  const acc = await db.account.findFirst({
    where: { code },
    select: { id: true, code: true, name: true, type: true, isActive: true, isLeaf: true, allowPosting: true },
  });
  const fit = accountFitsRole(role, acc);
  if (!fit.ok) return { ok: false, error: fit.error, warnings: [] };
  const warnings: string[] = [];
  const beforeCode = resolveAccountCodeFromStore(role, storedRowsToMap(await readStoredSettingRows())).code;
  if (acc) {
    const movement = await accountPostedMovementCount(db, acc.id);
    const warn = movementChangeWarning(role, beforeCode, code, movement);
    if (warn) warnings.push(warn);
  }
  return { ok: true, warnings, value: code };
}
