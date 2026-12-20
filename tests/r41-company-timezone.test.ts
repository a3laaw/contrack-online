import { describe, expect, test } from "bun:test";
import { COMPANY_TIME_ZONE_KEY, DEFAULT_COMPANY_TIME_ZONE, formatCompanyIssueStamp, validateCompanyTimeZone } from "@/lib/company-localization";
import { resolveStoreValue, validateStoreValue } from "@/lib/settings-store-core";
import { buildGeneralLedgerHtml, type GlPdfData, type GlPdfOpts } from "@/lib/pdf/gl-html";
import { buildUnifiedSaveState, editFields, resolveFieldEdits, SAVE_PANEL_IDS } from "@/components/contrack/settings/save-hub";

const key = COMPANY_TIME_ZONE_KEY;

describe("R4.1 company timezone", () => {
  test("accepts supported named zones and rejects raw offsets or invalid values", () => {
    for (const zone of ["Asia/Kuwait", "Africa/Cairo", "America/Argentina/Buenos_Aires", "UTC"]) {
      expect(validateStoreValue(key, zone)).toEqual({ ok: true, value: zone });
    }
    for (const bad of ["", "Mars/Olympus", "+03:00", "GMT+3", "Asia/Kuwait%00", 3, null]) {
      expect(validateCompanyTimeZone(bad)).toBeNull();
      expect(validateStoreValue(key, bad).ok).toBe(false);
    }
  });

  test("defaults to Kuwait, reads stored source, and ignores invalid legacy data", () => {
    expect(resolveStoreValue(key, {})).toMatchObject({ value: DEFAULT_COMPANY_TIME_ZONE, source: "default" });
    expect(resolveStoreValue(key, { [key]: "Africa/Cairo" })).toMatchObject({ value: "Africa/Cairo", source: "stored" });
    expect(resolveStoreValue(key, { [key]: "Invalid/Zone" })).toMatchObject({ value: DEFAULT_COMPANY_TIME_ZONE, source: "default" });
    expect(resolveStoreValue("taxes.enabled", {})).toMatchObject({ value: false, source: "default" });
  });

  test("same instant can cross midnight, without changing the PDF body", () => {
    const data: GlPdfData = {
      account: { code: "1111", name: "النقدية", type: "asset", nature: "debit" },
      periodText: "2026-12-20",
      opening: 0,
      rows: [{ date: "2026-12-20", ref: "#5", desc: "اختبار", dims: "", debit: 2.125, credit: 0, balance: 2.125, side: "debit" }],
      totals: { debit: 2.125, credit: 0 }, closing: 2.125,
    };
    const config: GlPdfOpts = { company: { name: "شركة اختبار", address: "", phone: "", email: "" }, currency: "د.ك" };
    const instant = new Date("2026-12-20T21:30:00Z");
    const kw = formatCompanyIssueStamp(instant, DEFAULT_COMPANY_TIME_ZONE);
    const utc = formatCompanyIssueStamp(instant, "UTC");
    expect(kw).toBe("2026-12-21 00:30");
    expect(utc).toBe("2026-12-20 21:30");
    const defaultHtml = buildGeneralLedgerHtml(data, { ...config, issuedAt: kw });
    const customHtml = buildGeneralLedgerHtml(data, { ...config, issuedAt: utc });
    expect(defaultHtml).toContain(kw);
    expect(customHtml).toContain(utc);
    expect(defaultHtml.replace(kw, utc)).toBe(customHtml);
    expect(defaultHtml).toContain("2.125");
  });

  test("uses the fourth panel in unified save and preserves the existing endpoints", () => {
    const server = { timeZone: DEFAULT_COMPANY_TIME_ZONE };
    const draft = editFields(server, {}, "timeZone", "UTC");
    expect(resolveFieldEdits(server, draft)).toMatchObject({ count: 1, conflict: false });
    expect(resolveFieldEdits({ timeZone: "Africa/Cairo" }, draft).conflict).toBe(true);
    expect(resolveFieldEdits(server, {}).count).toBe(0);
    const payload = { changes: { [key]: "UTC" }, expected: { [key]: DEFAULT_COMPANY_TIME_ZONE } };
    const plan = buildUnifiedSaveState([
      { id: SAVE_PANEL_IDS.settings, ready: true, changedCount: 1, payload: { bankFeeAmount: 0.125 } },
      { id: SAVE_PANEL_IDS.companySettings, ready: true, changedCount: 1, payload },
    ]);
    expect(plan.plan).toMatchObject([
      { endpoint: "/api/settings", payload: { bankFeeAmount: 0.125 } },
      { endpoint: "/api/company-settings", payload },
    ]);
  });
});
