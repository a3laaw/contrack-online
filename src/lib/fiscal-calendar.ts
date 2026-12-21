/** Accounting date-only rules. An FY label is the calendar year in which it starts. */
export const DEFAULT_FISCAL_START_MONTH = 1;
export const FISCAL_START_MONTH_KEY = "localization.fiscalYearStartMonth";
export const LEGACY_ANNUAL_FILING_UNAVAILABLE = "الإقرارات السنوية الحالية متاحة فقط للشركات التي تبدأ سنتها المالية في يناير. لم تُضبط بعد قواعد الإقرار لهذه السنة المالية.";

export function validFiscalStartMonth(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 12;
}

export interface FiscalWindow {
  year: number;
  from: string;
  to: string;
  openingAsOf: string;
  months: string[];
}

function monthKey(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function fiscalWindow(year: number, startMonth = DEFAULT_FISCAL_START_MONTH): FiscalWindow {
  if (!Number.isInteger(year) || year < 2 || year > 9998 || !Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
    throw new RangeError("السنة المالية أو شهر بدايتها غير صالح.");
  }
  const months = Array.from({ length: 12 }, (_, i) => monthKey(year + Math.floor((startMonth - 1 + i) / 12), (startMonth - 1 + i) % 12 + 1));
  const priorYear = startMonth === 1 ? year - 1 : year;
  const priorMonth = startMonth === 1 ? 12 : startMonth - 1;
  const endYear = startMonth === 1 ? year : year + 1;
  return {
    year,
    from: `${months[0]}-01`,
    to: `${months[11]}-${daysInMonth(endYear, priorMonth)}`,
    openingAsOf: `${monthKey(priorYear, priorMonth)}-${daysInMonth(priorYear, priorMonth)}`,
    months,
  };
}

/** The period key is the calendar month; its fiscal-year label need not match the prefix. */
export function fiscalPeriodForDate(date: string, startMonth = DEFAULT_FISCAL_START_MONTH) {
  const month = /^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/.exec(date);
  if (!month) return null;
  const year = Number(month[1]);
  const fiscalYear = year - Number(Number(month[2]) < startMonth);
  if (fiscalYear < 2 || fiscalYear > 9998) return null;
  return { periodKey: `${month[1]}-${month[2]}`, window: fiscalWindow(fiscalYear, startMonth) };
}

/** Common validation for all statement/XBRL entry points before the builder runs. */
export function financialStatementAsOfError(date: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && fiscalPeriodForDate(date)
    ? null : "تاريخ القوائم (حتى) مطلوب بصيغة YYYY-MM-DD.";
}
