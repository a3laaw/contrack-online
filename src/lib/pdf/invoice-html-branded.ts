/**
 * Branded R3A invoice document, used only by the isolated local trial.
 * The legacy renderer remains separate and unchanged.
 *
 * التخطيط المعتمد للمعاينة (ترتيب مستوحى من Odoo Light لا ألوانه ولا كوده):
 *  1) كتلة المُصدر (شعار + اسم + عنوان + تواصل كنص قابل للبحث والنسخ) في بداية
 *     الصفحة ناحية اليمين في RTL ويسارًا في LTR، مع صورة ترويسة ضيقة أعلاها في
 *     الوضع الكامل.
 *  2) كتلة العميل مستقلة ناحية النهاية (يسار RTL / يمين LTR) أسفلها قليلًا.
 *  3) عنوان «فاتورة EX-001» في سطر مستقل وتحته صف بيانات: تاريخ الفاتورة
 *     والاستحقاق والعقد والحالة.
 *  4) جدول البنود بفواصل أفقية خفيفة بدل بطاقات وأشرطة عريضة.
 *  5) ملخص الإجمالي قبل الخصم والخصم والصافي والمسدد والمتبقي تحت عمود المبلغ.
 *  6) جدول سندات السداد المستقل بجميع أعمدته (السند/التاريخ/الطريقة/المبلغ)
 *     لا مختزر داخل الملخص.
 *  7) الملاحظات إن وجدت، ثم صورة التذييل الاختيارية، ثم سطر خفيف بمعلومات
 *     الإصدار. رقم الصفحة عبر footerTemplate اختياري في renderHtmlToPdf ضمن
 *     هامش الطباعة فلا يغطي المحتوى.
 *
 * غياب الصورة لا يضيف تنبيهًا داخل المستند؛ تبقى بيانات الشركة نفسها كنص. اسم المُصدر غايب → المعاينة توضح النقص
 * وتعلن نفسها مسودة غير جاهزة للإصدار ولا تُقدَّم كمتوافقة قانونيًا.
 * الألوان الثانوية هنا مؤقتة وليست محور الاختبار.
 */

import { ARABIC_FONT_FACE_CSS, ARABIC_TEXT_SHAPE_CSS } from "./font-data";
import { fmt3, type InvoiceHtmlOpts, type InvoicePdfData } from "./invoice-html";

export type InvoiceBrandingMode = "none" | "logo" | "full";
export type InvoiceBrandingLang = "ar" | "en";

/** أصل هوية مُعاد ترميزه محليًا — data URL حصريًا، بلا مسارات ولا روابط خارجية */
export interface InvoiceBrandingAsset {
  dataUrl: string;
  mime: "image/png" | "image/jpeg";
  width?: number;
  height?: number;
}

export interface InvoiceBrandingAssets {
  logo?: InvoiceBrandingAsset | null;
  header?: InvoiceBrandingAsset | null;
  footer?: InvoiceBrandingAsset | null;
}

export interface InvoiceBrandingOptions {
  mode: InvoiceBrandingMode;
  lang?: InvoiceBrandingLang;
  assets?: InvoiceBrandingAssets;
}

/** هل التخطيط الجديد نشط؟ (غياب الخيار أو "none" = المسار القديم حرفيًا) */
export function isBrandedLayoutActive(branding?: InvoiceBrandingOptions): boolean {
  return branding?.mode === "logo" || branding?.mode === "full";
}

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** مرآة الجسم القديم — الخصم % يظهر عندئذ وإلا «—» (حرفيًا كالقديم) */
function discountCell(pct: number): string {
  return pct ? `${fmt3(pct)}%` : "—";
}

interface BrandingTexts {
  dir: "rtl" | "ltr";
  lang: "ar" | "en";
  invoice: string;
  clientLabel: string;
  meta: { date: string; due: string; contract: string; status: string };
  cols: { desc: string; qty: string; unit: string; disc: string; amount: string };
  totals: { before: string; discount: string; net: string; paid: string; remaining: string };
  paymentsTitle: string;
  payCols: { voucher: string; date: string; method: string; amount: string };
  notes: string;
  phone: string;
  issuerMissing: string;
  draftNote: string;
  tail: string;
  previewNote: string;
  voidLabel: string;
  legacyNote: string;
}

