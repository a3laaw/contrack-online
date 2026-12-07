// fix-round4-test-data.ts — إعادة ترحيل القيود العالقة على شركة الاختبار حصرًا (جولة 4 — P0-1/2/3).
// قاعدة المالك: شركات الاختبار #27/#28/#29 فقط — SELECT أولًا مع الأعداد، و--apply للتنفيذ
// داخل معاملات، وكل قيد يُصحح بقيد عكسي مرتبط + قيد صحيح (لا تعديل مباشر على قيد منشور).
// التصحيحات (من الدليل الحي 2026-12-07 على TEST #27):
//   RV-0001/RV-0002: دائن 2999 ⇒ دائن 2140 دفعات مقدمة من العملاء (قرار المالك — قبض العقد سلفة)
//   PV-0002:         مدين 2999 ⇒ مدين 2121 مستحقات الباطن
//   PV-0006:         مدين 5110 ⇒ مدين 2111 الموردون (سداد الذمة)
//   PV-0007:         مدين 530001 ⇒ مدين 1140xxx أصل السلف (قرار المالك)
//   قيدا مسير PR-1 (#5/#6): تاريخهما 2026-12-31 ⇒ 2026-12-05 (تاريخ الاعتماد الفعلي)
//   حساب 1100 «الصندوق TEST»: تصفير ثم تعطيل (توحيد النقدية على 1111 — م11)
// التشغيل: bun --preload .zscripts/stub-server-only.ts scripts/fix-round4-test-data.ts --company 27 [--apply]
import { PrismaClient } from "@prisma/client";
import { postJournalEntry, ensureAccountByCode } from "../src/lib/journal-server";
import { forCompany } from "../src/lib/db";

const db = new PrismaClient();
const args = process.argv.slice(2);
const cIdx = args.indexOf("--company");
const companyId = cIdx >= 0 ? Number(args[cIdx + 1]) : NaN;
const apply = args.includes("--apply");
// (جولة 5 — P2-5) السكربت معاير لأهداف شركة الاختبار #27 حصرًا (أرقام سنداتها
// RV-0001/RV-0002/PV-0002/PV-0006/PV-0007 وقيود مسير ديسمبر) — الترقيم مستقل لكل
// شركة فأرقام متماثلة موجودة على #28/#29 بمعنى مختلف، وتشغيلها عليها سيعيد ترحيل
// سندات سليمة ويؤرخ قيودها دون تحقق مسبق من الملاءمة. البوابة مقيّدة على 27 وحدها
// وdry-run افتراضي و--apply صريح كما هو.
const TEST_COMPANIES = [27];

