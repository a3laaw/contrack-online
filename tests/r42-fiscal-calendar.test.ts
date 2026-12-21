import { describe, expect, test } from "bun:test";
import { fiscalPeriodForDate, fiscalWindow } from "@/lib/fiscal-calendar";

describe("date-only fiscal boundaries", () => {
  test("calendar default matches the existing twelve monthly periods", () => {
    expect(fiscalWindow(2026)).toEqual({
      year: 2026, from: "2026-01-01", to: "2026-12-31", openingAsOf: "2025-12-31",
      months: ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"],
    });
    expect(fiscalPeriodForDate("2026-12-31")?.window.year).toBe(2026);
    expect(fiscalPeriodForDate("2027-01-01")?.window.year).toBe(2027);
  });

  test("the month prefix and fiscal-year label differ for a cross-year window", () => {
    const before = fiscalPeriodForDate("2026-06-30", 7)!;
    const after = fiscalPeriodForDate("2026-07-01", 7)!;
    expect(before.periodKey).toBe("2026-06");
    expect(before.window.year).toBe(2025);
    expect(before.window.to).toBe("2026-06-30");
    expect(after.window.from).toBe("2026-07-01");
    expect(after.window.openingAsOf).toBe(before.window.to);
    expect(after.window.months.slice(5, 8)).toEqual(["2026-12", "2027-01", "2027-02"]);
  });

  test("leap, non-leap and century boundaries preserve the closing/opening handoff", () => {
    for (const [year, day] of [[2023, 29], [2024, 28], [2099, 28], [2399, 29]]) {
      const end = `${year + 1}-02-${day}`;
      expect(fiscalWindow(year, 3).to).toBe(end);
      expect(fiscalWindow(year + 1, 3).openingAsOf).toBe(end);
      expect(fiscalPeriodForDate(end, 3)?.window.year).toBe(year);
    }
  });

  test("rejects unusable year, month and date shapes", () => {
    for (const value of ["", "2026-00-15", "2026-13-01", "2026-06other", "0000-12-31"]) {
      expect(fiscalPeriodForDate(value)).toBeNull();
    }
    expect(() => fiscalWindow(2026, 0)).toThrow(RangeError);
    expect(() => fiscalWindow(2026, 13)).toThrow(RangeError);
    expect(() => fiscalWindow(2026, 7.5)).toThrow(RangeError);
  });
});
