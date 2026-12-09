/**
 * default-accounts-server.ts — دالة الحسم الواحدة للحسابات الافتراضية (الجولة S2-2).
 * resolveDefaultAccountCode(client, role) تقرأ مفتاح accounts.<role> من مخزن الإعدادات
 * (settings-store-server — الجدول غير المُطبَّق يعيد الافتراضي) وتسقط على الكود الثابت
 * الحالي حرفيًا (ACCOUNT_FALLBACK_CODES) — فشركة لم تلمس الإعدادات تعمل كما كانت.
 * دوال الحسم (resolveDefaultAccountCode/Row) لا تستورد db — العميل يمرر من المستدعي
 * داخل معاملته؛ وتحقق الحفظ (validateAccountDefaultChange) وحده يستخدم db محصور الجلسة.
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

/** قراءة مفاتيح accounts.* المخزنة عبر أي عميل (معاملة أو قاعدة) — غير مُطبَّق ⇒ {} */
async function storedMap(client: DbClient): Promise<Record<string, unknown>> {
  try {
    const rows = await client.companySetting.findMany({ select: { key: true, value: true } });
    const out: Record<string, unknown> = {};
    for (const r of rows) out[r.key] = r.value;
    return out;
  } catch (e) {
    if (isStoreNotApplied(e)) return {};
    throw e;
  }
}

/** كود الحساب الافتراضي لدور — المخزن يفوز وإلا الكود الثابت القديم حرفيًا */
export async function resolveDefaultAccountCode(client: DbClient, role: AccountDefaultRole): Promise<string> {
  const { code } = resolveAccountCodeFromStore(role, await storedMap(client));
  return code;
}

/** الصف المُحسم للدور — بلا إعداد نفس استعلام الكود القديم حرفيًا */
export async function resolveDefaultAccountRow(
  client: DbClient,
  role: AccountDefaultRole,
  opts?: { isActive?: boolean; type?: string }
): Promise<Prisma.AccountGetPayload<{ select: { id: true; code: true; name: true; type: true; isActive: true; isLeaf: true; allowPosting: true } }> | null> {
  const code = await resolveDefaultAccountCode(client, role);
  return client.account.findFirst({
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
 * تحقق حفظ مفتاح accounts.* واحد فوق تحقق المخطط الشكلي:
 * الحساب موجود، نشط، ورقة، يقبل الترحيل، ونوعه مناسب للدور (accountFitsRole) —
 * وعند تغيير حساب عليه حركة منشورة: تحذير صريح بلا أثر رجعي (movementChangeWarning).
 * المفاتيح غير الحسابية تمر (ok=true) — تحققها المخطط في النواة.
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
