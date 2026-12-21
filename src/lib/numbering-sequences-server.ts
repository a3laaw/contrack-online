import "server-only";
import type { Prisma } from "@prisma/client";
import { readCounter, VOUCHER_SERIES, type DocumentSequence, type NumberingSnapshot } from "./numbering-sequences-core";

type ReadClient = Pick<Prisma.TransactionClient, "numberSequence" | "voucher" | "invoice" | "journalEntry">;
const issuedPrefixes = [...VOUCHER_SERIES.map((s) => s.prefix), "BT", "INV"];
const invoiceSelect = { invoiceNumber: true, state: true, status: true, legacy: true } as const;
type InvoiceEvidence = { invoiceNumber: string; state: string; status: string; legacy: boolean };
function invoiceReference(row: InvoiceEvidence | null) {
  if (!row) return null;
  const tags = [row.state];
  if (row.status === "void") tags.push("ملغاة");
  if (row.legacy) tags.push("أرشيفية");
  return { number: row.invoiceNumber, state: tags.filter(Boolean).join("، ") };
}

/** Read from a client already fixed to the authenticated company. Never allocates anything. */
export async function readNumberingSnapshot(tx: ReadClient): Promise<NumberingSnapshot> {
  const [counterRows, voucherRows, receiptGroup, invoice, issuedInvoice, assignedJournal, postedJournal] = await Promise.all([
    tx.numberSequence.findMany({ where: { name: { in: issuedPrefixes.map((p) => `voucher:${p}`) } }, select: { name: true, lastNo: true } }),
    Promise.all(VOUCHER_SERIES.map(({ id, prefix }) => tx.voucher.findFirst({
      where: { vtype: id, voucherNumber: { startsWith: `${prefix}-` } }, orderBy: { id: "desc" },
      select: { voucherNumber: true, cancelled: true },
    }))),
    tx.voucher.findFirst({
      where: { vtype: "receipt", receiptGroupRef: { startsWith: "BT-" } }, orderBy: { id: "desc" },
      select: { receiptGroupRef: true },
    }),
    tx.invoice.findFirst({ where: { invoiceNumber: { startsWith: "INV-" } }, orderBy: { id: "desc" }, select: invoiceSelect }),
    tx.invoice.findFirst({
      where: { invoiceNumber: { startsWith: "INV-" }, state: "معتمد", legacy: false, entryId: { not: null } },
      orderBy: { id: "desc" }, select: invoiceSelect,
    }),
    tx.journalEntry.findFirst({ orderBy: { entryNo: "desc" }, select: { entryNo: true, status: true } }),
    tx.journalEntry.findFirst({ where: { status: "posted" }, orderBy: { entryNo: "desc" }, select: { entryNo: true, status: true } }),
  ]);
  const counters = new Map(counterRows.map(({ name, lastNo }) => [name, lastNo]));
  const documents: DocumentSequence[] = VOUCHER_SERIES.map((series, i) => {
    const row = voucherRows[i];
    return {
      id: series.id, title: series.title, format: `${series.prefix}-####`, usage: series.usage,
      counter: readCounter(counters, series.prefix),
      latestSaved: row ? { number: row.voucherNumber, state: row.cancelled ? "ملغى" : "محفوظ" } : null,
    };
  });
  documents.push({
    id: "receipt-group", title: "مراجع القبض المجمّع", format: "BT-####",
    usage: "مرجع للمجموعة؛ لكل سند فيها رقم قبض مستقل.",
    counter: readCounter(counters, "BT"),
    latestSaved: receiptGroup ? { number: receiptGroup.receiptGroupRef, state: "مرجع محفوظ على سند قبض" } : null,
  }, {
    id: "invoice", title: "الفواتير", format: "INV-####",
    usage: "عدّاد مشترك للفواتير اليدوية والمبيعات والصيانة. قد تحمل المسودة رقمًا، وقد تتغيّر قيمة العدّاد عند الإصدار.",
    counter: readCounter(counters, "INV"),
    latestSaved: invoiceReference(invoice), latestLedgerIssue: invoiceReference(issuedInvoice),
  });
  return { documents, journal: { greatestAssigned: assignedJournal, greatestPosted: postedJournal } };
}
