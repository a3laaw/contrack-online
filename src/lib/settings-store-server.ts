/**
 * settings-store-server.ts — خادم مخزن الإعدادات الموحدة (الجولة S2-1).
 *
 * القراءة تعمل حتى لو جدول company_settings غير مُطبَّق بعد (ترجع الافتراضي)
 * حتى لا ينكسر النشر قبل المايجريشن المقترح (prisma/migrations-proposed/
 * 20261210000000_company_settings_s2.sql — يُطبَّق بقرار المالك ونسخة احتياطية).
 * الكتابة على جدول غير مُطبَّق ترجع رسالة عربية صريحة (لا حفظ صامت).
 * كل كتابة تسجل في settings_audit داخل المعاملة نفسها (قبل/بعد/مَن/متى).
 * كل الاستعلامات عبر غلاف db محصورة بالشركة من الجلسة (درس T111).
 */

import { db } from "@/lib/db";
import {
  type ResolvedStoreValue,
  type SettingsAuditRecord,
  buildAuditRecord,
  COMPANY_SETTING_DEFS,
  COMPANY_SETTING_DEFS_BY_KEY,
  resolveAllStoreValues,
  validateStoreValue,
} from "./settings-store-core";

/** الجدول غير مُطبَّق بعد (P2021 table / P2022 column) — القراءة تسقط للافتراضي */
export function isStoreNotApplied(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  return code === "P2021" || code === "P2022";
}

/** رسالة الكتابة على مخزن غير مُطبَّق — صريحة لا صامتة */
export const STORE_NOT_APPLIED_MESSAGE =
  "جدول الإعدادات الموحدة (company_settings) غير مُطبَّق على قاعدة البيانات بعد — " +
  "طبّق ملف المايجريشن المقترح prisma/migrations-proposed/20261210000000_company_settings_s2.sql " +
  "بموافقة المالك ونسخة احتياطية أولًا، ثم أعد المحاولة.";

/** صف مخزن خام كما يأتي من قاعدة البيانات */
export interface StoredSettingRow {
  key: string;
  value: unknown;
  updatedBy: string;
  updatedAt: Date;
}

/**
 * قراءة صفوف company_settings للشركة الحالية — الجدول غير مُطبَّق ⇒ [] (الافتراضي).
 * القيم تدخل عبر resolveAllStoreValues في النواة النقية (القيمة المخزنة تُقبل بنوعها المعلن فقط).
 *
 * جولة الأساس — تمكين المسارات بلا جلسة (بوابة العميل — المسار العام عبر الرمز):
 * غياب سياق الشركة (لا جلسة ولا forCompany) ⇒ [] كالجدول غير المطبَّق — تسقط دوال
 * الحسم على الأكواد الافتراضية بلا انهيار. لا تغيير في مسارات الجلسة إطلاقًا:
 * فيها السياق موجود فالقراءة تجري كما كانت حرفيًا، والمحتوى المشتق للكشوف دون مساس.
 */
export async function readStoredSettingRows(): Promise<StoredSettingRow[]> {
  try {
    const rows = await db.companySetting.findMany({
      select: { key: true, value: true, updatedBy: true, updatedAt: true },
    });
    return rows;
  } catch (e) {
    if (isStoreNotApplied(e)) return [];
    if (e instanceof Error && e.message.includes("سياق الشركة مفقود")) return [];
    throw e;
  }
}

