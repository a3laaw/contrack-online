import { describe, expect, test } from "bun:test";
import {
  closeSubcontractorStatement,
  hasUnresolvedRetentionDates,
  isSubcontractorStatementDay,
  reconcileSubcontractorRetention,
  subcontractorRetentionDisplay,
  subcontractorRetentionWhere,
} from "@/lib/subcontractor-statement-core";
import type { StatementRow } from "@/lib/report-server";

const gross = { debit: 20, credit: 0, remaining: 20 };

describe("subcontractor statement retention display", () => {
  test.each([
    [0, 1, 19],
    [0.375, 0.625, 19.375],
    [1, 0, 20],
  ])("with %p KWD released only current retention and net payable change", (released, currentRetention, netAfterRetention) => {
    const display = subcontractorRetentionDisplay(gross.remaining, 1, released);
    expect({ ...gross, ...display }).toEqual({
      debit: 20, credit: 0, remaining: 20, currentRetention, netAfterRetention,
    });
  });

  test("subtracts retention from the remaining gross balance after payment", () => {
    expect(subcontractorRetentionDisplay(13.237, 1.037, 0.032)).toEqual({ currentRetention: 1.005, netAfterRetention: 12.232 });
  });

  test("a subcontract with no posted holdback keeps the existing amount payable", () => {
    expect(subcontractorRetentionDisplay(20, 0, 0)).toEqual({ currentRetention: 0, netAfterRetention: 20 });
  });
});

test("a debit net liability displays a reconciliation exception without inflating net", () => {
  expect(subcontractorRetentionDisplay(20, 1, 1.125)).toEqual({ currentRetention: -0.125, netAfterRetention: null });
});

test("opening is counted once and closing gross/net agree at the same cutoff", () => {
  const row = (date: string, debit: number, credit: number): StatementRow =>
    ({ date, debit, credit, ref: "", desc: "", balance: 0, kind: "move" });
  const moves = [row("2020-01-01", 20, 0), row("2020-01-12", 0, 2), row("2020-02-01", 0, 1)];
  const full = closeSubcontractorStatement(moves, "", "2020-01-31");
  const period = closeSubcontractorStatement(moves, "2020-01-10", "2020-01-31");
  expect(period.totals).toEqual({ opening: 20, debit: 0, credit: 2, remaining: 18 });
  expect(period.rows.map((r) => r.balance)).toEqual([20, 18]);
  expect(full.totals.remaining).toBe(18);
  expect(period.totals.remaining).toBe(full.totals.remaining);
  expect(subcontractorRetentionDisplay(period.totals.remaining, 1, 0)).toEqual({ currentRetention: 1, netAfterRetention: 17 });
});

test("retention filter binds tenant on each relation and posted cutoff without excluding reversals", () => {
  expect(subcontractorRetentionWhere(40, "2020-01-31")).toEqual({
    companyId: 40,
    account: { companyId: 40, code: { startsWith: "2122" } },
    entry: { companyId: 40, status: "posted", entryDate: { lte: "2020-01-31" } },
  });
});

test("typed 2122 fixture includes dated posted reversals but excludes drafts, other subcontract balances and other tenants", () => {
  const base = { tenant: 40, accountTenant: 40, entryTenant: 40, account: "2122", subContractId: 8 as number | null, status: "posted", date: "2020-01-01", dr: 0, cr: 1 };
  const ledger = [
    base,
    { ...base, status: "draft", cr: 12 },
    { ...base, subContractId: 9, cr: 6 },
    { ...base, tenant: 41, cr: 20 },
    { ...base, accountTenant: 41, cr: 21 },
    { ...base, entryTenant: 41, cr: 22 },
    { ...base, account: "2121", cr: 19 },
    { ...base, account: "212201", date: "2020-01-10", dr: 0.375, cr: 0 },
    { ...base, date: "2020-02-01", dr: 0.625, cr: 0 },
    { ...base, date: "2020-02-03", dr: 0, cr: 0.625 },
  ];
  // Interpret the deliberately small Prisma filter subset against in-memory
  // rows. A local API check separately exercises the real Prisma joins.
  function displayAt(asOf: string) {
    const where = subcontractorRetentionWhere(40, asOf);
    const account = where.account as { companyId: number; code: { startsWith: string } };
    const entry = where.entry as { companyId: number; status: string; entryDate: { lte: string } };
    const visible = ledger.filter((l) => l.tenant === where.companyId
      && l.accountTenant === account.companyId && l.account.startsWith(account.code.startsWith)
      && l.entryTenant === entry.companyId && l.status === entry.status && l.date <= entry.entryDate.lte);
    const groups = new Map<number | null, { subContractId: number | null; credit: number; debit: number }>();
    for (const line of visible) {
      const g = groups.get(line.subContractId) ?? { subContractId: line.subContractId, credit: 0, debit: 0 };
      g.credit += line.cr;
      g.debit += line.dr;
      groups.set(line.subContractId, g);
    }
    const { debit, credit, needsReconciliation } = reconcileSubcontractorRetention([...groups.values()], new Set([8]), new Set(), new Set([9]));
    expect(needsReconciliation).toBe(false);
    return subcontractorRetentionDisplay(20, credit, debit);
  }
  expect(displayAt("2020-01-05")).toEqual({ currentRetention: 1, netAfterRetention: 19 });
  expect(displayAt("2020-01-31")).toEqual({ currentRetention: 0.625, netAfterRetention: 19.375 });
  expect(displayAt("2020-02-02")).toEqual({ currentRetention: 0, netAfterRetention: 20 });
  expect(displayAt("2020-02-03")).toEqual({ currentRetention: 0.625, netAfterRetention: 19.375 });
});