const AR_TEXTS: BrandingTexts = {
  dir: "rtl",
  lang: "ar",
  invoice: "فاتورة",
  clientLabel: "فاتورة إلى",
  meta: { date: "تاريخ الفاتورة", due: "الاستحقاق", contract: "العقد", status: "الحالة" },
  cols: { desc: "البيان", qty: "الكمية", unit: "سعر الوحدة", disc: "الخصم", amount: "الإجمالي" },
  totals: { before: "الإجمالي قبل الخصم", discount: "الخصم", net: "الصافي المفوتر", paid: "المسدد", remaining: "المتبقي" },
  paymentsTitle: "سندات السداد المرتبطة",
  payCols: { voucher: "السند", date: "التاريخ", method: "الطريقة", amount: "المبلغ" },
  notes: "ملاحظات",
  phone: "هاتف",
  issuerMissing: "اسم المُصدر غير متوفر",
  draftNote: "مسودة معاينة بهوية مؤقتة — غير جاهزة للإصدار ولا تُقدَّم كمتوافقة قانونيًا",
  tail: "تاريخ الإصدار",
  previewNote: "معاينة هوية مؤقتة — غير مخصصة للإصدار",
  voidLabel: "ملغاة",
  legacyNote: "فاتورة ترحيلية (ما قبل النواة المزدوجة) — بلا قيد محاسبي",
};

const EN_TEXTS: BrandingTexts = {
  dir: "ltr",
  lang: "en",
  invoice: "Invoice",
  clientLabel: "Invoice to",
  meta: { date: "Invoice date", due: "Due date", contract: "Contract", status: "Status" },
  cols: { desc: "Description", qty: "Qty", unit: "Unit price", disc: "Discount", amount: "Amount" },
  totals: { before: "Subtotal", discount: "Discount", net: "Net total", paid: "Paid", remaining: "Remaining" },
  paymentsTitle: "Payment vouchers",
  payCols: { voucher: "Voucher", date: "Date", method: "Method", amount: "Amount" },
  notes: "Notes",
  phone: "Phone",
  issuerMissing: "Issuer name missing",
  draftNote: "Identity preview draft — not ready for issuance and not presented as legally compliant",
  tail: "Issued at",
  previewNote: "Temporary identity preview — not for issuance",
  voidLabel: "Void",
  legacyNote: "Legacy (pre dual-core) invoice — no accounting entry",
};

