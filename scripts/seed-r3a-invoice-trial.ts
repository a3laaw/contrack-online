import { PrismaClient } from "@prisma/client";
import { isLocalTrialDatabase, R3A_TRIAL_INVOICE_NUMBER } from "../src/lib/pdf/invoice-trial";

if (!isLocalTrialDatabase(process.env.DATABASE_URL)) throw new Error("Expected only the fresh loopback R3A database");
const db = new PrismaClient();
try {
  const companies = await db.company.findMany({ select: { id: true, name: true } });
  if (companies.length !== 1 || companies[0].name !== "شركة التجربة المحلية" || await db.invoice.count() !== 0) {
    throw new Error("Expected a single fresh synthetic company and no invoices");
  }
  const companyId = companies[0].id;
  await db.$transaction(async tx => {
    await tx.setting.create({
      data: { companyId, companyName: "شركة مثال الكويت | Example Kuwait Co.", companyAddress: "مدينة الكويت | Kuwait City",
        companyPhone: "+965 0000 0000", companyEmail: "accounts@example.com" },
    });
    const customer = await tx.customer.create({
      data: { companyId, customerCode: "EX-C01", name: "العميل التجريبي | Sample Client", address: "السالمية | Salmiya" },
    });
    const old = await tx.invoice.create({ data: {
      companyId, customerId: customer.id, invoiceNo: 1, invoiceNumber: "INV-0001", invoiceDate: "2026-11-24",
      legacy: true, subtotal: 100, total: 100, items: { create: { companyId, description: "بند أرشيفي", quantity: 1, unitPrice: 100, lineTotal: 100 } },
    } });
    const demo = await tx.invoice.create({ data: {
      companyId, customerId: customer.id, invoiceNo: 2, invoiceNumber: R3A_TRIAL_INVOICE_NUMBER,
      invoiceDate: "2026-12-11", dueDate: "2026-12-31", subtotal: 600, discountTotal: 30, total: 570,
      paidAmount: 200, status: "partial",
      items: { create: [
        { companyId, description: "مراجعة مخططات | Drawing review", quantity: 2, unitPrice: 150, discountPct: 10, lineTotal: 270, sortOrder: 0 },
        { companyId, description: "تقرير فني | Technical report", quantity: 1, unitPrice: 300, lineTotal: 300, sortOrder: 1 },
      ] },
    } });
    for (const [i, [amount, method]] of ([[125, "نقدي"], [75, "تحويل بنكي"]] as const).entries()) {
      const voucher = await tx.voucher.create({ data: {
        companyId, voucherNumber: `EX-R0${i + 1}`, vtype: "receipt", vdate: `2026-12-1${i + 2}`,
        party: customer.name, partyType: "customer", partyId: customer.id, amount, method,
      } });
      await tx.invoicePaymentLink.create({ data: { companyId, invoiceId: demo.id, voucherId: voucher.id, amount } });
    }
    console.log(JSON.stringify({ companyId, demoId: demo.id, legacyId: old.id }));
  });
} finally {
  await db.$disconnect();
}
