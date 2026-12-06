// fix-self-balanced-journals.ts — إصلاح القيود متطابقة الأطراف (م1-الجولة الثانية، البند 6):
// كل قيد فيه حساب واحد مدينًا ودائنًا معًا (مثل القيد #7 القديم: مدين 5220 / دائن 5220)
// يُعاد ترحيله: الطرف النقدي يُحوَّل إلى حساب الصندوق/البنك المحسوم من طريقة الدفع
// بنفس منطق الترحيل الحي حرفيًا (builtinCashAccountForMethod + resolveLegacyAccountName)،
// والطرف الآخر (المصروف/الذمم) يبقى كما هو — ووصف السطر يُحدَّث باسم الحساب الجديد.
// Idempotent: بعد الإصلاح يعيد كاشفُ detect-self-balanced-journals.ts صفرًا.
// الوضعان: dry-run (افتراضي — يعرض الخطة بلا تعديل أي صف) و --apply (تنفيذ داخل معاملة).
// يُشغَّل على شركة واحدة بإلزام --company — ولا يُطبَّق على الشركتين الحقيقيتين
// إلا بموافقة صريحة من المالك وبنسخة Supabase الاحتياطية أولًا.
// التشغيل: bun run scripts/fix-self-balanced-journals.ts --company <id> [--apply]
import { PrismaClient } from "@prisma/client";
import { builtinCashAccountForMethod } from "../src/lib/posting-rules-core";
import { resolveLegacyAccountName, type AccountResolveCandidate } from "../src/lib/accounting-journal";

const db = new PrismaClient();
const args = process.argv.slice(2);
const companyIdx = args.indexOf("--company");
const companyId = companyIdx >= 0 ? Number(args[companyIdx + 1]) : NaN;
const apply = args.includes("--apply");

if (!Number.isFinite(companyId)) {
  console.error("مطلوب: --company <id> (و--apply للتنفيذ — الافتراضي dry-run)");
  process.exit(1);
}

interface Row {
  entry_id: number;
  entry_no: number;
  entry_date: string;
  source_type: string;
  source_id: number | null;
  account_id: number;
  d: string;
  c: string;
}

interface Plan {
  entryNo: number;
  lineId: number;
  fromAccount: string;
  toAccount: string;
  toAccountId: number;
  side: "debit" | "credit";
  voucherNumber: string;
  vtype: string;
}

const rows = (await db.$queryRawUnsafe(`
  SELECT je.id AS entry_id, je.entry_no, je.entry_date,
         je.source_type, je.source_id,
         jl.account_id, SUM(jl.debit)::text AS d, SUM(jl.credit)::text AS c
  FROM journal_lines jl
  JOIN journal_entries je ON je.id = jl.entry_id
  WHERE je.company_id = ${companyId}
  GROUP BY je.id, je.entry_no, je.entry_date, je.source_type, je.source_id, jl.account_id
  HAVING SUM(jl.debit) > 0 AND SUM(jl.credit) > 0
  ORDER BY je.entry_no
`)) as Row[];

if (rows.length === 0) {
  console.log(`شركة #${companyId}: لا قيود متطابقة الأطراف — لا شيء يُفعل.`);
  await db.$disconnect();
  process.exit(0);
}

const company = await db.company.findUnique({ where: { id: companyId }, select: { name: true } });
console.log(`شركة #${companyId} «${company?.name ?? "?"}» — ${rows.length} قيدًا متطابق الأطراف — الوضع: ${apply ? "تنفيذ فعلي" : "dry-run (لا تعديل)"}`);

// مرآة buildAccountResolver — بلا server-only: مرشّحوا الحسم من دليل الشركة
const accounts = await db.account.findMany({
  where: { companyId, isActive: true },
  select: { id: true, code: true, name: true, allowPosting: true, isActive: true },
});
const candidates: AccountResolveCandidate[] = accounts.map((a) => ({
  id: a.id, code: a.code, name: a.name, allowPosting: a.allowPosting, isActive: a.isActive,
}));
const resolveCash = (method: string): { id: number; name: string } | null => {
  const name = builtinCashAccountForMethod(method); // «صندوق» أو «بنك»
  const id = resolveLegacyAccountName(name, candidates);
  if (id == null) return null;
  const acc = candidates.find((c) => c.id === id);
  return acc ? { id, name: acc.name } : null;
};

