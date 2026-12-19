import type { Prisma } from "@prisma/client";
import { r3 } from "@/lib/contrack-core";
import type { StatementRow } from "@/lib/report-server";

export interface SubcontractorRetentionDisplay {
  currentRetention: number;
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

/** Account 2122, including its children, with a known subcontract dimension. */
export function subcontractorRetentionWhere(
  companyId: number,
  subContractIds: number[],
  asOf: string,
): Prisma.JournalLineWhereInput {
  return {
    companyId,
    subContractId: { in: subContractIds },
    account: { companyId, code: { startsWith: "2122" } },
    entry: { companyId, status: "posted", entryDate: { lte: asOf } },
  };
}

/** Close the statement from its ordered movements; the synthetic opening line is counted once. */
export function closeSubcontractorStatement(moves: StatementRow[], from: string, asOf: string) {
  const throughCutoff = moves.filter((row) => !row.date || row.date <= asOf);
  const before = from ? throughCutoff.filter((row) => row.date && row.date < from) : [];
  const opening = r3(before.reduce((net, row) => net + row.debit - row.credit, 0));
  const rows = from ? throughCutoff.filter((row) => !row.date || row.date >= from) : throughCutoff;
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
    debit = r3(debit + row.debit);
    credit = r3(credit + row.credit);
    return { ...row, balance: remaining };
  });
  return { rows: balances, totals: { debit, credit, remaining, opening } };
}
