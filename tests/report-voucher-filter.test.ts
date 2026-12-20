import { describe, expect, test } from "bun:test";
import { treasuryVoucherTypes } from "@/lib/report-voucher-filter";

const all = ["receipt", "payment", "custody_return", "salary_deduction"];

describe("Treasury report voucher-type filter", () => {
  for (const option of all) {
    test(`selects only ${option}`, () => {
      expect(treasuryVoucherTypes(option)).toEqual([option]);
    });
  }

  test("keeps legacy grouped filters distinct from literal types", () => {
    expect(treasuryVoucherTypes("income")).toEqual(["receipt"]);
    expect(treasuryVoucherTypes("expenses")).toEqual(["payment", "custody_return", "salary_deduction"]);
  });

  for (const option of [undefined, "", "all", "unknown", "transfer"]) {
    test(`keeps the existing All scope for ${String(option)}`, () => {
      expect(treasuryVoucherTypes(option)).toEqual(all);
    });
  }
});