test("a credit opening is applied once at the same cutoff with and without a start date", () => {
  const row = (date: string, debit: number, credit: number): StatementRow =>
    ({ date, debit, credit, ref: "", desc: "", balance: 0, kind: "move" });
  const moves = [row("2020-01-01", 0, 5), row("2020-01-12", 20, 0), row("2020-02-01", 0, 1)];
  const full = closeSubcontractorStatement(moves, "", "2020-01-31");
  const period = closeSubcontractorStatement(moves, "2020-01-10", "2020-01-31");
  expect(period.totals).toEqual({ opening: -5, debit: 20, credit: 0, remaining: 15 });
  expect(period.rows[0]).toMatchObject({ kind: "opening", debit: 0, credit: 5, balance: -5 });
  expect(period.rows.map((r) => r.balance)).toEqual([-5, 15]);
  expect(full.totals.remaining).toBe(15);
  expect(period.totals.remaining).toBe(full.totals.remaining);
  const periodDisplay = subcontractorRetentionDisplay(period.totals.remaining, 1, 0);
  const fullDisplay = subcontractorRetentionDisplay(full.totals.remaining, 1, 0);
  expect(periodDisplay.netAfterRetention).toBe(14);
  expect(periodDisplay.netAfterRetention).toBe(fullDisplay.netAfterRetention);
});

test.each([
  { subContractId: 12, debit: 0, credit: 2 }, // Currently cancelled, not yet reversed at cutoff.
  { subContractId: 99, debit: 0, credit: 3 }, // Deleted/nonexistent dimension.
  { subContractId: null, debit: 4, credit: 4 }, // Unassigned movements cannot offset by known party.
])("an unresolved 2122 balance demands reconciliation without attribution: %j", (orphan) => {
  const groups = [
    { subContractId: 8, debit: 0, credit: 1 },
    { subContractId: 9, debit: 0, credit: 10 },
    orphan,
  ];
  expect(reconcileSubcontractorRetention(groups, new Set([8]), new Set([12]), new Set([9]))).toEqual({
    debit: 0, credit: 1, needsReconciliation: true,
  });
});

test("a fully reversed cancelled balance does not contaminate the statement", () => {
  expect(reconcileSubcontractorRetention([
    { subContractId: 12, debit: 2, credit: 2 },
  ], new Set([8]), new Set([12]), new Set([9]))).toEqual({ debit: 0, credit: 0, needsReconciliation: false });
});

test("a cutoff excludes movements without a valid civil date and reports the exclusion", () => {
  const row = (date: string, debit: number, credit: number): StatementRow =>
    ({ date, debit, credit, ref: "", desc: "", balance: 0, kind: "move" });
  const moves = [row("", 42, 0), row("2020-02-31", 0, 5), row("2020-02-29", 10, 0)];
  const period = closeSubcontractorStatement(moves, "2020-02-01", "2020-03-05");
  expect(period.undatedMovementCount).toBe(2);
  expect(period.totals).toEqual({ opening: 0, debit: 10, credit: 0, remaining: 10 });
});

test("invalid dates on posted 2122 are excluded before comparison and flagged only when relevant", () => {
  const dates = ["2020-02-29", "2020-02-31", "", "z-unordered"];
  const invalid = dates.filter((date) => !isSubcontractorStatementDay(date));
  expect(invalid).toEqual(["2020-02-31", "", "z-unordered"]);
  const where = subcontractorRetentionWhere(40, "2020-03-04", invalid);
  expect(where.entry).toEqual({ companyId: 40, status: "posted", entryDate: { lte: "2020-03-04", notIn: invalid } });
  expect(hasUnresolvedRetentionDates([{ subContractId: 9 }], new Set([9]))).toBe(false);
  expect(hasUnresolvedRetentionDates([{ subContractId: 8 }], new Set([9]))).toBe(true);
  expect(hasUnresolvedRetentionDates([{ subContractId: 999 }], new Set([9]))).toBe(true);
  expect(hasUnresolvedRetentionDates([{ subContractId: null }], new Set([9]))).toBe(true);
});
