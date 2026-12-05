/**
 * fix-child-company-scope.ts — إصلاح company_id لجداول «البنود/الأسطر» (الجلسة 42 — م2/3)
 *
 * الجذر المُثبت (عطل م4): مسارات ما قبل الإصلاح كانت تنشئ البنود بـ create متداخل
 * داخل الرأس، وغلاف companyId يحقن المستوى الأعلى فقط، فتبنى البنود بالقيمة
 * الافتراضية company_id = 1 لأي شركة أخرى ⇒ فشل القراءة/التعديل بحارس الملكية.
 *
 * الاستخدام (يُنفذ محليًا على قاعدة الإنتاج بمتغيرات بيئة فقط — لا أسرار بالكود):
 *   DATABASE_URL=... bun scripts/fix-child-company-scope.ts            # فحص قراءة فقط (dry-run)
 *   DATABASE_URL=... bun scripts/fix-child-company-scope.ts --apply --company=ID
 *
 * قواعد السلامة:
 *  · dry-run هو الافتراضي — لا كتابة إلا مع --apply صريح و --company إلزامي.
 *  · apply يصحح حصرًا الصفوف التي أباؤها في الشركة المحددة (WHERE parent.company_id = $id)
 *    فلا يلمس صفوف الشركتين الحقيقيتين إطلاقًا.
 *  · idempotent: إعادة التشغيل بعد apply تجد 0.
 *  · أسماء الجداول من الخريطة الثابتة أدناه حصرًا (لا إقحام إدخال خارجي).
 */
import { Prisma, PrismaClient } from "@prisma/client";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const companyArg = args.find((a) => a.startsWith("--company"));
const companyId = companyArg
  ? Number(companyArg.includes("=") ? companyArg.split("=")[1] : args[args.indexOf(companyArg) + 1])
  : 0;

if (APPLY && (!Number.isFinite(companyId) || companyId <= 0)) {
  console.error("وضع apply يتطلب --company=<معرف الشركة التجريبية> حصرًا");
  process.exit(1);
}

/** خريطة جداول البنود: (الجدول الابن، عمود الربط، الجدول الأب) — أسماء مطابقة لـ@@map */
const CHILD_TABLES: [child: string, fk: string, parent: string][] = [
  ["quotation_items", "quotation_id", "quotations"],
  ["purchase_order_items", "po_id", "purchase_orders"],
  ["invoice_items", "invoice_id", "invoices"],
  ["invoice_payment_links", "invoice_id", "invoices"],
  ["sub_contract_items", "sub_contract_id", "sub_contracts"],
  ["sub_payment_plan", "sub_contract_id", "sub_contracts"],
  ["sub_certificate_lines", "certificate_id", "sub_certificates"],
  ["addendum_items", "addendum_id", "addendums"],
  ["schedule_activities", "import_id", "schedule_imports"],
  ["type_payment_stages", "payment_id", "type_payment_tpl"],
  ["type_bundle_components", "parent_type_id", "contract_types"],
  ["voucher_payment_links", "voucher_id", "vouchers"],
  ["journal_lines", "entry_id", "journal_entries"],
  ["payroll_records", "batch_id", "payroll_batches"],
  ["labor_allocations", "batch_id", "payroll_batches"],
  ["contract_group_items", "group_id", "contract_groups"],
  ["stock_doc_lines", "doc_id", "stock_docs"],
  ["form_fields", "template_id", "form_templates"],
  ["contract_components", "contract_id", "contracts"],
  ["contract_signatures", "contract_id", "contracts"],
  ["transfer_op_allocs", "transfer_id", "other_company_transfers"],
  ["boq_doc_items", "doc_id", "boq_docs"],
  ["boq_item_stages", "boq_item_id", "boq_items"],
  ["ref_item_stages", "item_id", "ref_items"],
  ["ref_item_payments", "item_id", "ref_items"],
  ["work_team_members", "team_id", "work_teams"],
  ["employee_attendance", "employee_id", "employees"],
  ["employee_leaves", "employee_id", "employees"],
  ["employee_permissions", "employee_id", "employees"],
  ["employee_terminations", "employee_id", "employees"],
  ["fiscal_periods", "fiscal_year_id", "fiscal_years"],
];

