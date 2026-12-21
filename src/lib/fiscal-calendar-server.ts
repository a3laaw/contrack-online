import "server-only";
import type { Prisma } from "@prisma/client";
import { scopedCompanyId } from "@/lib/db";
import { DEFAULT_FISCAL_START_MONTH, LEGACY_ANNUAL_FILING_UNAVAILABLE, validFiscalStartMonth } from "./fiscal-calendar";

export const FISCAL_CONFIG_LOCKED = "تعديل بداية السنة متاح للشركات الجديدة فقط، ولمرة واحدة قبل بدء العمل.";

type Client = Pick<Prisma.TransactionClient, "$queryRaw" | "company">;

/** Company is the only durable source. It is part of the required core schema. */
export async function readFiscalCalendarConfig(client: Client): Promise<{ month: number; setupOpen: boolean }> {
  const companyId = await scopedCompanyId(client);
  const company = await client.company.findUnique({ where: { id: companyId }, select: { fiscalYearStartMonth: true, fiscalCalendarSetupOpen: true } });
  if (!validFiscalStartMonth(company?.fiscalYearStartMonth)) throw new Error("تعذر تحديد بداية السنة المالية للشركة.");
  return { month: company.fiscalYearStartMonth, setupOpen: company.fiscalCalendarSetupOpen };
}

export async function readFiscalStartMonth(client: Client): Promise<number> {
  return (await readFiscalCalendarConfig(client)).month;
}

/**
 * Serialize configuration against first fiscal use. Call inside a transaction; row lock
 * is tenant-specific and releases with it. Do not read optional company_settings here.
 */
export async function lockFiscalCalendar(tx: Client): Promise<number> {
  const companyId = await scopedCompanyId(tx);
  const [row] = await tx.$queryRaw<{ month: number }[]>`
    SELECT fiscal_year_start_month AS month FROM public.companies WHERE id = ${companyId} FOR UPDATE`;
  if (!validFiscalStartMonth(row?.month)) throw new Error("تعذر تحديد بداية السنة المالية للشركة.");
  return row.month;
}

export function requireLegacyAnnualFiling(startMonth: number): void {
  if (startMonth !== DEFAULT_FISCAL_START_MONTH) throw Object.assign(new Error(LEGACY_ANNUAL_FILING_UNAVAILABLE), { status: 409 });
}
