/** Tenant-private profile metadata, never a generic setting or document field. */
export const COMPANY_PROFILE_IDENTIFIERS_KEY = "company-profile.identifiers.v1";
export const COMPANY_IDENTIFIER_FIELDS = ["commercialRegistration", "businessCivilNumber", "taxRegistrationNumber"] as const;
export type CompanyIdentifierField = typeof COMPANY_IDENTIFIER_FIELDS[number];
export type CompanyIdentifiers = Record<CompanyIdentifierField, string>;
export type CompanyIdentifiersSnapshot = { version: number; identifiers: CompanyIdentifiers };
export type CompanyIdentifiersResponse = { companyId: number; snapshot: CompanyIdentifiersSnapshot; written?: number };
export const MAX_COMPANY_IDENTIFIER_LENGTH = 64;

export function blankCompanyIdentifiers(): CompanyIdentifiers {
  return { commercialRegistration: "", businessCivilNumber: "", taxRegistrationNumber: "" };
}

function hasExactKeys(raw: unknown, keys: readonly string[]): raw is Record<string, unknown> {
  return !!raw && typeof raw === "object" && !Array.isArray(raw)
    && Object.keys(raw).length === keys.length && keys.every((key) => Object.hasOwn(raw, key));
}

export function parseCompanyIdentifiers(raw: unknown): CompanyIdentifiers | null {
  if (!hasExactKeys(raw, COMPANY_IDENTIFIER_FIELDS)) return null;
  const result = blankCompanyIdentifiers();
  for (const key of COMPANY_IDENTIFIER_FIELDS) {
    const value = raw[key];
    if (typeof value !== "string" || value.length > MAX_COMPANY_IDENTIFIER_LENGTH
      || !/^[\p{L}\p{N} ._/-]*$/u.test(value)) return null;
    result[key] = value.trim();
  }
  return result;
}

function validVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function parseCompanyIdentifiersSave(raw: unknown) {
  if (!hasExactKeys(raw, ["expectedVersion", "identifiers"]) || !validVersion(raw.expectedVersion)
    || raw.expectedVersion === Number.MAX_SAFE_INTEGER) return null;
  const identifiers = parseCompanyIdentifiers(raw.identifiers);
  return identifiers ? { expectedVersion: raw.expectedVersion, identifiers } : null;
}

export function parseStoredCompanyIdentifiers(raw: unknown): CompanyIdentifiersSnapshot | null {
  if (!hasExactKeys(raw, ["version", "identifiers"]) || !validVersion(raw.version) || raw.version === 0) return null;
  const identifiers = parseCompanyIdentifiers(raw.identifiers);
  return identifiers ? { version: raw.version, identifiers } : null;
}