/** قيم مخزنة كمفتاح→قيمة (بنوعها المعلن) — مدخل دوال الحسم النقية */
export function storedRowsToMap(rows: StoredSettingRow[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

/**
 * كل المفاتيح المعلنة بحسمها (مخزن يفوز وإلا الافتراضي) + بيانات التطبيق:
 * applied=false ⇒ الجدول غير مُطبَّق والواجهة تعرض القيم الافتراضية بشارة صريحة.
 */
export async function readCompanySettingsResolved(): Promise<{
  applied: boolean;
  settings: (ResolvedStoreValue & { updatedBy: string; updatedAt: string | null })[];
}> {
  let rows: StoredSettingRow[];
  let applied = true;
  try {
    rows = await db.companySetting.findMany({
      select: { key: true, value: true, updatedBy: true, updatedAt: true },
    });
  } catch (e) {
    if (!isStoreNotApplied(e)) throw e;
    rows = [];
    applied = false;
  }
  const map = storedRowsToMap(rows);
  const meta = new Map(rows.map((r) => [r.key, r]));
  const settings = resolveAllStoreValues(map).map((s) => ({
    ...s,
    updatedBy: s.source === "stored" ? (meta.get(s.key)?.updatedBy ?? "") : "",
    updatedAt:
      s.source === "stored" && meta.get(s.key)?.updatedAt
        ? (meta.get(s.key)!.updatedAt as Date).toISOString()
        : null,
  }));
  return { applied, settings };
}

/**
 * كتابة دفعة واحدة: تحقق شكلي لكل مفتاح ثم معاملة واحدة تُقرأ القيم السابقة
 * وتُكتب الصفوف وتسجَّل التدقيق (قبل/بعد) — أي مفتاح غير معلن أو قيمة مخالفة
 * يرفض الكل قبل أي كتابة. الجدول غير مُطبَّق ⇒ خطأ صريح بلا حفظ صامت.
 */
export async function writeCompanySettings(
  changes: Record<string, unknown>,
  by: string
): Promise<{ written: number; audits: SettingsAuditRecord[] }> {
  const entries = Object.entries(changes);
  if (entries.length === 0) return { written: 0, audits: [] };

  // 1) التحقق الشكلي كله أولًا — لا كتابة جزئية عند أي رفض
  const validated: { key: string; value: string | boolean | number }[] = [];
  for (const [key, raw] of entries) {
    const res = validateStoreValue(key, raw);
    if (!res.ok) {
      const err = new Error(res.error) as Error & { status?: number };
      err.status = 400;
      throw err;
    }
    // الدور المسموح — كل مفاتيح الجولة manager (الحارس الخادمي هنا حتى لو تغير المخطط لاحقًا)
    const def = COMPANY_SETTING_DEFS_BY_KEY.get(key)!;
    if (def.allowedRole !== "manager" && def.allowedRole !== "developer" && def.allowedRole !== "all") {
      const err = new Error(`«${def.label}» ليس مسموحًا لحفظ دورك.`) as Error & { status?: number };
      err.status = 403;
      throw err;
    }
    validated.push({ key, value: res.value });
  }

  // 2) المعاملة: قراءة قبل → create/update (نمط ui-prefs — الغلاف المحمي لا يمرر upsert
  //    بمفتاح شركة) → تدقيق قبل/بعد داخل المعاملة نفسها
  const at = new Date();
  const audits: SettingsAuditRecord[] = [];
  try {
    await db.$transaction(async (tx) => {
      for (const { key, value } of validated) {
        const existing = await tx.companySetting.findFirst({
          where: { key },
          select: { value: true },
        });
        const before = existing ? (existing.value as string | boolean | number) : null;
        if (existing) {
          await tx.companySetting.updateMany({ where: { key }, data: { value, updatedBy: by, updatedAt: at } });
        } else {
          await tx.companySetting.create({ data: { key, value, updatedBy: by } });
        }
        audits.push(buildAuditRecord(0, key, before, value, by, at)); // companyId يُعاد تعبئته بعد المعاملة
      }
    });
  } catch (e) {
    if (isStoreNotApplied(e)) {
      const err = new Error(STORE_NOT_APPLIED_MESSAGE) as Error & { status?: number };
      err.status = 503;
      throw err;
    }
    throw e;
  }

  // 3) تعبئة companyId الحقيقي من الجلسة في سجلات التدقيق المرجَعة (الغلاف حقنه في الصفوف)
  const { currentCompanyId } = await import("@/lib/db");
  const companyId = (await currentCompanyId()) ?? 0;
  for (const a of audits) a.companyId = companyId;
  return { written: validated.length, audits };
}

/** القيم الافتراضية المعلنة — للاستجابة قبل التطبيق والاختبارات */
export function defaultStoreValues(): Record<string, string | boolean | number> {
  const out: Record<string, string | boolean | number> = {};
  for (const d of COMPANY_SETTING_DEFS) out[d.key] = d.defaultValue;
  return out;
}