function brandedCss(primary: string, dir: "rtl" | "ltr"): string {
  // ملخص الإجماليات يقع تحت عمود المبلغ: آخر عمود في RTL هو أقصى اليسار
  // فالصندوق يُدفع يسارًا (margin-right:auto)، وفي LTR أقصى اليمين (margin-left:auto).
  const totalsAlign = dir === "rtl" ? "margin-right:auto; margin-left:0;" : "margin-left:auto; margin-right:0;";
  const startAlign = dir === "rtl" ? "right" : "left";
  return `
@page { size: A4; margin: 14mm; }
${ARABIC_FONT_FACE_CSS}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  direction: ${dir};
  font-family: "NotoNaskhArabic", "Traditional Arabic", sans-serif;
  color: #101820;
  font-size: 10pt;
  ${ARABIC_TEXT_SHAPE_CSS}
}
.r3a-brand-header-img { width: 100%; height: 4.5mm; object-fit: contain; object-position: left center; display: block; margin: 0 0 4mm; }
.id-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 10mm; }
.issuer { text-align: ${startAlign}; max-width: 100mm; }
.issuer-logo { width: 14mm; height: 14mm; object-fit: contain; display: block; margin: 0 0 2.5mm; }
.issuer-name { font-size: 13.5pt; font-weight: 700; color: ${primary}; margin: 0 0 1mm; }
.issuer-line { font-size: 9pt; color: #4A5B6B; margin: 0; line-height: 1.55; }
.client { text-align: ${startAlign}; margin-top: 11mm; max-width: 72mm; }
.client-label { font-size: 8.5pt; color: #7A8A99; margin: 0 0 1mm; letter-spacing: 0.3px; }
.client-name { font-size: 10.5pt; font-weight: 700; margin: 0 0 1mm; }
.client-line { font-size: 9pt; color: #4A5B6B; margin: 0; line-height: 1.55; }
.doc-title { font-size: 15pt; font-weight: 700; color: #101820; margin: 8mm 0 0; }
.doc-title .inv-no { color: ${primary}; letter-spacing: 0.5px; }
.draft-strip { margin: 3mm 0 0; font-size: 9pt; font-weight: 700; color: #B03A2E; background: #F7E9E7; padding: 1.8mm 3mm; border-radius: 1.5mm; display: inline-block; }
.meta-row { display: flex; justify-content: space-between; gap: 6mm; margin-top: 3mm; padding: 2.5mm 0; border-top: 0.3mm solid #D9E2EA; border-bottom: 0.3mm solid #D9E2EA; }
.meta-item { font-size: 9pt; color: #4A5B6B; }
.meta-item b { color: #101820; font-weight: 700; display: block; }
table.items { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 5mm; }
thead { display: table-header-group; }
table.items th { text-align: ${startAlign}; font-size: 8.8pt; color: #7A8A99; font-weight: 700; padding: 0 0 2mm; border-bottom: 0.4mm solid #9FB1C1; background: none; }
table.items td { font-size: 9.5pt; padding: 2.6mm 0; border-bottom: 0.3mm solid #E3E8EE; background: none; }
table.items td.desc { text-align: ${startAlign}; }
table.items th.num, table.items td.num, table.pay th.num, table.pay td.num { text-align: end; }
.totals { width: 84mm; ${totalsAlign} margin-top: 5mm; page-break-inside: avoid; }
.tot-row { display: flex; justify-content: space-between; align-items: baseline; padding: 1.7mm 0; font-size: 9.5pt; }
.tot-row + .tot-row { border-top: 0.2mm solid #EDF1F5; }
.tot-label { color: #4A5B6B; }
.tot-value { font-weight: 700; white-space: nowrap; }
.tot-value.primary { color: ${primary}; font-size: 10.5pt; }
.tot-value.neg { color: #B03A2E; }
.tot-value.pos { color: #1E7D4F; }
.tot-value.accent { color: #2E86AB; }
.pay-title { font-size: 10.5pt; font-weight: 700; color: #101820; margin: 6mm 0 2mm; }
table.pay { width: 100%; border-collapse: collapse; table-layout: fixed; }
table.pay th { text-align: ${startAlign}; font-size: 8.8pt; color: #7A8A99; font-weight: 700; padding: 0 0 2mm; border-bottom: 0.4mm solid #9FB1C1; background: none; }
table.pay td { font-size: 9.3pt; padding: 2.2mm 2mm; border-bottom: 0.3mm solid #E3E8EE; background: none; }
table.pay th { padding-inline: 2mm; }
table.pay th:first-child, table.pay th:nth-child(2), table.pay td:first-child, table.pay td:nth-child(2) { text-align: center; }
table.pay td:first-child { overflow-wrap: anywhere; }
table.pay td:nth-child(2) bdi { white-space: nowrap; }
table.pay tr { break-inside: avoid; }
.notes { font-size: 9pt; color: #4A5B6B; margin: 5mm 0 0; line-height: 1.6; }
.brand-footer-img { display: block; width: 32mm; height: 2.4mm; object-fit: contain; margin: 2.5mm auto 0; }
.tail-group { break-inside: avoid; }
.tail { margin-top: 5mm; padding-top: 2.5mm; border-top: 0.3mm solid #D9E2EA; font-size: 8.5pt; color: #7A8A99; text-align: center; }
`.trim();
}

/**
 * بناء HTML الفاتورة بالتخطيط الجديد — يُستدعى فقط عند وضعي logo/full للمعاينة.
 * كل النصوص الديناميكية مهرَّبة عبر esc قبل دخول HTML، والأصول data URLs مغلقة
 * تمر كما هي (توليدنا المحلي) بلا أي مصدر خارجي أو مسار من المستخدم.
 */
