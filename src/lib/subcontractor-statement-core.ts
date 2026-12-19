import type { Prisma } from "@prisma/client";
import { r3 } from "@/lib/contrack-core";
import type { StatementRow } from "@/lib/report-server";

export interface SubcontractorRetentionDisplay {
  currentRetention: number | null;
  netAfterRetention: number | null;
}

/** Display the posted liability. A debit balance is an exception, not extra payable. */
export function subcontractorRetentionDisplay(
  grossRemaining: number,
  postedRetentionCredits: number,
  postedRetentionDebits: number,
): SubcontractorRetentionDisplay {
  const currentRetention = r3(postedRetentionCredits - postedRetentionDebits);
  return { currentRetention, netAfterRetention: currentRetention < 0 ? null : r3(grossRemaining - currentRetention) };
}

/** Validate a civil date without allowing JavaScript to roll e.g. 31 February forward. */
export function isSubcontractorStatementDay(day: string): boolean {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

export function subcontractorRetentionLineScope(companyId: number) {
  return { companyId, account: { companyId, code: { startsWith: "2122" } } };
}

/** Posted 2122 lines through cutoff, excluding dates that failed civil-date validation. */
export function subcontractorRetentionWhere(
  companyId: number, asOf: string, invalidDates: string[] = [],
): Prisma.JournalLineWhereInput {
  return {
    ...subcontractorRetentionLineScope(companyId),
    entry: { companyId, status: "posted", entryDate: { lte: asOf, ...(invalidDates.length ? { notIn: invalidDates } : {}) } },
  };
}

/** Invalid dates matter unless every affected dimension belongs to another known subcontractor. */
export function hasUnresolvedRetentionDates(
  groups: { subContractId: number | null }[],
  otherContractIds: ReadonlySet<number>,
): boolean {
  return groups.some(({ subContractId }) => subContractId === null || !otherContractIds.has(subContractId));
}

export function reconcileSubcontractorRetention(
  buckets: { subContractId: number | null; debit: number; credit: number }[],
  activeIds: ReadonlySet<number>,
  cancelledIds: ReadonlySet<number>,
  knownCompanyIds: ReadonlySet<number>,
) {
  let debit = 0;
  let credit = 0;
  let needsReconciliation = false;
  for (const bucket of buckets) {
    const { subContractId: id } = bucket;
    if (id === null) {
      // With no dimension, opposite movements may belong to different parties.
      if (bucket.debit !== 0 || bucket.credit !== 0) needsReconciliation = true;
    } else if (activeIds.has(id)) {
      debit += bucket.debit;
      credit += bucket.credit;
    } else if ((cancelledIds.has(id) || !knownCompanyIds.has(id)) && r3(bucket.credit - bucket.debit) !== 0) {
      needsReconciliation = true;
    }
  }
  return { debit: r3(debit), credit: r3(credit), needsReconciliation };
}

/** Close the statement from its ordered movements; the synthetic opening line is counted once. */
export function closeSubcontractorStatement(moves: StatementRow[], from: string, asOf: string) {
  const dated = moves.filter((row) => isSubcontractorStatementDay(row.date));
  const undatedMovementCount = moves.length - dated.length;
  const throughCutoff = dated.filter((row) => row.date <= asOf);
  const before = from ? throughCutoff.filter((row) => row.date < from) : [];
  const opening = r3(before.reduce((net, row) => net + row.debit - row.credit, 0));
  const rows = from ? throughCutoff.filter((row) => row.date >= from) : throughCutoff;
  if (from) {
    rows.unshift({
      date: from, ref: "", desc: "رصيد أول الفترة",
      debit: Math.max(opening, 0), credit: Math.max(-opening, 0),
      balance: opening, kind: "opening",
    });
  }
  let remaining = 0;
  let debit = 0;
  let credit = 0;
  const balances = rows.map((row) => {
    remaining = r3(remaining + row.debit - row.credit);
    if (row.kind !== "opening") {
      debit = r3(debit + row.debit);
      credit = r3(credit + row.credit);
    }
    return { ...row, balance: remaining };
  });
  return { rows: balances, totals: { debit, credit, remaining, opening }, undatedMovementCount };
}