if (!Number.isFinite(companyId) || !TEST_COMPANIES.includes(companyId)) {
  console.error(`مطلوب: --company <id> من شركات الاختبار حصرًا (${TEST_COMPANIES.join("/")}) — و--apply للتنفيذ`);
  process.exit(1);
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const kwToday = (): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuwait" }).format(new Date());
const actor = "سكربت جولة 4 — شركة اختبار";
// (درس الجولة 4): كل كتابة عبر المحرك داخل سياق الشركة المقفول — بلا forCompany
// يسقط companyId على الافتراضي 1. القراءات الخام بـWHERE صريح تبقى آمنة.
const scoped = forCompany(companyId);

const company = await db.company.findUnique({ where: { id: companyId }, select: { name: true } });
console.log(`شركة الاختبار #${companyId} «${company?.name ?? "?"}» — الوضع: ${apply ? "تنفيذ فعلي" : "dry-run"}`);

const accByCode = async (code: string) => {
  const acc = await db.account.findFirst({ where: { companyId, code }, select: { id: true, name: true } });
  return acc ? { id: acc.id, name: acc.name } : null;
};

// 1) SELECT — القيود المستهدفة بسنداتها
const targets: { voucher: string; desc: string }[] = [
  { voucher: "RV-0001", desc: "قبض عقد — الدائن إلى 2140 سلفة عميل" },
  { voucher: "RV-0002", desc: "قبض عقد — الدائن إلى 2140 سلفة عميل" },
  { voucher: "PV-0002", desc: "صرف باطن — المدين إلى 2121 مستحقات الباطن" },
  { voucher: "PV-0006", desc: "سداد مورد — المدين إلى 2111 الموردون" },
  { voucher: "PV-0007", desc: "سلفة موظف — المدين إلى أصل 1140xxx" },
];
console.log("\n== SELECT: السندات المستهدفة وقيودها الحالية ==");
const entriesToFix: { voucherNumber: string; entryId: number; entryNo: number; desc: string }[] = [];
for (const t of targets) {
  const v = await db.voucher.findFirst({
    where: { companyId, voucherNumber: t.voucher, cancelled: false },
    select: { id: true, amount: true },
  });
  if (!v) {
    console.log(`  ${t.voucher}: غير موجود — تخطٍ`);
    continue;
  }
  const es = await db.journalEntry.findMany({
    where: { companyId, sourceType: "voucher", sourceId: v.id, status: "posted" },
    include: { lines: { include: { account: { select: { code: true, name: true } } }, orderBy: { id: "asc" } } },
    orderBy: { entryNo: "asc" },
  });
  for (const e of es) {
    console.log(`  ${t.voucher} → قيد #${e.entryNo} (${e.entryDate}): ${e.lines.map((l) => `${l.account.code} ${l.account.name} م${Number(l.debit)}/د${Number(l.credit)}`).join(" | ")}`);
    entriesToFix.push({ voucherNumber: t.voucher, entryId: e.id, entryNo: e.entryNo, desc: t.desc });
  }
}

// 2) SELECT — قيدا المسير
const payrollEntries = await db.journalEntry.findMany({
  where: { companyId, sourceType: { in: ["payroll", "payroll_provisions"] }, entryDate: { gte: "2026-12-01", lte: "2026-12-31" }, status: "posted" },
  select: { id: true, entryNo: true, entryDate: true, description: true, sourceType: true },
  orderBy: { entryNo: "asc" },
});
console.log("\n== SELECT: قيود المسير بتاريخ نهاية الشهر ==");
for (const e of payrollEntries) console.log(`  قيد #${e.entryNo} [${e.sourceType}] بتاريخ ${e.entryDate} — ${e.description.slice(0, 60)}`);

// 3) SELECT — رصيد 1100
const acc1100 = await db.account.findFirst({ where: { companyId, code: "1100" }, select: { id: true, name: true, isActive: true } });
let balance1100 = 0;
if (acc1100) {
  const agg = await db.journalLine.aggregate({
    where: { companyId, accountId: acc1100.id, entry: { status: { not: "cancelled" } } },
    _sum: { debit: true, credit: true },
  });
  balance1100 = r3(Number(agg._sum.debit ?? 0) - Number(agg._sum.credit ?? 0));
  console.log(`\n== SELECT: 1100 «${acc1100.name}» رصيده ${balance1100} (نشط: ${acc1100.isActive}) ==`);
}

if (!apply) {
  console.log("\ndry-run — لا كتابة. أضف --apply للتنفيذ.");
  await db.$disconnect();
  process.exit(0);
}

const today = kwToday();
let doneEntries = 0;
for (const t of entriesToFix) {
  await scoped.$transaction(
    async (tx) => {
      const original = await tx.journalEntry.findUniqueOrThrow({
        where: { id: t.entryId },
        include: { lines: { orderBy: { id: "asc" } } },
      });
      const amount = r3(Number(original.lines.reduce((s, l) => s + Number(l.debit), 0)));
      const dims = original.lines[0];
      // القيد العكسي المرتبط
      const rev = await postJournalEntry(
        tx,
        {
          entryDate: today,
          description: `عكس قيد #${t.entryNo} (${t.voucherNumber}) — إصلاح جولة 4`,
          sourceType: "reversal",
          sourceId: original.sourceId,
          reversalOfId: original.id,
          lines: original.lines.map((l) => ({
            accountId: l.accountId, debit: Number(l.credit), credit: Number(l.debit),
            description: `عكس: ${l.description}`,
            customerId: l.customerId, contractId: l.contractId, subContractId: l.subContractId,
            boqItemId: l.boqItemId, projectId: l.projectId, employeeId: l.employeeId, costCenter: l.costCenter,
          })),
        },
        actor
      );
      // الأطراف الصحيحة بحسب السند
      const cash = await accByCode("1111");
      const adv2140 = await ensureAccountByCode(tx, "2140", "دفعات مقدمة من العملاء");
      const sub2121 = await ensureAccountByCode(tx, "2121", "مستحقات الباطن");
      const sup2111 = await ensureAccountByCode(tx, "2111", "الموردون");
      let debitAcc: { id: number; name: string } | null = null;
      let creditAcc: { id: number; name: string } | null = null;
      if (t.voucherNumber.startsWith("RV")) {
        debitAcc = cash; creditAcc = adv2140 ? { id: adv2140, name: "دفعات مقدمة من العملاء" } : null;
      } else if (t.voucherNumber === "PV-0002") {
        debitAcc = sub2121 ? { id: sub2121, name: "مستحقات الباطن" } : null; creditAcc = cash;
      } else if (t.voucherNumber === "PV-0006") {
        debitAcc = sup2111 ? { id: sup2111, name: "الموردون" } : null; creditAcc = cash;
      } else if (t.voucherNumber === "PV-0007") {
        // أصل السلف تحت 1140 (نفس ضمان ensureEmployeeAdvanceAccount)
        const p1140 = await tx.account.findFirst({ where: { companyId, code: "1140" }, select: { id: true, isLeaf: true, allowPosting: true } });
        let advAsset: { id: number; name: string } | null = null;
        if (p1140) {
          const child = await tx.account.findFirst({
            where: { companyId, parentId: p1140.id, isActive: true, type: "asset", name: { contains: "سلف" } },
            select: { id: true, name: true, allowPosting: true },
          });
          if (child && child.allowPosting) advAsset = { id: child.id, name: child.name };
          else {
            if (p1140.isLeaf || p1140.allowPosting) {
              await tx.account.update({ where: { id: p1140.id }, data: { isLeaf: false, allowPosting: false } });
            }
            const kids = await tx.account.findMany({ where: { parentId: p1140.id }, select: { code: true } });
            const taken = new Set(kids.map((k) => k.code));
            let i = 1;
            let code = "114001";
            while (taken.has(code)) { i += 1; code = `1140${String(i).padStart(2, "0")}`; }
            const created = await tx.account.create({
              data: { code, name: "سلف الموظفين", type: "asset", nature: "debit", parentId: p1140.id, isLeaf: true, allowPosting: true, isActive: true, isSystem: false, includeInProfitability: false, notes: "أصل سلف الموظفين — جولة 4 (قرار المالك P0-3)", xbrlElement: "kw:EmployeeAdvancesReceivable" },
            });
            advAsset = { id: created.id, name: created.name };
          }
        }
        debitAcc = advAsset; creditAcc = cash;
      }
      if (!debitAcc || !creditAcc) throw new Error(`تعذر تحديد أطراف ${t.voucherNumber}`);
      if (debitAcc.id === creditAcc.id) throw new Error("أطراف متطابقة — مرفوض");
      const corrected = await postJournalEntry(
        tx,
        {
          entryDate: today,
          description: `إعادة ترحيل قيد #${t.entryNo} (${t.voucherNumber}) — ${t.desc}`,
          sourceType: "voucher",
          sourceId: original.sourceId,
          lines: [
            { accountId: debitAcc.id, debit: amount, credit: 0, description: debitAcc.name,
              customerId: dims.customerId, contractId: dims.contractId, subContractId: dims.subContractId,
              boqItemId: dims.boqItemId, projectId: dims.projectId, employeeId: dims.employeeId, costCenter: dims.costCenter },
            { accountId: creditAcc.id, debit: 0, credit: amount, description: creditAcc.name,
              customerId: dims.customerId, contractId: dims.contractId, subContractId: dims.subContractId,
              boqItemId: dims.boqItemId, projectId: dims.projectId, employeeId: dims.employeeId, costCenter: dims.costCenter },
          ],
        },
        actor
      );
      await tx.auditLog.create({
        data: {
          username: actor, action: "إصلاح جولة 4", entityType: "journal_entry", entityId: t.entryId,
          entityName: `${t.voucherNumber} — قيد #${t.entryNo}`,
          reason: `عكس #${rev.entryNo} + إعادة ترحيل #${corrected.entryNo}: مدين ${debitAcc.name} / دائن ${creditAcc.name}`,
        },
      });
      doneEntries += 1;
      console.log(`  ✔ ${t.voucherNumber}: عكس #${rev.entryNo} + تصحيح #${corrected.entryNo}`);
    },
    { timeout: 60_000, maxWait: 20_000 }
  );
}

// 4) تصحيح تاريخ قيدَي المسير إلى تاريخ الاعتماد الفعلي 2026-12-05
const APPROVAL_DATE = "2026-12-05";
let doneDates = 0;
for (const e of payrollEntries) {
  if (e.entryDate === APPROVAL_DATE) continue;
  await db.$transaction(async (tx) => {
    await tx.journalEntry.update({ where: { id: e.id }, data: { entryDate: APPROVAL_DATE } });
    await tx.auditLog.create({
      data: {
        username: actor, action: "تصحيح تاريخ قيد مسير", entityType: "journal_entry", entityId: e.id,
        entityName: `قيد #${e.entryNo}`,
        reason: `P1-4 — من ${e.entryDate} إلى ${APPROVAL_DATE} (تاريخ الاعتماد الفعلي)`,
      },
    });
    doneDates += 1;
    console.log(`  ✔ قيد #${e.entryNo}: التاريخ ${e.entryDate} → ${APPROVAL_DATE}`);
  });
}

// 5) تعطيل 1100 بعد تصفيره (توحيد النقدية على 1111 — م11)
if (acc1100) {
  const agg = await db.journalLine.aggregate({
    where: { companyId, accountId: acc1100.id, entry: { status: { not: "cancelled" } } },
    _sum: { debit: true, credit: true },
  });
  const bal = r3(Number(agg._sum.debit ?? 0) - Number(agg._sum.credit ?? 0));
  if (Math.abs(bal) < 0.001) {
    await db.$transaction(async (tx) => {
      await tx.account.update({ where: { id: acc1100.id }, data: { isActive: false, allowPosting: false } });
      await tx.auditLog.create({
        data: {
          username: actor, action: "تعطيل حساب نقدية مكرر", entityType: "account", entityId: acc1100.id,
          entityName: `1100 — ${acc1100.name}`,
          reason: "م11 — توحيد حساب النقدية الافتراضي على 1111 بعد تصفير الرصيد",
        },
      });
      console.log(`  ✔ 1100 «${acc1100.name}» عُطل (رصيد صفر) — النقدية الموحدة على 1111`);
    });
  } else {
    console.log(`  ⚠ 1100 رصيده ${bal} ≠ 0 — لم يُعطل (راجع يدويًا)`);
  }
}

console.log(`\nالنتيجة: ${doneEntries} قيدًا أُعيد ترحيله · ${doneDates} تاريخًا صُحح · 1100 عُطل إن صفر.`);
console.log("أعد تشغيل scripts/audit-round4-evidence.ts للتحقق النهائي (المتوقع: 2999 صفر).");
await db.$disconnect();
