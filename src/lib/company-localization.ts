export const COMPANY_TIME_ZONE_KEY = "localization.timeZone" as const;
export const DEFAULT_COMPANY_TIME_ZONE = "Asia/Kuwait";

/** Named region/city identifiers (including multi-part IDs), or UTC. Never offsets. */
export function validateCompanyTimeZone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  if (name.length > 64 || !/^(?:UTC|[A-Za-z_][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+)$/.test(name)) return null;
  try {
    // Some runtimes defer the validation until the formatter is used.
    new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions();
    return name;
  } catch {
    return null;
  }
}

/** Presentation only: this must never supply or convert a ledger business date. */
export function formatCompanyIssueStamp(instant: Date, timeZone: string): string {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(instant);
  return `${d} ${hm}`;
}
