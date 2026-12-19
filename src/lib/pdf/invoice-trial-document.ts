import type { InvoiceHtmlOpts, InvoicePdfData } from "./invoice-html";
import { buildBrandedInvoiceHtml, type InvoiceBrandingLang } from "./invoice-html-branded";
import type { RenderPdfPageOptions } from "./render-pdf";

export const R3A_PAGE_FOOTER = {
  displayHeaderFooter: true,
  footerTemplate: '<div style="font-size:8px;color:#7A8A99;width:100%;text-align:center;font-family:sans-serif;">'
    + '<span class="pageNumber"></span> / <span class="totalPages"></span></div>',
} satisfies RenderPdfPageOptions;

const EN_STATUS: ReadonlyMap<string, string> = new Map([
  ["unpaid", "Unpaid"], ["partial", "Partially paid"], ["paid", "Paid"], ["void", "Void"],
]);

// A minimum height pins the footer on the one-sheet fixture without covering overflow.
const PRINT_CSS = `@media print {
  body { min-height: 260mm; display: flex; flex-direction: column; }
  .tail-group { margin-top: auto; }
}`;

const SCREEN_CSS = `
@media screen {
  body { background: #eef2f5; }
  .trial-controls, .trial-paper { width: min(210mm, calc(100% - 32px)); margin-inline: auto; }
  .trial-controls { padding: 16px 0; font: 14px/1.6 system-ui, sans-serif; }
  .trial-controls nav { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; align-items: center; }
  .trial-controls p { margin: 8px 0 0; padding: 8px 12px; color: #60370a; background: #fff3d6; border-radius: 6px; }
  .trial-controls a { display: inline-block; padding: 6px 10px; color: #1f3a5f; }
  .trial-controls a.export { background: #1f3a5f; color: white; border-radius: 5px; text-decoration: none; }
  .trial-paper { background: white; padding: clamp(14px, 5vw, 14mm); margin-bottom: 24px; overflow-wrap: anywhere; }
  .trial-paper :is(.id-row, .meta-row) { flex-wrap: wrap; }
  table.items col, table.pay col { width: auto !important; }
  table.items col:first-child { width: 38% !important; }
  table.items col:nth-child(2) { width: 10% !important; }
  table.items col:nth-child(3) { width: 18% !important; }
  table.items col:nth-child(4) { width: 14% !important; }
  table.items col:nth-child(5) { width: 20% !important; }
  table.pay col:nth-child(2) { width: 26% !important; }
  .totals { max-width: 100%; }
}
@media screen and (max-width: 480px) {
  .trial-controls, .trial-paper { width: calc(100% - 16px); }
  .trial-controls { padding: 8px 0; }
  .trial-paper { padding: 12px; }
  .trial-paper .id-row { gap: 6px; }
  .trial-paper .client { margin-top: 4px; margin-inline-start: auto; }
  .trial-paper .doc-title { margin-top: 18px; }
  .trial-paper .meta-row { gap: 6px 10px; }
  .trial-paper .totals { width: 76%; }
  .trial-paper table.items :is(th, td), .trial-paper table.pay :is(th, td) { padding-inline: 2px; }
  .trial-paper table.items col:first-child { width: 31% !important; }
  .trial-paper table.items col:nth-child(2) { width: 13% !important; }
  .trial-paper table.items col:nth-child(3) { width: 18% !important; }
  .trial-paper table.items col:nth-child(4) { width: 17% !important; }
  .trial-paper table.items col:nth-child(5) { width: 21% !important; }
  .trial-paper table.items :is(th, td).num { white-space: nowrap; font-size: 8.5pt; }
  .trial-paper table.pay td.num { white-space: nowrap; }
}
@media print { .trial-controls { display: none; } }
`;

/** Screen controls/warnings never enter the HTML handed to Chromium for PDF export. */
export function buildInvoiceTrialDocument(
  invoiceId: number,
  data: InvoicePdfData,
  opts: InvoiceHtmlOpts,
  trial: { mode: "preview" | "pdf"; lang: InvoiceBrandingLang },
  now = new Date(),
): string {
  const en = trial.lang === "en";
  const issuedAt = opts.issuedAt || new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kuwait", dateStyle: "short", timeStyle: "short",
  }).format(now);
  const html = buildBrandedInvoiceHtml(en ? { ...data, statusLabel: EN_STATUS.get(data.status) ?? data.statusLabel } : data, {
    ...opts,
    issuedAt,
    currency: en && opts.currency === "د.ك" ? "KWD" : opts.currency,
  }, { mode: "full", lang: trial.lang });
  if (trial.mode === "pdf") return html.replace("</head>", `<style>${PRINT_CSS}</style>\n</head>`);

  const href = `/api/invoices/${invoiceId}/pdf`;
  const controls = `<header class="trial-controls">
  <nav aria-label="${en ? "Invoice preview controls" : "خيارات معاينة الفاتورة"}">
    <strong>${en ? "Test invoice preview · Not for issuance" : "معاينة فاتورة تجريبية · ليست للإصدار"}</strong>
    <span>
      <a href="${href}?r3a=preview&amp;lang=${en ? "ar" : "en"}" lang="${en ? "ar" : "en"}">${en ? "العربية" : "English"}</a>
      <a class="export" href="${href}?r3a=pdf&amp;lang=${trial.lang}">${en ? "Open test PDF" : "فتح PDF تجريبي"}</a>
    </span>
  </nav>
  <p data-r3a="missing-branding">${en
    ? "No company logo, header, or footer image is available. The PDF shows the company's details as text."
    : "الشعار وصورتا الترويسة والتذييل غير متوفرة. بيانات الشركة تظهر كنص في ملف PDF."}</p>
</header>`;
  return html
    .replace("</head>", `<meta name="viewport" content="width=device-width, initial-scale=1">\n<style>${SCREEN_CSS}</style>\n</head>`)
    .replace("<body>", `<body>\n${controls}\n<main class="trial-paper">`)
    .replace("</body>", "</main>\n</body>");
}
