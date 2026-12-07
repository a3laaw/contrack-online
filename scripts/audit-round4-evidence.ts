// audit-round4-evidence.ts — ج evidence جولة 4 (قراءة حصرًا — لا تعديل أي صف):
// يثبت جذور P0-1..P0-3 وP1-4 من قاعدة الإنتاج على شركة الاختبار حصرًا.
// الاستخدام: DATABASE_URL=<pooler-url> bun scripts/audit-round4-evidence.ts [--company 27]
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const args = process.argv.slice(2);
const cIdx = args.indexOf("--company");
const companyId = cIdx >= 0 ? Number(args[cIdx + 1]) : 27;

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const n3 = (v: unknown) => r3(Number(v ?? 0));

// 1) الحسابات المفتاحية بمواصفاتها الشجرية
const accs = await db.account.findMany({
  where: { companyId, code: { in: ["1100", "1110", "1111", "1112", "1121", "1140", "2111", "2121", "2160", "2999", "4100", "5210", "5300", "530001"] } },
  select: { id: true, code: true, name: true, type: true, isLeaf: true, allowPosting: true, isActive: true, parentId: true },
  orderBy: { code: "asc" },
});
console.log("== ACCOUNTS ==");
for (const a of accs) console.log(JSON.stringify(a));

const byCode = new Map(accs.map((a) => [a.code, a]));

// 2) كل حركة على حساب التسوية 2999
const susp = byCode.get("2999");
if (susp) {
  const lines = await db.journalLine.findMany({
    where: { companyId, accountId: susp.id, entry: { status: { not: "cancelled" } } },
    include: { entry: { select: { entryNo: true, entryDate: true, description: true, sourceType: true, sourceId: true, status: true } } },
    orderBy: { id: "asc" },
  });
  console.log("\n== LINES ON 2999 ==", lines.length);
  for (const l of lines)
    console.log(JSON.stringify({ entryNo: l.entry.entryNo, date: l.entry.entryDate, status: l.entry.status, src: l.entry.sourceType, srcId: l.entry.sourceId, desc: l.entry.description.slice(0, 80), d: n3(l.debit), c: n3(l.credit), lineDesc: l.description.slice(0, 60) }));
}

// 3) السندات محل الشك بمصدرها
const vs = await db.voucher.findMany({
  where: { companyId, voucherNumber: { in: ["RV-0001", "RV-0002", "PV-0002", "PV-0006", "PV-0007", "PV-0008", "PV-0003"] } },
  select: { id: true, voucherNumber: true, vtype: true, vdate: true, amount: true, contractId: true, subContractId: true, partyType: true, party: true, partyId: true, supplierId: true, advanceEmployeeId: true, accountId: true, accountSnapshot: true, method: true, cancelled: true },
  orderBy: { id: "asc" },
});
console.log("\n== VOUCHERS ==");
for (const v of vs) console.log(JSON.stringify(v));

// 4) قيود هذه السندات (كل الأسطر بأكواد الحسابات)
const vIds = vs.map((v) => v.id);
if (vIds.length) {
  const entries = await db.journalEntry.findMany({
    where: { companyId, sourceType: "voucher", sourceId: { in: vIds }, status: { not: "cancelled" } },
    include: { lines: { include: { account: { select: { code: true, name: true } } }, orderBy: { id: "asc" } } },
    orderBy: { entryNo: "asc" },
  });
  console.log("\n== VOUCHER ENTRIES ==");
  for (const e of entries)
    console.log(JSON.stringify({ entryNo: e.entryNo, date: e.entryDate, desc: e.description.slice(0, 60), srcId: e.sourceId, lines: e.lines.map((l) => ({ code: l.account.code, name: l.account.name.slice(0, 24), d: n3(l.debit), c: n3(l.credit) })) }));
}

// 5) قيدا مسير الرواتب (#5/#6) بتاريخيهما
const payrollEntries = await db.journalEntry.findMany({
  where: { companyId, sourceType: { in: ["payroll", "payroll_provisions"] } },
  select: { entryNo: true, entryDate: true, description: true, sourceType: true, sourceId: true, status: true },
  orderBy: { entryNo: "asc" },
});
console.log("\n== PAYROLL ENTRIES ==");
for (const e of payrollEntries) console.log(JSON.stringify(e));

// 6) ميزان مراجعة مصغر: كل حساب له حركة (شركة الاختبار)
const tb = await db.journalLine.groupBy({
  by: ["accountId"],
  where: { companyId, entry: { status: { not: "cancelled" } } },
  _sum: { debit: true, credit: true },
});
const accMap = new Map(
  (await db.account.findMany({ where: { companyId }, select: { id: true, code: true, name: true, type: true } })).map((a) => [a.id, a])
);
console.log("\n== TRIAL BALANCE (moved accounts) ==");
const tbRows = tb
  .map((g) => ({ code: accMap.get(g.accountId)?.code ?? "?", name: accMap.get(g.accountId)?.name ?? "?", type: accMap.get(g.accountId)?.type ?? "?", d: n3(g._sum.debit), c: n3(g._sum.credit) }))
  .sort((a, b) => a.code.localeCompare(b.code));
for (const r of tbRows) console.log(JSON.stringify(r));

// 7) المورد وأمر الشراء 0002
const pos = await db.purchaseOrder.findMany({
  where: { companyId },
  select: { id: true, orderNo: true, supplierId: true, total: true, status: true },
  orderBy: { id: "asc" },
});
console.log("\n== PURCHASE ORDERS ==");
for (const p of pos) console.log(JSON.stringify(p));
const sups = await db.supplier.findMany({ where: { companyId }, select: { id: true, name: true } });
console.log("SUPPLIERS:", JSON.stringify(sups));

await db.$disconnect();
