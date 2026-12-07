// diag-round4-lines.ts — تشخيص أسطر القيود 105-114 وحساباتها (قراءة حصرًا)
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
(async () => {
  const rows = await db.$queryRawUnsafe<Record<string, unknown>[]>(`
    SELECT jl.id, jl.company_id AS line_company, jl.entry_id, je.company_id AS entry_company,
           jl.account_id, a.code, a.name, a.company_id AS acc_company,
           jl.debit::float8 d, jl.credit::float8 c
    FROM journal_lines jl
    JOIN journal_entries je ON je.id = jl.entry_id
    LEFT JOIN accounts a ON a.id = jl.account_id
    WHERE jl.entry_id BETWEEN 105 AND 114
    ORDER BY jl.entry_id, jl.id`);
  for (const r of rows) console.log(JSON.stringify(r));
  await db.$disconnect();
})();
