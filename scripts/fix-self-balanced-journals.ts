// fix-self-balanced-journals.ts — إصلاح القيود متطابقة الأطراف (م1-الجولة الثانية، البند 6)
// — مُعاد كتابته بجولة 4 (P2-14) وفق قرار المالك:
//   أي تصحيح قيد منشور يتم بقيد عكسي مرتبط (reversalOfId) داخل فترة مفتوحة + قيد صحيح
//   جديد، مع سجل تدقيق لكل خطوة — ممنوع التعديل المباشر على أسطر قيد منشور.
// الطرف النقدي يُحسم بنفس منطق الترحيل الحي (builtinCashAccountForMethod + الحاسم النصي)،
// والطرف الآخر (المصروف/الذمم) يبقى كما هو.
// الوضعان: dry-run (افتراضي — يعرض الخطة بلا كتابة) و --apply (تنفيذ داخل معاملة).
// يُشغَّل على شركة واحدة بإلزام --company — ولا يُطبَّق على الشركات الحقيقية
// إلا بموافقة صريحة من المالك وبنسخة Supabase الاحتياطية أولًا (قاعدة المالك 3).
// التشغيل: bun --preload .zscripts/stub-server-only.ts scripts/fix-self-balanced-journals.ts --company <id> [--apply]
import { PrismaClient } from "@prisma/client";
import { postJournalEntry } from "../src/lib/journal-server";
import { forCompany } from "../src/lib/db";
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

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const kwToday = (): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuwait" }).format(new Date());

interface Row {
  entry_id: number;
  entry_no: number;
  entry_date: string;
  source_type: string;
  source_id: number | null;
  description: string;
  account_id: number;
  d: number;
  c: number;
}

// القيود متطابقة الأطراف — منشورة، غير الملغاة، وغير المعكوسة سابقًا
const rows = (await db.$queryRawUnsafe(`
  SELECT je.id AS entry_id, je.entry_no, je.entry_date, je.source_type, je.source_id, je.description,
         jl.account_id, SUM(jl.debit)::float8 AS d, SUM(jl.credit)::float8 AS c
  FROM journal_lines jl
  JOIN journal_entries je ON je.id = jl.entry_id
  WHERE je.company_id = ${companyId}
    AND je.status = 'posted'
    AND NOT EXISTS (SELECT 1 FROM journal_entries r WHERE r.reversal_of_id = je.id AND r.status = 'posted')
  GROUP BY je.id, je.entry_no, je.entry_date, je.source_type, je.source_id, je.description, jl.account_id
  HAVING SUM(jl.debit) > 0 AND SUM(jl.credit) > 0
  ORDER BY je.entry_no
`)) as Row[];

if (rows.length === 0) {
  console.log(`شركة #${companyId}: لا قيود متطابقة الأطراف — لا شيء يُفعل.`);
  await db.$disconnect();
  process.exit(0);
}

const company = await db.company.findUnique({ where: { id: companyId }, select: { name: true } });
console.log(`شركة #${companyId} «${company?.name ?? "?"}» — ${rows.length} سطرًا متطابق الأطراف — الوضع: ${apply ? "تنفيذ فعلي (قيد عكسي + تصحيحي)" : "dry-run (لا كتابة)"}`);

// مرشّحو الحسم من دليل الشركة (نشط + قابل للنشر حصرًا)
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
  const acc = accounts.find((a) => a.id === id);
  return acc ? { id: acc.id, name: acc.name } : null;
};
const accountById = new Map(accounts.map((a) => [a.id, a]));

// تجميع الأسطر لكل قيد
const byEntry = new Map<number, Row[]>();
for (const r of rows) {
  const list = byEntry.get(r.entry_id) ?? [];
  list.push(r);
  byEntry.set(r.entry_id, list);
}

// سندات المصدر (لطريقة الدفع)
const sourceIds = [...new Set([...byEntry.keys()].flatMap((eid) => {
  const rs = byEntry.get(eid)!;
  return rs[0]?.source_type === "voucher" && rs[0]?.source_id ? [rs[0].source_id] : [];
}))];
const vouchers = sourceIds.length
  ? await db.voucher.findMany({ where: { id: { in: sourceIds } }, select: { id: true, voucherNumber: true, method: true, vtype: true } })
  : [];
const voucherById = new Map(vouchers.map((v) => [v.id, v]));

interface PlanStep {
  entryId: number;
  entryNo: number;
  voucherNumber: string;
  amount: number;
  cashSide: { id: number; name: string } | null;
  otherSide: { id: number; name: string; wasDebit: boolean };
  reversalDate: string;
}

const today = kwToday();
const todayPeriod = `${today.slice(0, 7)}`;
const plan: PlanStep[] = [];

