import { describe, expect, test } from "bun:test";
import { ANNUAL_OBLIGATIONS_KEY, blankObligationReviews, parseObligationSave, parseSavedObligations } from "@/lib/annual-obligations-core";
import { resolveAllStoreValues, validateStoreValue } from "@/lib/settings-store-core";
import { canOpenView, isChildVisible } from "@/components/contrack/nav-perms";
import { NAV_MODULES } from "@/components/contrack/nav-structure";

describe("annual obligation configuration contract", () => {
  test("no default applicability, explicit states distinct, private key absent from generic settings", () => {
    const reviews = blankObligationReviews();
    expect(Object.values(reviews).map((r) => r.state)).toEqual(["not_reviewed", "not_reviewed", "not_reviewed"]);
    expect(resolveAllStoreValues({ [ANNUAL_OBLIGATIONS_KEY]: { version: 1, reviews } }).some((s) => s.key === ANNUAL_OBLIGATIONS_KEY)).toBe(false);
    expect(validateStoreValue(ANNUAL_OBLIGATIONS_KEY, reviews).ok).toBe(false);
    expect(parseSavedObligations({ version: 0, reviews })).toBeNull();
    expect(parseSavedObligations({ version: 1, reviews })).toEqual({ version: 1, reviews });
  });
  test("reject unknown fields including policy, amounts, and tenant identity", () => {
    const reviews = blankObligationReviews();
    const valid = { expectedVersion: 2, reviews: { ...reviews, zakat: { state: "applicable", note: "  Ref A  " }, nlst: { state: "not_applicable", note: "" } } };
    expect(parseObligationSave(valid)?.reviews.zakat.note).toBe("Ref A");
    for (const invalid of [null, { ...valid, companyId: 5 }, { ...valid, expectedVersion: "2" }, { ...valid, expectedVersion: -1 },
      { ...valid, reviews: { ...valid.reviews, foreign_tax: {} } }, { ...valid, reviews: { zakat: reviews.zakat } },
      { ...valid, reviews: { ...reviews, zakat: { state: "applicable", note: "", rate: 0.01 } } },
      { ...valid, reviews: { ...reviews, zakat: { state: "active", note: "" } } },
      { ...valid, reviews: { ...reviews, zakat: { state: "applicable", note: "x".repeat(401) } } },
      { ...valid, reviews: { ...reviews, zakat: { state: "applicable", note: "\u0000" } } }]) expect(parseObligationSave(invalid)).toBeNull();
  });
  test("configuration is admin-only in both navigation and direct-view checks", () => {
    const mod = NAV_MODULES.find(({ id }) => id === "accounting")!;
    const child = mod.children.find(({ id }) => id === "annual-obligations")!;
    expect(child).toMatchObject({ view: "annual-obligations", adminOnly: true, groupLabel: "التهيئة" });
    const gate = { isAdmin: false, isDeveloper: false, flagOn: () => true, permOn: () => true };
    expect(isChildVisible(child, gate)).toBe(false);
    expect(canOpenView("annual-obligations", gate)).toBe(false);
    expect(canOpenView("annual-obligations", { ...gate, isAdmin: true })).toBe(true);
  });
});
