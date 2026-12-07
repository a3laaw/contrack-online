// retire-1100-test.ts — تعطيل حساب النقدية المكرر 1100 على شركة الاختبار بعد تصفيره (م11)
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
const args = process.argv.slice(2);
const cIdx = args.indexOf("--company");
const companyId = cIdx >= 0 ? Number(args[cIdx + 1]) : NaN;
const apply = args.includes("--apply");
const TEST_COMPANIES = [27, 28, 29];
if (!Number.isFinite(companyId) || !TEST_COMPANIES.includes(companyId)) {
  console.error(`مطلوب --company من ${TEST_COMPANIES.join("/")} و--apply للتنفيذ`);
  process.exit(1);
}
(async () => {
  const acc = await db.account.findFirst({ where: { companyId, code: "1100" } });
  if (!acc) { console.log("لا حساب 1100"); await db.$disconnect(); return; }
  const agg = await db.journalLine.aggregate({
    where: { companyId, accountId: acc.id, entry: { status: { not: "cancelled" } } },
    _sum: { debit: true, credit: true },
  });
  const bal = Math.round((Number(agg._sum.debit ?? 0) - Number(agg._sum.credit ?? 0)) * 1000) / 1000;
  console.log(`1100 «${acc.name}» رصيده ${bal} (نشط: ${acc.isActive})`);
  if (Math.abs(bal) > 0.001) { console.log("الرصيد ≠ 0 — لا تعطيل"); await db.$disconnect(); return; }
  if (!apply) { console.log("dry-run — أضف --apply"); await db.$disconnect(); return; }
  await db.$transaction(async (tx) => {
    await tx.account.update({ where: { id: acc.id }, data: { isActive: false, allowPosting: false } });
    await tx.auditLog.create({
      data: {
        username: "سكربت جولة 4 — شركة اختبار", action: "تعطيل حساب نقدية مكرر",
        entityType: "account", entityId: acc.id, entityName: `1100 — ${acc.name}`,
        reason: "م11 — توحيد النقدية على 1111 بعد تصفير الرصيد بقيد عكسي مرتبط",
      },
    });
  });
  console.log("✔ عُطل 1100 مع سجل تدقيق");
  await db.$disconnect();
})();
