import { describe, expect, test } from "bun:test";
import { blankCompanyIdentifiers, COMPANY_PROFILE_IDENTIFIERS_KEY as KEY, parseCompanyIdentifiers, parseCompanyIdentifiersSave, parseStoredCompanyIdentifiers } from "@/lib/company-profile-identifiers-core";
import { resolveAllStoreValues, validateStoreValue } from "@/lib/settings-store-core";
import { buildUnifiedSaveState, SAVE_PANEL_IDS } from "@/components/contrack/settings/save-hub";

const blank = blankCompanyIdentifiers();
const draft = { commercialRegistration: " 00045-A ", businessCivilNumber: "١٢٣٤٥٦", taxRegistrationNumber: "TN/44" };

describe("company profile identifiers", () => {
  test("all three are optional, preserve leading zeros and Arabic digits", () => {
    expect(parseCompanyIdentifiers(blank)).toEqual(blank);
    expect(parseCompanyIdentifiers(draft)).toEqual({ ...draft, commercialRegistration: "00045-A" });
    expect(parseStoredCompanyIdentifiers({ version: 0, identifiers: blank })).toBeNull();
    expect(parseStoredCompanyIdentifiers({ version: 1, identifiers: blank })).toEqual({ version: 1, identifiers: blank });
  });
  test("save accepts only bounded text, known fields, and a numeric expected revision", () => {
    expect(parseCompanyIdentifiersSave({ expectedVersion: 0, identifiers: blank })).not.toBeNull();
    expect(parseCompanyIdentifiersSave({ expectedVersion: "0", identifiers: blank })).toBeNull();
    expect(parseCompanyIdentifiersSave({ expectedVersion: 0, identifiers: blank, companyId: 99 })).toBeNull();
    expect(parseCompanyIdentifiers({ ...blank, personalCivilId: "92" })).toBeNull();
    for (const invalid of [15, "x".repeat(65), "two\nlines", "A\u202eB", "<A>"])
      expect(parseCompanyIdentifiers({ ...blank, businessCivilNumber: invalid })).toBeNull();
  });
  test("private key stays out of the generic settings and has its own unified-save endpoint", () => {
    expect(resolveAllStoreValues({ [KEY]: draft }).some((x) => x.key === KEY)).toBe(false);
    expect(validateStoreValue(KEY, draft).ok).toBe(false);
    const payload = { expectedVersion: 0, identifiers: blank };
    expect(buildUnifiedSaveState([{ id: SAVE_PANEL_IDS.companyIdentifiers, ready: true, changedCount: 1, payload }]).plan[0])
      .toEqual({ id: SAVE_PANEL_IDS.companyIdentifiers, changedCount: 1, payload, endpoint: "/api/company-profile-identifiers" });
  });
});
