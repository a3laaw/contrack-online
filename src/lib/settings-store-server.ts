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

import "server-only";
import { Prisma } from "@prisma/client";
import { FISCAL_START_MONTH_KEY, DEFAULT_FISCAL_START_MONTH, validFiscalStartMonth } from "./fiscal-calendar";
import { FISCAL_CONFIG_LOCKED, lockFiscalCalendar, readFiscalCalendarConfig } from "./fiscal-calendar-server";
import { db, forCompany } from "@/lib/db";
import { ANNUAL_OBLIGATIONS_KEY } from "./annual-obligations-core";
import { COMPANY_PROFILE_IDENTIFIERS_KEY } from "./company-profile-identifiers-core";
import { COMPANY_TIME_ZONE_KEY, DEFAULT_COMPANY_TIME_ZONE } from "./company-localization";
import {
  type CompanySettingsResolved,
  type SettingsAuditRecord,
  buildAuditRecord,
  COMPANY_SETTING_DEFS,
  resolveAllStoreValues,
  resolveStoreValue,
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
      where: { key: { notIn: [ANNUAL_OBLIGATIONS_KEY, COMPANY_PROFILE_IDENTIFIERS_KEY] } },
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

type SettingValue = string | boolean | number;
type SettingsClient = Pick<Prisma.TransactionClient, "companySetting" | "settingsAudit">;

function resolvedResponse(rows: StoredSettingRow[], applied: boolean, fiscal?: CompanySettingsResolved["fiscal"]): CompanySettingsResolved {
  const meta = new Map(rows.map((r) => [r.key, r]));
  const stored = storedRowsToMap(rows);
  delete stored[FISCAL_START_MONTH_KEY]; // The durable core column is the sole source.
  if (fiscal && fiscal.value !== DEFAULT_FISCAL_START_MONTH) stored[FISCAL_START_MONTH_KEY] = fiscal.value;
  const settings = resolveAllStoreValues(stored).map((s) => ({
    ...s,
    updatedBy: s.source === "stored" ? (meta.get(s.key)?.updatedBy ?? "") : "",
    updatedAt: s.source === "stored" ? (meta.get(s.key)?.updatedAt.toISOString() ?? null) : null,
  }));
  return { applied, settings, fiscal };
}

async function readRows(client: SettingsClient, key?: string): Promise<StoredSettingRow[]> {
  return client.companySetting.findMany({
    where: { key: key ?? { notIn: [ANNUAL_OBLIGATIONS_KEY, COMPANY_PROFILE_IDENTIFIERS_KEY] } },
    select: { key: true, value: true, updatedBy: true, updatedAt: true },
  });
}

async function requireAuditSchema(client: SettingsClient) {
  // Select every column because the existence of the table alone does not make saving safe.
  await client.settingsAudit.findFirst({ select: { id: true, companyId: true, key: true, before: true, after: true, by: true, at: true } });
}

function fiscalState(value: number, setupOpen: boolean, applied: boolean): NonNullable<CompanySettingsResolved["fiscal"]> {
  const editable = applied && value === DEFAULT_FISCAL_START_MONTH && setupOpen;
  return { value, editable, reason: !applied ? STORE_NOT_APPLIED_MESSAGE : editable ? "" : FISCAL_CONFIG_LOCKED };
}

/** No company setting is shown as editable until both settings tables are available. */
export async function readCompanySettingsResolved(companyId: number): Promise<CompanySettingsResolved> {
  const client = forCompany(companyId);
  const { month, setupOpen } = await readFiscalCalendarConfig(client);
  try {
    await requireAuditSchema(client);
    return resolvedResponse(await readRows(client), true, fiscalState(month, setupOpen, true));
  } catch (e) {
    if (!isStoreNotApplied(e)) throw e;
    return resolvedResponse([], false, fiscalState(month, setupOpen, false));
  }
}

/** Same availability/default rules as the settings card, but only read the timezone row. */
export async function readCompanyTimeZone(companyId: number): Promise<string> {
  const client = forCompany(companyId);
  try {
    await requireAuditSchema(client);
    const rows = await readRows(client, COMPANY_TIME_ZONE_KEY);
    const zone = resolveStoreValue(COMPANY_TIME_ZONE_KEY, storedRowsToMap(rows))?.value;
    return typeof zone === "string" ? zone : DEFAULT_COMPANY_TIME_ZONE;
  } catch (e) {
    if (!isStoreNotApplied(e)) throw e;
    return DEFAULT_COMPANY_TIME_ZONE;
  }
}

function settingsError(message: string, status: number) {
  return Object.assign(new Error(message), { status });
}

/** Settings, audit and the saved snapshot are one company-scoped transaction. */
export async function writeCompanySettings(
  companyId: number,
  changes: Record<string, unknown>,
  by: string,
  expected: Record<string, unknown> = {},
): Promise<{ written: number; audits: SettingsAuditRecord[] } & CompanySettingsResolved> {
  const validated = new Map<string, SettingValue>();
  const preconditions = new Map<string, SettingValue>();
  for (const [key, raw] of Object.entries(changes)) {
    const res = validateStoreValue(key, raw);
    if (!res.ok) throw settingsError(res.error, 400);
    validated.set(key, res.value);
  }
  for (const [key, raw] of Object.entries(expected)) {
    if (!validated.has(key)) throw settingsError("القيمة السابقة يجب أن تخص إعدادًا في الدفعة نفسها.", 400);
    const res = validateStoreValue(key, raw);
    if (!res.ok) throw settingsError(res.error, 400);
    preconditions.set(key, res.value);
  }

  const client = forCompany(companyId);
  for (let attempt = 0; ; attempt++) {
    try {
      return await client.$transaction(async (tx) => {
        // Same company lock as first posting, draft creation, fiscal seeding and tax declaration creation.
        // Under Read Committed the eligibility check sees the transaction that won the lock.
        let startMonth = await lockFiscalCalendar(tx);
        let { setupOpen } = await readFiscalCalendarConfig(tx);
        await requireAuditSchema(tx);
        const rows = await readRows(tx);
        const stored = storedRowsToMap(rows);
        const at = new Date();
        const audits: SettingsAuditRecord[] = [];
        for (const [key, value] of validated) {
          const effective = key === FISCAL_START_MONTH_KEY ? startMonth : resolveStoreValue(key, stored)?.value;
          const expectedValue = preconditions.get(key);
          if (expectedValue !== undefined && expectedValue !== effective && value !== effective) {
            throw settingsError("تغيّر الإعداد في جلسة أخرى. راجع القيمة الحالية قبل إعادة الحفظ.", 409);
          }
          if (key === FISCAL_START_MONTH_KEY) {
            if (!validFiscalStartMonth(value)) throw settingsError("شهر بداية السنة المالية غير صالح.", 400);
            if (value === startMonth) continue;
            if (startMonth !== DEFAULT_FISCAL_START_MONTH || !setupOpen) {
              throw settingsError(FISCAL_CONFIG_LOCKED, 409);
            }
            await tx.company.update({ where: { id: companyId }, data: { fiscalYearStartMonth: value, fiscalCalendarSetupOpen: false }, select: { id: true } });
            await tx.settingsAudit.create({ data: { key, before: startMonth, after: value, by, at } });
            audits.push(buildAuditRecord(companyId, key, startMonth, value, by, at));
            startMonth = value;
            setupOpen = false;
            continue;
          }
          const existing = rows.find((row) => row.key === key);
          if (existing?.value === value || (expectedValue !== undefined && effective === value)) continue;
          if (existing) {
            await tx.companySetting.updateMany({ where: { key }, data: { value, updatedBy: by, updatedAt: at } });
          } else {
            await tx.companySetting.create({ data: { key, value, updatedBy: by, updatedAt: at } });
          }
          await tx.settingsAudit.create({
            data: { key, before: existing?.value == null ? Prisma.DbNull : existing.value as Prisma.InputJsonValue, after: value, by, at },
          });
          audits.push(buildAuditRecord(companyId, key, existing?.value, value, by, at));
        }
        return { written: audits.length, audits, ...resolvedResponse(audits.length ? await readRows(tx) : rows, true, fiscalState(startMonth, setupOpen, true)) };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    } catch (e) {
      if (isStoreNotApplied(e)) throw settingsError(STORE_NOT_APPLIED_MESSAGE, 503);
      const code = (e as { code?: string })?.code;
      if (code !== "P2034" && code !== "P2002") throw e;
      if (attempt >= 2) throw settingsError("تعارض حفظ الإعدادات. أعد تحميل القيم وحاول مرة أخرى.", 409);
      // Re-read committed state on contention, including a competing first insert.
    }
  }
}

/** القيم الافتراضية المعلنة — للاستجابة قبل التطبيق والاختبارات */
export function defaultStoreValues(): Record<string, string | boolean | number> {
  const out: Record<string, string | boolean | number> = {};
  for (const d of COMPANY_SETTING_DEFS) out[d.key] = d.defaultValue;
  return out;
}
