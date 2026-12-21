// These definitions describe current issuance, not a new numbering policy.
export const VOUCHER_SERIES = [
  { id: "receipt", title: "سندات القبض", prefix: "RV", usage: "عدّاد واحد للقبض الفردي وأسطر القبض المجمّع." },
  { id: "payment", title: "سندات الصرف", prefix: "PV", usage: "يشمل الصرف ومدفوعات الرواتب وصرف العهد والسلف." },
  { id: "transfer", title: "سندات التحويل", prefix: "TV", usage: "خاص بسندات التحويل، دون مراجع القبض المجمّع." },
  { id: "custody_return", title: "مرتجعات العهد", prefix: "CV", usage: "لردّ العهد فقط؛ مراجع التسويات اليومية منفصلة." },
  { id: "salary_deduction", title: "خصم من راتب", prefix: "SD", usage: "لخصم السلف من الراتب، لا لدفعات الرواتب." },
] as const;

export type CounterSnapshot = { kind: "missing" } | { kind: "recorded"; value: number };
export type DocumentReference = { number: string; state: string };
export type DocumentSequence = {
  id: string;
  title: string;
  format: string;
  usage: string;
  counter: CounterSnapshot;
  latestSaved: DocumentReference | null;
  latestLedgerIssue?: DocumentReference | null;
};
export type JournalReference = { entryNo: number; status: string };
export type NumberingSnapshot = {
  documents: DocumentSequence[];
  journal: { greatestAssigned: JournalReference | null; greatestPosted: JournalReference | null };
};
export type NumberingResponse = NumberingSnapshot & { companyId: number };

export function readCounter(rows: ReadonlyMap<string, number>, prefix: string): CounterSnapshot {
  const value = rows.get(`voucher:${prefix}`);
  return value === undefined ? { kind: "missing" } : { kind: "recorded", value };
}