const plans: Plan[] = [];
const skipped: string[] = [];

for (const r of rows) {
  if (r.source_type !== "voucher" || !r.source_id) {
    skipped.push(`قيد #${r.entry_no} — المصدر ${r.source_type} (يدوي — يُراجع يدويًا)`);
    continue;
  }
  const v = await db.voucher.findUnique({
    where: { id: r.source_id },
    select: { voucherNumber: true, vtype: true, method: true, accountId: true },
  });
  if (!v) { skipped.push(`قيد #${r.entry_no} — سند المصدر مفقود`); continue; }
  const cash = resolveCash(v.method || "");
  if (!cash) { skipped.push(`قيد #${r.entry_no} — لا حساب صندوق/بنك في الدليل للحسم`); continue; }
  // الطرف الذي يُصلَّح هو الطرف النقدي (المعطوب): الصرف دائنه يصير نقدًا، والقبض مدينه
  const isPayment = v.vtype === "payment";
  const isReceipt = v.vtype === "receipt";
  if (!isPayment && !isReceipt) {
    skipped.push(`قيد #${r.entry_no} — سند ${v.vtype} (خارج نطاق payment/receipt — يُراجع يدويًا)`);
    continue;
  }
  const entry = await db.journalEntry.findUnique({
    where: { id: r.entry_id },
    include: { lines: true },
  });
  if (!entry) { skipped.push(`قيد #${r.entry_no} — الأسطر مفقودة`); continue; }
  for (const line of entry.lines) {
    if (line.accountId !== r.account_id) continue;
    const d = Number(line.debit), c = Number(line.credit);
    const offending = (isPayment && c > 0) || (isReceipt && d > 0);
    if (!offending) continue; // الطرف الصحيح (المصروف) يبقى كما هو
    if (line.accountId === cash.id) continue; // محسوم مسبقًا — idempotent
    plans.push({
      entryNo: entry.entryNo,
      lineId: line.id,
      fromAccount: candidates.find((x) => x.id === line.accountId)?.name ?? String(line.accountId),
      toAccount: cash.name,
      toAccountId: cash.id,
      side: isPayment ? "credit" : "debit",
      voucherNumber: v.voucherNumber,
      vtype: v.vtype,
    });
  }
}

if (plans.length === 0) {
  console.log("لا خطط إصلاح قابلة للتطبيق آليًا:");
  for (const s of skipped) console.log("  · " + s);
  await db.$disconnect();
  process.exit(0);
}

for (const p of plans) {
  console.log(
    `قيد #${p.entryNo} · سند ${p.voucherNumber} (${p.vtype}) · سطر ${p.side === "credit" ? "الدائن" : "المدين"}: ` +
      `«${p.fromAccount}» ← «${p.toAccount}» (id=${p.toAccountId})`
  );
}
if (skipped.length) {
  console.log("مستثناة (بلا تعديل آلي):");
  for (const s of skipped) console.log("  · " + s);
}

if (!apply) {
  console.log(`dry-run — ${plans.length} سطرًا سيُعدَّل عند التشغيل بـ --apply`);
  await db.$disconnect();
  process.exit(0);
}

let changed = 0;
for (const p of plans) {
  await db.$transaction(async (tx) => {
    await tx.journalLine.update({
      where: { id: p.lineId },
      data: { accountId: p.toAccountId, description: p.toAccount },
    });
  });
  changed++;
}
console.log(`انتهى — عُدّل ${changed} سطرًا. أعد تشغيل detect-self-balanced-journals.ts --company ${companyId} للتحقق (المتوقع: صفر).`);
await db.$disconnect();