export function buildBrandedInvoiceHtml(
  data: InvoicePdfData,
  opts: InvoiceHtmlOpts,
  branding: InvoiceBrandingOptions
): string {
  const lang: InvoiceBrandingLang = branding.lang === "en" ? "en" : "ar";
  const t = lang === "en" ? EN_TEXTS : AR_TEXTS;
  const dir = t.dir;
  const primary = (opts.primary || "#1F3A5F").toUpperCase();
  const cur = opts.currency;
  const assets = branding.assets || {};
  const full = branding.mode === "full";

  const issuerName = (opts.company.name || "").trim();
  const issuerMissing = !issuerName;

  // صورة الترويسة الضيقة أعلى هوية المُصدر — وضع كامل فقط، وغياب الأصل لا يضيف نصًا للفاتورة
  const headerImg =
    full && assets.header
      ? `<img class="r3a-brand-header-img" data-r3a="brand-header" src="${assets.header.dataUrl}" alt="header-image">`
      : "";

  const logoImg = assets.logo
    ? `<img class="issuer-logo" data-r3a="logo" src="${assets.logo.dataUrl}" alt="logo-image">`
    : "";

  const ltrText = (value: string) => `<bdi dir="ltr">${esc(value)}</bdi>`;
  const contactLine = [
    opts.company.phone ? `${esc(t.phone)}: ${ltrText(opts.company.phone)}` : "",
    opts.company.email ? ltrText(opts.company.email) : "",
  ].filter(Boolean).join(" | ");

  const identityRow = `<div class="id-row" data-r3a="identity">
  <div class="issuer" data-r3a="issuer">
    ${logoImg}
    <p class="issuer-name">${esc(issuerName || t.issuerMissing)}</p>
    ${opts.company.address ? `<p class="issuer-line">${esc(opts.company.address)}</p>` : ""}
    ${contactLine ? `<p class="issuer-line">${contactLine}</p>` : ""}
  </div>
  <div class="client" data-r3a="client">
    <p class="client-label">${esc(t.clientLabel)}</p>
    <p class="client-name">${esc(data.customer.name)}${data.customer.customerCode ? ` <span dir="ltr">(${esc(data.customer.customerCode)})</span>` : ""}</p>
    ${data.customer.phone ? `<p class="client-line">${esc(t.phone)}: ${ltrText(data.customer.phone)}</p>` : ""}
    ${data.customer.address ? `<p class="client-line">${esc(data.customer.address)}</p>` : ""}
  </div>
</div>`;

  const title = `<h1 class="doc-title" data-r3a="title">${esc(t.invoice)} <span class="inv-no" dir="ltr">${esc(data.invoiceNumber)}</span></h1>`;
  const draftStrip = issuerMissing
    ? `<div class="draft-strip" data-r3a="draft">${esc(t.draftNote)}</div>`
    : "";

  const metaCell = (label: string, value: string, ltr = false) =>
    `<span class="meta-item">${esc(label)} <b${ltr ? ' dir="ltr"' : ""}>${esc(value)}</b></span>`;
  const metaRow = `<div class="meta-row" data-r3a="meta">
  ${metaCell(t.meta.date, data.invoiceDate, true)}
  ${metaCell(t.meta.due, data.dueDate, true)}
  ${data.contractNumber ? metaCell(t.meta.contract, data.contractNumber, true) : ""}
  ${metaCell(t.meta.status, data.statusLabel)}
</div>`;

  const statusStrip =
    data.status === "void"
      ? `<div class="draft-strip" data-r3a="void">${esc(t.voidLabel)}${data.voidReason ? ` — ${esc(data.voidReason)}` : ""}${data.legacy ? " · ترحيلية أرشيفية" : ""}</div>`
      : data.legacy
        ? `<div class="draft-strip" data-r3a="legacy">${esc(t.legacyNote)}</div>`
        : "";

  const colgroup = `<colgroup><col style="width:56mm"><col style="width:20mm"><col style="width:28mm"><col style="width:18mm"><col style="width:28mm"></colgroup>`;
  const itemRows = data.items
    .map(
      (it) =>
        `<tr><td class="desc">${esc(it.description)}</td>` +
        `<td class="num">${fmt3(it.quantity)}</td>` +
        `<td class="num">${fmt3(it.unitPrice)}</td>` +
        `<td class="num">${discountCell(it.discountPct)}</td>` +
        `<td class="num">${fmt3(it.lineTotal)}</td></tr>`
    )
    .join("\n    ");
  const itemsTable = `<table class="items" data-r3a="items">
  ${colgroup}
  <thead><tr><th>${esc(t.cols.desc)}</th><th class="num">${esc(t.cols.qty)}</th><th class="num">${esc(t.cols.unit)}</th><th class="num">${esc(t.cols.disc)}</th><th class="num">${esc(t.cols.amount)}</th></tr></thead>
  <tbody>
    ${itemRows}
  </tbody>
</table>`;

  const totalsRows: string[] = [];
  if (data.discountTotal) {
    totalsRows.push(`<div class="tot-row"><span class="tot-label">${esc(t.totals.before)}</span><span class="tot-value" dir="ltr">${fmt3(data.subtotal)} ${esc(cur)}</span></div>`);
    totalsRows.push(`<div class="tot-row"><span class="tot-label">${esc(t.totals.discount)}</span><span class="tot-value neg" dir="ltr">−${fmt3(data.discountTotal)} ${esc(cur)}</span></div>`);
  }
  totalsRows.push(`<div class="tot-row"><span class="tot-label">${esc(t.totals.net)}</span><span class="tot-value primary" dir="ltr">${fmt3(data.total)} ${esc(cur)}</span></div>`);
  totalsRows.push(`<div class="tot-row"><span class="tot-label">${esc(t.totals.paid)}</span><span class="tot-value pos" dir="ltr">${fmt3(data.paidAmount)} ${esc(cur)}</span></div>`);
  totalsRows.push(`<div class="tot-row"><span class="tot-label">${esc(t.totals.remaining)}</span><span class="tot-value ${data.remaining > 0 ? "accent" : "pos"}" dir="ltr">${fmt3(data.remaining)} ${esc(cur)}</span></div>`);
  const totals = `<div class="totals" data-r3a="totals">
  ${totalsRows.join("\n  ")}
</div>`;

  // جدول سندات السداد مستقل بجميع أعمدته — لا يختزر داخل الملخص
  const paymentsSection =
    data.payments.length > 0
      ? `<p class="pay-title">${esc(t.paymentsTitle)}</p>
<table class="pay" data-r3a="payments">
  <colgroup><col style="width:34mm"><col style="width:30mm"><col style="width:44mm"><col style="width:42mm"></colgroup>
  <thead><tr><th>${esc(t.payCols.voucher)}</th><th>${esc(t.payCols.date)}</th><th>${esc(t.payCols.method)}</th><th class="num">${esc(t.payCols.amount)}</th></tr></thead>
  <tbody>
    ${data.payments
      .map(
        (p) =>
          `<tr><td><bdi dir="ltr">${esc(p.voucherNumber)}</bdi></td><td><bdi dir="ltr">${esc(p.vdate)}</bdi></td><td>${esc(p.method || "—")}</td><td class="num">${fmt3(p.amount)} ${esc(cur)}</td></tr>`
      )
      .join("\n    ")}
  </tbody>
</table>`
      : "";

  const notes =
    data.notes && data.notes.trim()
      ? `<p class="notes" data-r3a="notes">${esc(t.notes)}: ${esc(data.notes)}</p>`
      : "";

  // صورة التذييل الصغيرة قرب التذييل — وضع كامل فقط
  const footerImg = full && assets.footer
    ? `<img class="brand-footer-img" data-r3a="brand-footer" src="${assets.footer.dataUrl}" alt="footer-image">`
    : "";

  const tail = `<div class="tail" data-r3a="tail">${esc(t.tail)}: <bdi dir="ltr">${esc(opts.issuedAt || "")}</bdi> · ${esc(t.previewNote)}</div>`;

  const body = `${headerImg}
${identityRow}
${title}
${draftStrip}
${metaRow}
${statusStrip}
${itemsTable}
${totals}
${paymentsSection}
${notes}
<div class="tail-group">${tail}${footerImg}</div>`;

  return `<!DOCTYPE html>
<html lang="${t.lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<title>${esc(`${t.invoice} ${data.invoiceNumber}`)}</title>
<style>
${brandedCss(primary, dir)}
</style>
</head>
<body>
${body}
</body>
</html>`;
}
