import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import { validateBrandingImage } from "@/lib/pdf/branding-assets";
import { buildInvoiceTrialDocument } from "@/lib/pdf/invoice-trial-document";
import { invoicePrintHref, selectInvoiceTrial } from "@/lib/pdf/invoice-trial";

const fixture = { companyId: 5, invoiceNumber: "EX-001", legacy: false };
const env = { nodeEnv: "development", companyId: "5", databaseUrl: "postgresql://demo@127.0.0.1:54573/contrack_r3a_trial" };
const query = (url: string) => new URL(url, "http://127.0.0.1").searchParams;
const optIn = query(invoicePrintHref(15, fixture.invoiceNumber));

describe("isolated R3A print wiring", () => {
  test("the invoice-list print link opts in one trial invoice, defaults to Arabic and allows English PDF", () => {
    expect(invoicePrintHref(15, fixture.invoiceNumber)).toBe("/api/invoices/15/pdf?r3a=preview");
    expect(selectInvoiceTrial(optIn, fixture, 5, env)).toEqual({ mode: "preview", lang: "ar" });
    expect(selectInvoiceTrial(new URLSearchParams("r3a=pdf&lang=en"), fixture, 5, env)).toEqual({ mode: "pdf", lang: "en" });
  });
  test("ordinary invoice, archived copy, and direct/POS printing use legacy", () => {
    const older = { ...fixture, invoiceNumber: "INV-0001" };
    expect(invoicePrintHref(14, older.invoiceNumber)).toBe("/api/invoices/14/pdf");
    expect(selectInvoiceTrial(optIn, older, 5, env)).toBeNull();
    expect(selectInvoiceTrial(optIn, { ...fixture, legacy: true }, 5, env)).toBeNull();
    expect(selectInvoiceTrial(query("/api/invoices/15/pdf"), fixture, 5, env)).toBeNull();
  });
  test("the trial stays off in hosted environments, other databases, and other companies", () => {
    for (const override of [
      { nodeEnv: "production" }, { vercel: "1" }, { vercelEnv: "preview" }, { companyId: undefined },
      { databaseUrl: "postgres://demo@db.example/contrack_r3a_trial" },
      { databaseUrl: "postgres://demo@127.0.0.1/other_db" },
      { databaseUrl: "postgres://demo@127.0.0.1/contrack_r3a_trial?host=db.example" },
    ]) expect(selectInvoiceTrial(optIn, fixture, 5, { ...env, ...override })).toBeNull();
    expect(selectInvoiceTrial(optIn, fixture, 6, env)).toBeNull();
    expect(selectInvoiceTrial(optIn, { ...fixture, companyId: 6 }, 5, env)).toBeNull();
  });
});

const data = {
  invoiceNumber: "EX-001", invoiceDate: "2026-12-11", dueDate: "2026-12-31",
  status: "partial", statusLabel: "جزئية", customer: { name: "Synthetic client", customerCode: "EX-C01", phone: "" },
  items: [{ description: "Service", quantity: 1, unitPrice: 570, discountPct: 0, lineTotal: 570 }],
  subtotal: 570, discountTotal: 0, total: 570, paidAmount: 200, remaining: 370,
  payments: [{ voucherNumber: "EX-R01", vdate: "2026-12-12", method: "Cash", amount: 200 }],
};
const opts = {
  company: { name: "Company & Co.", address: "Kuwait City", email: "accounts@example.com", phone: "" },
  currency: "د.ك", issuedAt: "2026-12-19 14:45",
};

describe("R3A documents", () => {
  test("localized document uses recovered section order and a separate payment register", () => {
    for (const lang of ["ar", "en"] as const) {
      const pdf = buildInvoiceTrialDocument(15, data, opts, { mode: "pdf", lang });
      expect(pdf).toContain(lang === "ar" ? 'lang="ar" dir="rtl"' : 'lang="en" dir="ltr"');
      expect(pdf).toContain(lang === "ar" ? "سندات السداد المرتبطة" : "Payment vouchers");
      expect(pdf).toContain("370.000");
      expect(pdf).toContain("EX-R01");
      const markers = ["issuer", "client", "title", "meta", "items", "totals", "payments", "tail"]
        .map(section => pdf.indexOf(`data-r3a="${section}"`));
      expect(markers.every((pos, i) => pos >= 0 && (i === 0 || pos > markers[i - 1]))).toBe(true);
    }
  });
  test("missing-assets notice and export control are screen-only; its own issuer text is printable", () => {
    for (const lang of ["ar", "en"] as const) {
      const preview = buildInvoiceTrialDocument(15, data, opts, { mode: "preview", lang });
      const pdf = buildInvoiceTrialDocument(15, data, opts, { mode: "pdf", lang });
      expect(preview).toContain('data-r3a="missing-branding"');
      expect(preview).toContain(`href="/api/invoices/15/pdf?r3a=pdf&amp;lang=${lang}"`);
      for (const marker of ["missing-branding", "غير متوفرة", "No company logo", "<img"]) expect(pdf).not.toContain(marker);
      expect(pdf).toContain("Company &amp; Co.");
      expect(pdf).toContain("accounts@example.com");
    }
  });
});

test("the recovered validator refuses another company's logo", async () => {
  const bytes = await sharp({ create: { width: 64, height: 64, channels: 3, background: "white" } }).png().toBuffer();
  const asset = { bytes, slot: "logo" as const, expectedCompanyId: "5" };
  expect(await validateBrandingImage({ ...asset, declaredCompanyId: "6" })).toMatchObject({ ok: false, code: "FOREIGN_COMPANY" });
  expect(await validateBrandingImage({ ...asset, declaredCompanyId: "5" })).toMatchObject({ ok: true, asset: { reencoded: true, declaredCompanyId: "5" } });
});
