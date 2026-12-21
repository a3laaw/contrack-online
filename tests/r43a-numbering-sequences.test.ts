import { describe, expect, test } from "bun:test";
import { readCounter, VOUCHER_SERIES } from "@/lib/numbering-sequences-core";
import { canOpenView } from "@/components/contrack/nav-perms";
import { NAV_MODULES } from "@/components/contrack/nav-structure";

describe("R4.3A numbering configuration", () => {
  test("an absent counter is not a recorded zero, and an unrelated counter cannot fill the gap", () => {
    const rows = new Map([["voucher:PV", 0], ["voucher:RV", 37], ["customer:code", 11], ["journal:entry", 2]]);
    expect(readCounter(rows, "PV")).toEqual({ kind: "recorded", value: 0 });
    expect(readCounter(rows, "RV")).toEqual({ kind: "recorded", value: 37 });
    expect(readCounter(rows, "TV")).toEqual({ kind: "missing" });
    expect(readCounter(rows, "entry")).toEqual({ kind: "missing" });
    expect(VOUCHER_SERIES.map(({ prefix }) => prefix)).toEqual(["RV", "PV", "TV", "CV", "SD"]);
  });

  test("admin-only in both navigation and direct-view permissions", () => {
    const item = NAV_MODULES.find(m => m.id === "accounting")!.children.find(c => c.id === "cfg-sequences")!;
    expect(item).toMatchObject({ view: "numbering-sequences", adminOnly: true, groupLabel: "التهيئة" });
    expect(item.placeholder).toBeUndefined();
    expect(canOpenView("numbering-sequences", { isAdmin: false, permOn: () => true })).toBe(false);
    expect(canOpenView("numbering-sequences", { isAdmin: true, permOn: () => true })).toBe(true);
  });
});