const db = new PrismaClient();

async function tableExists(t: string): Promise<boolean> {
  const r = await db.$queryRaw<{ ok: boolean }[]>(
    Prisma.sql`SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=${t}) AS ok`
  );
  return Boolean(r[0]?.ok);
}

async function auditChild(child: string, fk: string, parent: string, onlyCompany?: number) {
  const rows = await db.$queryRaw<{ parent_company: number; cnt: bigint }[]>(
    Prisma.sql`SELECT p.company_id AS parent_company, COUNT(*)::bigint AS cnt
     FROM ${Prisma.raw(`"${child}"`)} c JOIN ${Prisma.raw(`"${parent}"`)} p ON p.id = c.${Prisma.raw(`"${fk}"`)}
     WHERE c.company_id <> p.company_id${onlyCompany != null ? Prisma.sql` AND p.company_id = ${onlyCompany}` : Prisma.empty}
     GROUP BY p.company_id ORDER BY p.company_id`
  );
  return rows;
}

async function main() {
  console.log(`=== فحص انحراف company_id بين البنود وآبائها — وضع ${APPLY ? `APPLY على الشركة ${companyId}` : "dry-run (قراءة فقط)"} ===\n`);

  let totalMismatch = 0;
  for (const [child, fk, parent] of CHILD_TABLES) {
    if (!(await tableExists(child)) || !(await tableExists(parent))) {
      console.log(`• ${child} → ${parent}: (جدول غير موجود — تجاوز)`);
      continue;
    }
    const rows = await auditChild(child, fk, parent);
    const sum = rows.reduce((s, r) => s + Number(r.cnt), 0);
    totalMismatch += sum;
    if (sum > 0) {
      const breakdown = rows.map((r) => `شركة الأب ${r.parent_company}: ${Number(r.cnt)} صف`).join(" · ");
      console.log(`• ${child} → ${parent}: ${sum} صف مخالف (${breakdown})`);
    } else {
      console.log(`• ${child} → ${parent}: 0 (سليم)`);
    }
  }
  console.log(`\n=== الإجمالي: ${totalMismatch} صفًا مخالفًا (كل الشركات — أرقام فقط، لا فتح بيانات الشركتين الحقيقيتين) ===`);

  if (!APPLY) {
    console.log("\n(dry-run — لا كتابة. للتطبيق على الشركة التجريبية حصرًا: --apply --company=<ID>)");
  } else {
    let fixed = 0;
    console.log(`\n=== APPLY: تصحيح صفوف الأباء في الشركة ${companyId} حصرًا ===`);
    for (const [child, fk, parent] of CHILD_TABLES) {
      if (!(await tableExists(child)) || !(await tableExists(parent))) continue;
      const res = await db.$executeRaw(
        Prisma.sql`UPDATE ${Prisma.raw(`"${child}"`)} c
         SET company_id = p.company_id
         FROM ${Prisma.raw(`"${parent}"`)} p
         WHERE p.id = c.${Prisma.raw(`"${fk}"`)}
           AND c.company_id <> p.company_id
           AND p.company_id = ${companyId}`
      );
      fixed += res;
      if (res > 0) console.log(`✓ ${child}: صُحح ${res} صف`);
    }
    console.log(`\n=== الإجمالي المُصلح: ${fixed} صف ===`);

    // إعادة الفحص بعد التطبيق — idempotent
    let after = 0;
    for (const [child, fk, parent] of CHILD_TABLES) {
      if (!(await tableExists(child)) || !(await tableExists(parent))) continue;
      const rows = await auditChild(child, fk, parent, companyId);
      after += rows.reduce((s, r) => s + Number(r.cnt), 0);
    }
    console.log(`=== المخالف المتبقي على الشركة ${companyId}: ${after} (يجب أن يكون 0) ===`);
    if (after !== 0) process.exit(1);
  }

  await db.$disconnect();
}

main().catch((e) => {
  console.error("فشل السكربت:", e);
  process.exit(1);
});
