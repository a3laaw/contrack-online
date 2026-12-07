// move-round4-entries.ts — نقل القيود التي وُلدت بسياق شركة خاطئ (1) إلى شركة الاختبار 27
// (سبب الجذر: postJournalEntry داخل سكربت بلا forCompany — companyId تفضل للقيمة الافتراضية 1)
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const IDS = [105, 106, 107, 108, 109, 110, 111, 112, 113, 114];
const TARGET = 27;

(async () => {
  const owners = await db.$queryRawUnsafe<{ id: number; company_id: number }[]>(
    `SELECT id, company_id FROM journal_entries WHERE id IN (${IDS.join(",")})`
  );
  console.log("before:", JSON.stringify(owners));
  if (owners.some((o) => o.company_id !== 1)) {
    console.log("بعض القيود ليست على الشركة 1 — لا نقل (أمن أولًا)");
    await db.$disconnect();
    process.exit(1);
  }
  const u1 = await db.$executeRawUnsafe(`UPDATE journal_entries SET company_id = ${TARGET} WHERE id IN (${IDS.join(",")}) AND company_id = 1`);
  const u2 = await db.$executeRawUnsafe(`UPDATE journal_lines SET company_id = ${TARGET} WHERE entry_id IN (${IDS.join(",")}) AND company_id = 1`);
  console.log("moved entries:", u1, "| moved lines:", u2);
  const c1 = await db.$queryRawUnsafe<{ c: number }[]>("SELECT count(*)::int c FROM journal_entries WHERE company_id = 1");
  const seq = await db.$queryRawUnsafe<{ mn: number; mx: number; c: number }[]>("SELECT min(entry_no) mn, max(entry_no) mx, count(*)::int c FROM journal_entries WHERE company_id = 27");
  console.log("company1 entries:", JSON.stringify(c1), "| company27 range:", JSON.stringify(seq));
  const b = await db.$queryRawUnsafe<{ bal: number }[]>(
    `SELECT COALESCE(SUM(jl.debit - jl.credit),0)::float8 bal
     FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
     WHERE je.company_id = ${TARGET} AND je.status <> 'cancelled'
       AND jl.account_id IN (SELECT id FROM accounts WHERE company_id = ${TARGET} AND code = '1100')`
  );
  console.log("1100 balance on 27:", JSON.stringify(b));
  await db.$disconnect();
})();
