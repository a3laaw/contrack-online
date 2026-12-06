// detect-self-balanced-journals.ts — كشف قراءة حصرًا (م1-الجولة الثانية، البند 6):
// كل قيد فيه حساب واحد يظهر مدينًا ودائنًا في نفس القيد (مثل القيد #7 القديم:
// مدين 5220 / دائن 5220) — متوازن شكلًا وأباطل محاسبيًا.
// التشغيل: bun run scripts/detect-self-balanced-journals.ts [--company <id>]
// بلا تعديل أي صف — قراءة حصرًا. أرقام الشركات الحقيقية تُعرض أرقامًا وحسابًا فقط.
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const args = process.argv.slice(2);
const companyIdx = args.indexOf("--company");
const companyId = companyIdx >= 0 ? Number(args[companyIdx + 1]) : null;

interface Row {
  company_id: number;
  company_name: string | null;
  entry_id: number;
  entry_no: number;
  entry_date: string;
  source_type: string;
  source_id: number | null;
  account_id: number;
  code: string;
  name: string;
  d: string;
  c: string;
}

const where = companyId ? `WHERE je.company_id = ${companyId}` : "";
const rows = (await db.$queryRawUnsafe(`
  SELECT je.company_id,
         c.name AS company_name,
         je.id AS entry_id, je.entry_no, je.entry_date,
         je.source_type, je.source_id,
         jl.account_id, a.code, a.name,
         SUM(jl.debit)::text AS d, SUM(jl.credit)::text AS c
  FROM journal_lines jl
  JOIN journal_entries je ON je.id = jl.entry_id
  LEFT JOIN companies c ON c.id = je.company_id
  JOIN accounts a ON a.id = jl.account_id
  ${where}
  GROUP BY je.company_id, c.name, je.id, je.entry_no, je.entry_date, je.source_type, je.source_id, jl.account_id, a.code, a.name
  HAVING SUM(jl.debit) > 0 AND SUM(jl.credit) > 0
  ORDER BY je.company_id, je.entry_no
`)) as Row[];

if (rows.length === 0) {
  console.log("لا توجد قيود متطابقة الأطراف — الدليل نظيف.");
} else {
  console.log(`المجموع: ${rows.length} قيدًا متطابق الأطراف`);
  for (const r of rows) {
    const d = Number(r.d), c = Number(r.c);
    const net = Math.max(d, c);
    let voucher = "";
    if (r.source_type === "voucher" && r.source_id) {
      const v = await db.voucher.findUnique({
        where: { id: r.source_id },
        select: { voucherNumber: true, vtype: true, method: true, accountId: true },
      });
      if (v) voucher = ` سند ${v.voucherNumber} (${v.vtype} — طريقة «${v.method || "بدون"}» — مصروف id=${v.accountId ?? "بدون"})`;
    }
    console.log(
      `شركة #${r.company_id} «${r.company_name ?? "?"}» · قيد #${r.entry_no} بتاريخ ${r.entry_date} · ` +
        `الحساب «${r.name}» (${r.code}) مدين ${d} / دائن ${c} · المصدر ${r.source_type}${r.source_id ? `#${r.source_id}` : ""}${voucher} · القيمة ${net}`
    );
  }
  const byCompany = new Map<number, number>();
  for (const r of rows) byCompany.set(r.company_id, (byCompany.get(r.company_id) ?? 0) + 1);
  console.log("--- حسب الشركة:", [...byCompany.entries()].map(([id, n]) => `#${id}: ${n}`).join(" · "));
}
await db.$disconnect();