for (const [entryId, rs] of byEntry) {
  const head = rs[0];
  const amount = r3(Math.max(rs[0].d, rs[0].c));
  const v = head.source_type === "voucher" && head.source_id ? voucherById.get(head.source_id) : undefined;
  const cash = resolveCash(v?.method ?? "");
  // الطرف الآخر: السطر الذي ليس حساب النقد المحسوم
  const other = rs.find((r) => r.account_id !== cash?.id) ?? rs[0];
  const otherAcc = accountById.get(other.account_id);
  if (!cash || !otherAcc) {
    console.log(`  ⚠ قيد #${head.entry_no}: تعذر حسم طرف النقد/الطرف الآخر — يُتخطى (يحتاج تدخلًا يدويًا)`);
    continue;
  }
  plan.push({
    entryId,
    entryNo: head.entry_no,
    voucherNumber: v?.voucherNumber ?? "—",
    amount,
    cashSide: cash,
    otherSide: { id: other.account_id, name: otherAcc.name, wasDebit: other.d > 0 },
    reversalDate: today,
  });
  void todayPeriod;
}

console.log("\n== خطة الإصلاح (قيد عكسي مرتبط + قيد صحيح لكل قيد) ==");
for (const p of plan) {
  console.log(`  قيد #${p.entryNo} (${p.voucherNumber}) مبلغ ${p.amount}: عكس بتاريخ ${p.reversalDate} ثم إعادة ترحيل — مدين ${p.otherSide.wasDebit ? p.otherSide.name : p.cashSide.name} / دائن ${p.otherSide.wasDebit ? p.cashSide.name : p.otherSide.name}`);
}

if (!apply) {
  console.log("\ndry-run — لم يُكتب أي صف. أضف --apply للتنفيذ.");
  await db.$disconnect();
  process.exit(0);
}

const actor = "سكربت إصلاح جولة 4";
// (درس الجولة 4): الكتابة عبر المحرك تتطلب سياق الشركة المقفول (forCompany) —
// بلا سياق يسقط companyId على الافتراضي 1. القراءات الخام بـWHERE صريح آمنة.
const scoped = forCompany(companyId);
let done = 0;
for (const p of plan) {
  await scoped.$transaction(
    async (tx) => {
      // 1) القيد العكسي المرتبط — تبديل الأسطر حرفيًا (فترة مفتوحة يفحصها المحرك)
      const original = await tx.journalEntry.findUniqueOrThrow({
        where: { id: p.entryId },
        include: { lines: { orderBy: { id: "asc" } } },
      });
      const rev = await postJournalEntry(
        tx,
        {
          entryDate: p.reversalDate,
          description: `عكس قيد #${p.entryNo} (${p.voucherNumber}) — إصلاح قيد متطابق الأطراف (جولة 4 — P2-14)`,
          sourceType: "reversal",
          sourceId: original.sourceId,
          reversalOfId: original.id,
          lines: original.lines.map((l) => ({
            accountId: l.accountId,
            debit: Number(l.credit),
            credit: Number(l.debit),
            description: `عكس: ${l.description}`,
            customerId: l.customerId,
            contractId: l.contractId,
            subContractId: l.subContractId,
            boqItemId: l.boqItemId,
            projectId: l.projectId,
            employeeId: l.employeeId,
            costCenter: l.costCenter,
          })),
        },
        actor
      );
      // 2) القيد الصحيح — الطرف المصروف/الذمم كما كان والنقد على الحساب المحسوم
      const dims = original.lines[0];
      const corrected = await postJournalEntry(
        tx,
        {
          entryDate: p.reversalDate,
          description: `إعادة ترحيل قيد #${p.entryNo} (${p.voucherNumber}) — تصحيح الطرف النقدي (جولة 4)`,
          sourceType: original.sourceType,
          sourceId: original.sourceId,
          lines: [
            {
              accountId: p.otherSide.wasDebit ? p.otherSide.id : p.cashSide.id,
              debit: p.amount, credit: 0,
              description: p.otherSide.wasDebit ? p.otherSide.name : p.cashSide.name,
              customerId: dims.customerId, contractId: dims.contractId, subContractId: dims.subContractId,
              boqItemId: dims.boqItemId, projectId: dims.projectId, employeeId: dims.employeeId, costCenter: dims.costCenter,
            },
            {
              accountId: p.otherSide.wasDebit ? p.cashSide.id : p.otherSide.id,
              debit: 0, credit: p.amount,
              description: p.otherSide.wasDebit ? p.cashSide.name : p.otherSide.name,
              customerId: dims.customerId, contractId: dims.contractId, subContractId: dims.subContractId,
              boqItemId: dims.boqItemId, projectId: dims.projectId, employeeId: dims.employeeId, costCenter: dims.costCenter,
            },
          ],
        },
        actor
      );
      if (corrected.id === rev.id) throw new Error("خطأ غير متوقع في الترقيم");
      await tx.auditLog.create({
        data: {
          username: actor,
          action: "إصلاح قيد متطابق الأطراف",
          entityType: "journal_entry",
          entityId: p.entryId,
          entityName: `قيد #${p.entryNo} (${p.voucherNumber})`,
          reason: `عكس بالقيد #${rev.entryNo} وإعادة ترحيل بالقيد #${corrected.entryNo} — النقد على «${p.cashSide.name}»`,
        },
      });
      done += 1;
      console.log(`  ✔ قيد #${p.entryNo}: عكس #${rev.entryNo} + تصحيح #${corrected.entryNo}`);
    },
    { timeout: 60_000, maxWait: 20_000 }
  );
}
console.log(`\nتم إصلاح ${done}/${plan.length} قيدًا. أعد تشغيل detect-self-balanced-journals.ts للتحقق (المتوقع: صفر).`);
await db.$disconnect();
