import { describe, expect, test } from "bun:test";
import {
  closeSubcontractorStatement,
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
  expect(period.totals.opening).toBe(20);
  expect(period.rows.map((r) => r.balance)).toEqual([20, 18]);
  expect(full.totals.remaining).toBe(18);
  expect(period.totals.remaining).toBe(full.totals.remaining);
  expect(subcontractorRetentionDisplay(period.totals.remaining, 1, 0)).toEqual({ currentRetention: 1, netAfterRetention: 17 });
});

test("retention filter binds tenant on each relation, exact dimensions and posted cutoff without excluding reversals", () => {
  expect(subcontractorRetentionWhere(40, [8], "2020-01-31")).toEqual({
    companyId: 40,
    subContractId: { in: [8] },
    account: { companyId: 40, code: { startsWith: "2122" } },
    entry: { companyId: 40, status: "posted", entryDate: { lte: "2020-01-31" } },
  });
});

test("typed 2122 fixture includes dated posted reversals but excludes drafts, unassigned lines, and other tenants", () => {
  const base = { tenant: 40, accountTenant: 40, entryTenant: 40, account: "2122", subContractId: 8 as number | null, status: "posted", date: "2020-01-01", dr: 0, cr: 1 };
  const ledger = [
    base,
    { ...base, status: "draft", cr: 12 },
    { ...base, subContractId: null, cr: 5 },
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
    const where = subcontractorRetentionWhere(40, [8], asOf);
    const account = where.account as { companyId: number; code: { startsWith: string } };
    const entry = where.entry as { companyId: number; status: string; entryDate: { lte: string } };
    const dimensions = where.subContractId as { in: number[] };
    const visible = ledger.filter((l) => l.tenant === where.companyId
      && l.accountTenant === account.companyId && l.account.startsWith(account.code.startsWith)
      && l.entryTenant === entry.companyId && l.status === entry.status && l.date <= entry.entryDate.lte
      && l.subContractId !== null && dimensions.in.includes(l.subContractId));
    return subcontractorRetentionDisplay(20, visible.reduce((n,l) => n + l.cr, 0), visible.reduce((n,l) => n + l.dr, 0));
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
  expect(period.totals.opening).toBe(-5);
  expect(period.rows[0]).toMatchObject({ kind: "opening", debit: 0, credit: 5, balance: -5 });
  expect(period.rows.map((r) => r.balance)).toEqual([-5, 15]);
  expect(full.totals.remaining).toBe(15);
  expect(period.totals.remaining).toBe(full.totals.remaining);
  const periodDisplay = subcontractorRetentionDisplay(period.totals.remaining, 1, 0);
  const fullDisplay = subcontractorRetentionDisplay(full.totals.remaining, 1, 0);
  expect(periodDisplay.netAfterRetention).toBe(14);
  expect(periodDisplay.netAfterRetention).toBe(fullDisplay.netAfterRetention);
});
