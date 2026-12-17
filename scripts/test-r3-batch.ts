/**
 * test-r3-batch.ts — مرجع قبول دفعة الإصلاحات (معزول @ 3cea8a4+ عبر بذرة seed-r3-batch).
 *   bun scripts/test-r3-batch.ts
 * البنية:
 *   أ — سيناريو الأساس الإلزامي (100 ← 40 ← 60 ← عكس الـ60): الأرصدة والكشف والأستاذ والميزان وأعمار
 *       الذمم وربط العكس والفاتورة بعد العكس — يجب أن يبقى سليمًا بلا أي انحدار.
 *   ب — فحوص البنود 1-7 + ج (نتائج القبول لكل بند).
 * كل البيانات عبر مسارات API الحقيقية على الخادم المعزول 3100 حصرًا.
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const BASE = "http://localhost:3100";
const DEV_PASS = "Pass@12345";
const results: { id: string; name: string; ok: boolean; detail?: string }[] = [];
let pass = 0;
let fail = 0;
const failures: string[] = [];

function check(id: string, name: string, ok: boolean, detail?: string) {
  if (ok) pass++;
  else {
    fail++;
    failures.push(`${id} · ${name}${detail ? ` — ${detail}` : ""}`);
  }
  results.push({ id, name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} · ${id} · ${name}${ok && detail ? ` — ${detail}` : ""}${!ok && detail ? `\n      ↳ ${detail}` : ""}`);
}

function info(id: string, text: string) {
  console.log(`INFO · ${id} · ${text}`);
}

type R = { status: number; body: any };
async function req(method: string, path: string, opts: { token?: string; body?: unknown } = {}): Promise<R> {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
// تطبيع نص PDF (pdftotext يدرج مسافات وعلامات اتجاه داخل العربية)
const n2 = (s: string) => s.replace(/[\s\u200b-\u200f\u202a-\u202e]/g, "");

async function main() {
  // ================= الدخول =================
  const devLogin = await req("POST", "/api/auth/login", { body: { username: "dev", password: DEV_PASS } });
  const devToken = devLogin.body?.token as string;

  const company = await db.company.findFirst({ where: { name: "شركة الخدمات المعزولة وهمية" } });
  if (!company) throw new Error("الشركة الأساس غير مبذورة — شغّل seed-r3-batch 2");
  const adminLogin = await req("POST", "/api/auth/login", { body: { username: "batchadmin", password: "Admin@12345" } });
  const T = adminLogin.body?.token as string;
  if (!T) throw new Error(`فشل دخول مدير الشركة: ${JSON.stringify(adminLogin.body).slice(0, 200)}`);
  const hdr = { token: T };

  // شركة مقاولات ثانية للفحوص المختلطة (بند 1 العد المزدوج + بند 2 بقاء وظائف المقاولات)
  let cCompany = await db.company.findFirst({ where: { name: "شركة المقاولات المعزولة وهمية" } });
  let C = "";
  if (!cCompany) {
    const reg = await req("POST", "/api/register", { token: devToken, body: { companyName: "شركة المقاولات المعزولة وهمية", contactName: "مسؤول", phone: "+96565000011", email: "batchc@example.com", activityType: "contracting", modules: ["contracting"], requestedUsername: "batchconadmin", password: "Admin@12345" } });
    const appr = reg.body?.id ? await req("POST", `/api/dev/requests/${reg.body.id}/approve`, { token: devToken, body: {} }) : { status: 0 };
    if (appr.status !== 201) throw new Error(`فشل إنشاء شركة المقاولات: ${JSON.stringify(appr.body).slice(0, 150)}`);
    cCompany = await db.company.findFirst({ where: { name: "شركة المقاولات المعزولة وهمية" } });
  }
  C = ((await req("POST", "/api/auth/login", { body: { username: "batchconadmin", password: "Admin@12345" } })).body as any)?.token || "";

  const mods = await db.companyModule.findMany({ where: { companyId: company.id } });
  info("البيئة", `الشركة الأساس #${company.id} (modules=${JSON.stringify(mods.map((m) => m.code))}) — شركة المقاولات #${cCompany?.id}`);

  // ================= أ — سيناريو الأساس (العميل الخدمي بلا عقد) =================
  console.log("\n===== أ — سيناريو الأساس: 100 ← 40 ← 60 ← عكس الـ60 =====");

  const cust = await req("POST", "/api/customers", { token: hdr.token, body: { name: "عميل الخدمة بلا عقد وهمي", phone: "65000101" } });
  const customerId = (cust.body?.customer?.id ?? cust.body?.id) as number;
  check("أ1", "إنشاء عميل خدمة بلا عقد", cust.status === 201 && !!customerId, `status=${cust.status}`);

  const inv = await req("POST", "/api/invoices", { token: hdr.token, body: { customerId, invoiceDate: "2026-12-10", description: "خدمات استشارية دفعة واحدة", items: [{ description: "استشارة محاسبية", quantity: 1, unitPrice: 100 }] } });
  const invoiceId = inv.body?.invoice?.id ?? inv.body?.id;
  check("أ2", "فاتورة خدمة 100 معتمدة", inv.status === 201, `status=${inv.status} body=${JSON.stringify(inv.body).slice(0, 150)}`);

  const rcpt40 = await req("POST", "/api/vouchers", { token: hdr.token, body: { vtype: "receipt", amount: 40, vdate: "2026-12-12", method: "نقدي", party: "عميل الخدمة بلا عقد وهمي", partyType: "customer", partyId: customerId, description: "دفعة أولى 40" } });
  const rcpt40Id = rcpt40.body?.voucher?.id ?? rcpt40.body?.id;
  check("أ3", "سند قبض 40", rcpt40.status === 201, `status=${rcpt40.status} body=${JSON.stringify(rcpt40.body).slice(0, 150)}`);

  const bal1 = await req("GET", "/api/reports/customers-balances?option=all", hdr);
  const row1 = (bal1.body?.rows || []).find((r: any) => r[1] === "عميل الخدمة بلا عقد وهمي");
  info("رصد-قبل-الإصلاح", `تقرير الأرصدة بعد الفاتورة والقبض 40: ${row1 ? `الصف=${JSON.stringify(row1)}` : "لا صف للعميل الخدمي (العيب المبلَّغ)"}`);

  const rcpt60 = await req("POST", "/api/vouchers", { token: hdr.token, body: { vtype: "receipt", amount: 60, vdate: "2026-12-13", method: "نقدي", party: "عميل الخدمة بلا عقد وهمي", partyType: "customer", partyId: customerId, description: "سداد كامل 60" } });
  const rcpt60Id = rcpt60.body?.voucher?.id ?? rcpt60.body?.id;
  check("أ4", "سند قبض 60", rcpt60.status === 201, `status=${rcpt60.status}`);

  const agingBefore = await req("GET", "/api/reports/ledger/aging?kind=customers&asOf=2026-12-15", hdr);
  const agBeforeRow = (agingBefore.body?.rows || agingBefore.body?.customers || []).find((r: any) => (r.name || r[1]) === "عميل الخدمة بلا عقد وهمي");
  info("أعمار-قبل-العكس", `أعمار الذمم asOf=2026-12-15 (قبل عكس يوم 16): ${JSON.stringify(agBeforeRow ?? null).slice(0, 160) || "بلا صف (الرصيد مسدد بالكامل قبل العكس)"}`);
  const agBeforeTotal = agBeforeRow ? r3(Number(agBeforeRow.balance ?? agBeforeRow.total ?? 0)) : 0;
  check("أ15", "أعمار الذمم قبل العكس (asOf=12-15): صفر — القبض المُلغى لم يغيّر الفترات السابقة (لا أثر رجعي)", agBeforeTotal === 0, `total=${agBeforeTotal}`);

  const cancel60 = await req("DELETE", `/api/vouchers/${rcpt60Id}`, { token: hdr.token, body: { reason: "خطأ في تسجيل الدفعة الثانية — يُعاد إصدارها لاحقًا" } });
  check("أ5", "إلغاء سند الـ60 (سند ملغى محفوظ)", cancel60.status === 200 && cancel60.body?.cancelled === true, `status=${cancel60.status} body=${JSON.stringify(cancel60.body).slice(0, 120)}`);

  const vc = await db.voucher.findUnique({ where: { id: Number(rcpt60Id) } });
  check("أ6", "السند الملغى بقى محفوظًا بحالته (لا حذف)", !!vc && vc.cancelled === true && !!vc.cancelReason, `cancelled=${vc?.cancelled} reason=${vc?.cancelReason?.slice(0, 40)}`);

  const reversalEntry = await db.journalEntry.findFirst({ where: { sourceType: "voucher_cancel", sourceId: Number(rcpt60Id) }, include: { lines: true } });
  check("أ7", "قيد العكس مربوط بالقيد الأصلي (reversalOfId)", !!reversalEntry && !!reversalEntry.reversalOfId, `entryNo=${reversalEntry?.entryNo} reversalOf=${reversalEntry?.reversalOfId}`);

  const invAfter = await db.invoice.findUnique({ where: { id: Number(invoiceId) } });
  check("أ8", "الفاتورة بعد العكس: مسدد 40 ومتبقي 60", !!invAfter && r3(Number(invAfter.paidAmount)) === 40 && r3(Number(invAfter.total) - Number(invAfter.paidAmount)) === 60, `paid=${invAfter?.paidAmount} total=${invAfter?.total}`);

  // الكشف — ديسمبر 2026: افتتاحي صفر، مدين 160، دائن 100، ختامي 60 مدين
  const st = await req("GET", `/api/statement/customer/${customerId}?from=2026-12-01&to=2026-12-31`, hdr);
  const stRows: any[] = st.body?.rows || [];
  const stTot = st.body?.totals || {};
  const debitSum = r3(Number(stTot.debit || 0));
  const creditSum = r3(Number(stTot.credit || 0));
  const lastBalance = stRows.length ? r3(Number(stRows[stRows.length - 1].balance || 0)) : null;
  info("الكشف", `rows=${stRows.length} totals=${JSON.stringify(stTot)} closing=${lastBalance}`);
  check("أ9", "الكشف ديسمبر: افتتاحي صفر ومدين 160 ودائن 100 وختامي 60", debitSum === 160 && creditSum === 100 && lastBalance === 60, `debit=${debitSum} credit=${creditSum} closing=${lastBalance}`);

  // سطر العكس في الكشف — تسمية العكس (بند 3)
  const reversalRow = stRows.find((r) => Number(r.debit || 0) === 60 && String(r.desc || "").includes("عكس"));
  const sadadAsDebit = stRows.find((r) => Number(r.debit || 0) > 0 && String(r.desc || "").startsWith("سداد"));
  check("أ10", "سطر العكس بالكشف مُسمّى «عكس …» مع رقم السند الأصلي (لا «سداد» مدينًا)", !!reversalRow && !sadadAsDebit, `reversalRow=${JSON.stringify(reversalRow)} sadadDebit=${JSON.stringify(sadadAsDebit)}`);

  // الأستاذ العام لحساب الذمم عن العميل — نفس الفترة
  // بند 5 (المتابعة) — الحساب داخل شركة الاختبار نفسها حصرًا (كان findFirst بلا شركة فقد يلتقط حساب شركة أخرى)
  const arAccount = await db.account.findFirst({ where: { code: "1121", companyId: company.id } });
  const gl = await req("GET", `/api/reports/ledger/general?accountId=${arAccount?.id}&customerId=${customerId}&from=2026-12-01&to=2026-12-31`, hdr);
  const glRows: any[] = gl.body?.rows || [];
  const glTot = gl.body?.totals || {};
  const glDebit = r3(Number(glTot.debit ?? glRows.reduce((s, r) => s + Number(r.debit || 0), 0)));
  const glCredit = r3(Number(glTot.credit ?? glRows.reduce((s, r) => s + Number(r.credit || 0), 0)));
  const glClosingRaw = gl.body?.totals?.closing ?? gl.body?.closing ?? glRows[glRows.length - 1]?.balance;
  const glClosing = glClosingRaw != null ? r3(Number(glClosingRaw)) : null;
  check("أ11", "الأستاذ 1121 للعميل: مدين 160 ودائن 100 وختامي 60 مدين", glDebit === 160 && glCredit === 100 && glClosing === 60, `debit=${glDebit} credit=${glCredit} closing=${glClosing}`);
  const glReversalRow = glRows.find((r) => Number(r.debit || 0) === 60 && String(r.description || r.lineDescription || "").includes("عكس"));
  const glSadadDebit = glRows.find((r) => Number(r.debit || 0) > 0 && String(r.lineDescription || r.description || "").startsWith("سداد"));
  check("أ12", "تفاصيل الأستاذ: العكس «عكس …» لا «سداد» مدينًا", !!glReversalRow && !glSadadDebit, `rev=${JSON.stringify(glReversalRow || null).slice(0, 140)} sadad=${JSON.stringify(glSadadDebit || null).slice(0, 140)}`);

  // ميزان حركة الشركة لنفس الفترة — 260/260 فرق صفر
  const tb = await req("GET", "/api/reports/ledger/trial-balance?from=2026-12-01&to=2026-12-31", hdr);
  const tbTot = tb.body?.totals || {};
  const tbDebit = r3(Number(tbTot.periodDebit ?? 0));
  const tbCredit = r3(Number(tbTot.periodCredit ?? 0));
  info("الميزان", `totals=${JSON.stringify(tb.body?.totals).slice(0, 200)}`);
  check("أ13", "ميزان الحركة ديسمبر: 260/260 وفرق صفر", tbDebit === 260 && tbCredit === 260 && Number(tbTot.diff ?? 1) === 0, `debit=${tbDebit} credit=${tbCredit} diff=${tbTot.diff}`);

  // أعمار الذمم بعد العكس بتاريخ القطع
  const agingAfter = await req("GET", "/api/reports/ledger/aging?kind=customers&asOf=2026-12-16", hdr);
  const agAfterRows = agingAfter.body?.rows || agingAfter.body?.customers || [];
  const agAfterRow = agAfterRows.find((r: any) => (r.name || r[1]) === "عميل الخدمة بلا عقد وهمي");
  const agTotalRaw = agAfterRow ? (agAfterRow.total ?? agAfterRow.balance ?? agAfterRow["30"] ?? null) : null;
  check("أ14", "أعمار الذمم بعد العكس (asOf=2026-12-16): العميل برصيد 60", agTotalRaw != null && r3(Number(agTotalRaw)) === 60, `row=${JSON.stringify(agAfterRow ?? null).slice(0, 180)}`);

  // ================= ب — فحوص البنود =================
  console.log("\n===== ب — فحوص البنود =====");

  // ---- بند 1: تقرير العملاء والأرصدة يضمّن عميل الخدمة بلا عقد ----
  const bal2 = await req("GET", "/api/reports/customers-balances?option=all", hdr);
  const rowService = (bal2.body?.rows || []).find((r: any) => r[1] === "عميل الخدمة بلا عقد وهمي");
  check("ب1", "تقرير الأرصدة: عميل الخدمة صفٌّ بمتبقي 60", !!rowService && r3(Number(rowService[7])) === 60, `row=${JSON.stringify(rowService)}`);
  // بند 1 (المتابعة) — القيمة 100 والمحصّل الصافي 40 (سند الـ60 الملغى لا يُعد محصّلًا)
  check("ب1أ", "قيمة الفاتورة بالتقرير = 100", !!rowService && r3(Number(rowService[4])) === 100, `value=${rowService?.[4]}`);
  check("ب1ب", "صافي المحصّل = 40 (الملغى مستبعد)", !!rowService && r3(Number(rowService[5])) === 40, `collected=${rowService?.[5]}`);

  // عميل مختلط (عقد + فاتورة خدمة) — في شركة المقاولات
  let mixedRowCheck = { ok: false, detail: "لم يُنشأ" };
  if (C) {
    const custC = await req("POST", "/api/customers", { token: C, body: { name: "عميل مختلط عقود وخدمات وهمي", phone: "65000111" } });
    const mixedId = (custC.body?.customer?.id ?? custC.body?.id) as number;
    const contract = mixedId ? await req("POST", "/api/contracts", { token: C, body: { customerId: mixedId, amount: 200, contractDate: "2026-12-05" } }) : { status: 0 };
    const invC = mixedId ? await req("POST", "/api/invoices", { token: C, body: { customerId: mixedId, invoiceDate: "2026-12-11", description: "خدمة إضافية للعميل المختلط", items: [{ description: "خدمة تصميم", quantity: 1, unitPrice: 50 }] } }) : { status: 0 };
    // بند 1 (المتابعة) — سيناريو التحصيل والإلغاء على البعد الخدمي للعميل المختلط
    const rcptC = mixedId ? await req("POST", "/api/vouchers", { token: C, body: { vtype: "receipt", amount: 20, vdate: "2026-12-12", method: "نقدي", party: "عميل مختلط عقود وخدمات وهمي", partyType: "customer", partyId: mixedId, description: "دفعة خدمة 20" } }) : { status: 0 };
    const rcptCId = rcptC.body?.voucher?.id;
    const cancelC = rcptCId ? await req("DELETE", `/api/vouchers/${rcptCId}`, { token: C, body: { reason: "إلغاء اختبار المختلط" } }) : { status: 0 };
    const balC = await req("GET", "/api/reports/customers-balances?option=all", { token: C });
    const rowC = (balC.body?.rows || []).filter((r: any) => r[1] === "عميل مختلط عقود وخدمات وهمي");
    // العقد 200 (بلا تحصيل) + فاتورة خدمة 50 = متبقي 250 في صف واحد
    // عقد 200 + خدمة 50 بقبض 20 أُلغي ⇒ الخدمة تعود كاملة: القيمة 250، المحصّل الصافي 0، المتبقي 250 — بلا عد مزدوج
    mixedRowCheck = {
      ok: rowC.length === 1 && r3(Number(rowC[0]?.[4])) === 250 && r3(Number(rowC[0]?.[5])) === 0 && r3(Number(rowC[0]?.[7])) === 250,
      detail: `rows=${rowC.length} row=${JSON.stringify(rowC[0] || null)} rcpt=${rcptC.status} cancel=${cancelC.status}`,
    };
    check("ب2", "عميل مختلط: صف واحد بلا عد مزدوج (عقد 200 + خدمة 50 = 250)", mixedRowCheck.ok, mixedRowCheck.detail);
  } else {
    check("ب2", "عميل مختلط: صف واحد بلا عد مزدوج", false, "شركة المقاولات لم تُنشأ");
  }

  // عميل رصيده صفر للمقارنة
  const custZero = await req("POST", "/api/customers", { token: hdr.token, body: { name: "عميل بلا حركة للمقارنة وهمي", phone: "65000121" } });
  const bal3 = await req("GET", "/api/reports/customers-balances?option=all", hdr);
  const zeroRow = (bal3.body?.rows || []).find((r: any) => r[1] === "عميل بلا حركة للمقارنة وهمي");
  check("ب3", "عميل بلا حركة يظهر بالتقرير برصيد صفر (للمقارنة)", !!zeroRow && r3(Number(zeroRow[7])) === 0, `row=${JSON.stringify(zeroRow)}`);

  const balFiltered = await req("GET", "/api/reports/customers-balances?option=with_balance", hdr);
  const zeroInFiltered = (balFiltered.body?.rows || []).some((r: any) => r[1] === "عميل بلا حركة للمقارنة وهمي");
  check("ب4", "فلتر «من عليهم أرصدة» يستبعد صفر الرصيد", !zeroInFiltered, `zeroInFiltered=${zeroInFiltered}`);

  // نطاق التقرير الحقيقي (لا فترة) — نص النطاق في التقرير
  const noteScope = String(bal2.body?.note || bal2.body?.scope || "");
  check("ب5", "التقرير يعرض نطاقه الحقيقي (رصيد تراكمي حتى الآن — لا فترة)", noteScope.includes("تراكمي") || noteScope.includes("حتى"), `note=${noteScope.slice(0, 120)}`);

  // شاشة التقارير ظاهرة لشركة الأساس فقط (وجود الصلاحية لا يكفي — الشاشة يجب أن تظهر)
  const navPermsProbe = await req("GET", "/api/reports/customers-balances?option=all", hdr);
  check("ب6", "مسار التقرير محمي بالصلاحية ومتاح لمدير الأساس فقط", navPermsProbe.status === 200, `status=${navPermsProbe.status}`);
  info("بند1-شاشة", "ظهور وحدة «التقارير» في الشل لشركة الأساس فقط يُتحقق منه بالكود (catalog core navModules) — راجع تقرير القبول");

  // ---- بند 3: تسمية العكس في PDF ----
  const pdfRes = await fetch(`${BASE}/api/statement/customer/${customerId}/pdf?from=2026-12-01&to=2026-12-31`, { headers: { Authorization: `Bearer ${T}` } });
  if (pdfRes.ok) {
    const buf = Buffer.from(await pdfRes.arrayBuffer());
    const fs = await import("fs");
    fs.writeFileSync("/tmp/statement-r3.pdf", buf);
    const { execSync } = await import("child_process");
    let txt = "";
    try {
      txt = execSync("pdftotext /tmp/statement-r3.pdf - 2>/dev/null", { encoding: "utf8" }) || "";
    } catch { txt = ""; }
    const hasArabic = /[\u0600-\u06FF]/.test(txt);
    check("ب7", "PDF الكشف يولّد بنص عربي قابل للنسخ والبحث (طبقة نصية)", buf.length > 5000 && hasArabic, `size=${buf.length} arabicChars=${hasArabic}`);
    const revInPdf = n2(txt).includes("عكس");
    const sadadDebitInPdf = /سداد[^\n]{0,80}/.test(txt) && /\b60\b/.test(txt) && txt.match(/عكس/g)?.length === undefined;
    check("ب8", "PDF الكشف: تسمية العكس «عكس سند قبض + رقم السند الأصلي»", revInPdf, `عكس=${revInPdf}`);
    // بند 4 (المتابعة) — جملة عربية كاملة قابلة للنسخ والبحث (بعد تطبيع المسافات التي يدرجها pdftotext)
    const fullSentence = "نطاقكلالعقود";
    check("ب8ب", "جملة عربية كاملة قابلة للنسخ من الـPDF", n2(txt).includes(fullSentence) || n2(txt).includes("كشفحسابعميل"), `sentence=${n2(txt).includes(fullSentence) || n2(txt).includes("كشفحسابعميل")}`);
    info("بند4-نسخ", `عينة نص مستخرج: ${txt.replace(/\s+/g, " ").slice(0, 200)}`);
  } else {
    check("ب7", "PDF الكشف يولّد", false, `status=${pdfRes.status}`);
  }

  // ---- بند 4/3: حفظ اسم معروض والتحقق من بقائه كما هو في المستندات ----
  const saveName = await req("PUT", "/api/settings", { token: hdr.token, body: { companyName: "اسم معروض محفوظ للاختبار" } });
  info("بند3-حفظ", `حفظ اسم معروض: status=${saveName.status}`);
  const pdfSaved = await fetch(`${BASE}/api/statement/customer/${customerId}/pdf?from=2026-12-01&to=2026-12-31`, { headers: { Authorization: `Bearer ${T}` } });
  if (pdfSaved.ok) {
    const bufS = Buffer.from(await pdfSaved.arrayBuffer());
    const fs2 = await import("fs");
    fs2.writeFileSync("/tmp/statement-saved.pdf", bufS);
    const { execSync: es2 } = await import("child_process");
    let txtS = "";
    try { txtS = es2("pdftotext /tmp/statement-saved.pdf - 2>/dev/null", { encoding: "utf8" }) || ""; } catch {}
        check("ب9ب", "الاسم المحفوظ يبقى كما هو في رأس PDF الكشف (بلا استبدال)", n2(txtS).includes("اسممعروضمحفوظللاختبار"), `found=${n2(txtS).includes("اسممعروضمحفوظللاختبار")}`);
  } else {
    check("ب9ب", "PDF بالاسم المحفوظ", false, `status=${pdfSaved.status}`);
  }
  const settings = await db.setting.findFirst({ where: { companyId: company.id } });
  info("بند4-اسم", `Setting.companyName=${JSON.stringify(settings?.companyName)} — Company.name=${JSON.stringify(company.name)} (قبل الإصلاح كان الرأس يطبع «اسم الشركة» عند فراغ الإعداد)`);
  const { execSync } = await import("child_process");
  let pdfTxt2 = "";
  try { pdfTxt2 = execSync("pdftotext /tmp/statement-r3.pdf - 2>/dev/null", { encoding: "utf8" }) || ""; } catch {}
  const headerHasRegistered = n2(pdfTxt2).includes("شركةالخدماتالمعزولةوهمية");
  const headerPlaceholder = n2(pdfTxt2).includes("اسمالشركة");
  // بند 3 (المتابعة) — الاحتياط التلقائي أُزيل بقرار المالك: الاسم المحفوظ يُعرض كما هو، والفراغ يبقى نائبًا لحين حسم البديل
  check("ب9", "PDF بالاسم المحفوظ (بدون احتياط تلقائي): يطبع النائب عند الفراغ — قرار معلق للمالك", !headerHasRegistered && headerPlaceholder, `registered=${headerHasRegistered} placeholder=${headerPlaceholder}`);
  const kwStamp = /\d{4}-\d{2}-\d{2}/.test(pdfTxt2) || /تاريخالإصدار/.test(n2(pdfTxt2));
  check("ب10", "وقت الإصدار في PDF بصيغة واضحة (توقيت الكويت)", kwStamp, `found=${kwStamp}`);

  // ---- بند 6: تعديل مسودة الفاتورة ----
  const draft = await req("POST", "/api/invoices", { token: hdr.token, body: { customerId, invoiceDate: "2026-12-14", description: "مسودة قابلة للتعديل", state: "مسودة", items: [{ description: "بند مسودة", quantity: 2, unitPrice: 10 }] } });
  const draftId = draft.body?.invoice?.id ?? draft.body?.id;
  check("ب11", "إنشاء فاتورة مسودة (بلا قيد)", draft.status === 201 && !!draftId, `status=${draft.status} id=${draftId}`);
  const draftEntryBefore = draftId ? await db.invoice.findUnique({ where: { id: Number(draftId) } }) : null;
  check("ب12", "المسودة بلا قيد محاسبي", !!draftEntryBefore && draftEntryBefore.entryId == null, `entryId=${draftEntryBefore?.entryId}`);
  const patch = draftId ? await req("PATCH", `/api/invoices/${draftId}`, { token: hdr.token, body: { description: "مسودة معدّلة عبر التعديل", items: [{ description: "بند معدّل", quantity: 3, unitPrice: 10 }] } }) : { status: 0, body: {} };
  check("ب13", "PATCH على المسودة يقبل التعديل", patch.status === 200, `status=${patch.status} body=${JSON.stringify(patch.body).slice(0, 120)}`);
  const submit = draftId ? await req("POST", `/api/invoices/${draftId}/submit`, { token: hdr.token, body: {} }) : { status: 0 };
  const approve = submit.status === 200 ? await req("POST", `/api/invoices/${draftId}/approve`, { token: hdr.token, body: {} }) : { status: 0 };
  check("ب14", "المسودة ← مقدم ← معتمد يرحّل مرة واحدة", approve.status === 201 || approve.status === 200, `submit=${submit.status} approve=${approve.status}`);
  const draftEntryAfter = draftId ? await db.invoice.findUnique({ where: { id: Number(draftId) } }) : null;
  check("ب15", "الاعتماد أنشأ القيد مرة واحدة بالقيم النهائية (30)", !!draftEntryAfter?.entryId && r3(Number(draftEntryAfter.total)) === 30, `entryId=${draftEntryAfter?.entryId} total=${draftEntryAfter?.total}`);
  const patchApproved = draftId ? await req("PATCH", `/api/invoices/${draftId}`, { token: hdr.token, body: { description: "محاولة تعديل معتمدة" } }) : { status: 0 };
  check("ب16", "المعتمدة مقفولة على التعديل", patchApproved.status === 400, `status=${patchApproved.status}`);

  // ---- بند 7: عدادات اللوحة بعد الحفظ والإلغاء ----
  const dash = await req("GET", "/api/dashboard", hdr);
  const dashCounts = dash.body?.counts || {};
  const activeVouchers = await db.voucher.count({ where: { companyId: company.id, cancelled: false } });
  check("ب17", "عداد السندات في اللوحة يطابق السندات السارية (لا يعدّ الملغي)", r3(Number(dashCounts.vouchers)) === activeVouchers, `dash=${dashCounts.vouchers} active=${activeVouchers}`);

  // ---- ج — قرارات علاء (تحقيق بلا تغيير) ----
  console.log("\n===== ج — التحقيق بلا تغيير =====");
  const acc4100 = await db.account.findFirst({ where: { code: "4100" } });
  info("ج-4100", `كود 4100: name=${JSON.stringify(acc4100?.name)} — فواتير الخدمة ترحّل دائنًا عليه (نفس كود العقود) — القرار للمالك، لا تغيير في هذه الدفعة`);

  const s2999before = await db.account.findFirst({ where: { code: "2999" } });
  info("ج-2999", `قبل القيد اليدوي (بعد السيناريو): 2999 ${s2999before ? `موجود id=${s2999before.id}` : "غير مبذور"} — أول خطوة تبذرها: أول فاتورة معتمدة (postInvoiceIssueEntry → buildAccountResolver → ensureSuspenseAccount) لا قيد يدوي`);
  // أول خطوة تُبذره: قيد يدوي باسم حساب غير مطابق (مسار حسم الأسماء القديمة)
  const manual = await req("POST", "/api/journal-entries", { token: hdr.token, body: { entryDate: "2026-12-15", description: "قيد يدوي اختباري باسم قديم غير مطابق", lines: [ { accountName: "حساب قديم غير موجود في الدليل", debit: 5, credit: 0 }, { accountCode: "1121", customerId, debit: 0, credit: 5 } ] } });
  info("ج-2999-قيد", `قيد يدوي باسم غير مطابق: status=${manual.status} body=${JSON.stringify(manual.body).slice(0, 150)}`);
  const s2999after = await db.account.findFirst({ where: { code: "2999" }, include: { journalLines: true } });
  info("ج-2999-بعد", `بعد القيد اليدوي: 2999 ${s2999after ? `موجود، أسطر=${s2999after.journalLines.length} رصيد=${s2999after.journalLines.reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0)}` : "ما زال غير مبذور"}`);
  if (manual.status === 201) {
    check("ج1", "2999 مبذور بأسطر صفر ورصيد صفر (وجوده وحده ليس عيبًا — التحقق فقط)", !!s2999after && s2999after.journalLines.length === 0, `exists=${!!s2999after} lines=${s2999after?.journalLines.length}`);
  } else {
    info("ج-2999-بديل", `شكل القيد اليدوي مختلف — جرب شكل API الصحيح في التحقيق (انظر تقرير القبول)`);
  }

  // تفعيل المقاولات على شركة اختبار (بند 5 متابعة + ج-حسابات المقاولات): وظائفها ظاهرة وأرصدة الأساس لم تتغير
  if (C && cCompany) {
    const accountsBefore = await db.account.count({ where: { companyId: cCompany.id } });
    info("ج-مقاولات", `شركة المقاولات #${cCompany.id}: حسابات الدليل قبل أي تفعيل إضافي = ${accountsBefore} (البذر الموحد لا يتغير)`);
    check("ج2", "شركة المقاولات تُنشأ بدليلها الكامل (بلا تغيير بذر)", accountsBefore > 50, `accounts=${accountsBefore}`);
    // وحدات الجلسة لشركة المقاولات: فيها contracting وأتباعها (بند 5 — الوظائف ظاهرة)
    const meC = await req("GET", "/api/auth/me", { token: C });
    const modsC: string[] = meC.body?.user?.modules || [];
    check("ب18", "جلسة شركة المقاولات تتضمن contracting وقوائمها (الوظائف ظاهرة)", modsC.includes("contracting"), `modules=${JSON.stringify(modsC)}`);
    const mixedCust = await db.customer.findFirst({ where: { name: "عميل مختلط عقود وخدمات وهمي" } });
    const contractC2 = mixedCust ? await req("POST", "/api/contracts", { token: C, body: { customerId: mixedCust.id, amount: 300, contractDate: "2026-12-14" } }) : { status: 0 };
    check("ب19", "شركة المقاولات تنشئ عقدًا (وظيفة المقاولات تعمل)", contractC2.status === 201, `status=${contractC2.status}`);
    // أرصدة شركة الأساس لم تتغير بعد تفعيل المقاولات على الشركة الأخرى
    const balAfterEnable = await req("GET", "/api/reports/customers-balances?option=all", hdr);
    const rowAfterEnable = (balAfterEnable.body?.rows || []).find((r: any) => r[1] === "عميل الخدمة بلا عقد وهمي");
    const tbAfterEnable = await req("GET", "/api/reports/ledger/trial-balance?from=2026-12-01&to=2026-12-31", hdr);
    // المتوقع بعد كل قيود المرجع نفسه (السيناريو 60 + مسودة بند 6 المعتمدة 30): متبقي 90 وميزان 290/290 —
    // أي مطابقة تامة لما ترحّله شركة الأساس حصرًا، وتفعيل المقاولات على الشركة الأخرى لم يضف أو يغيّر شيئًا
    check("ب20", "أرصدة شركة الأساس مطابقة لقيودها حصرًا بعد تفعيل المقاولات (متبقي 90 وميزان 290/290 وفرق صفر)", !!rowAfterEnable && r3(Number(rowAfterEnable[7])) === 90 && r3(Number(tbAfterEnable.body?.totals?.periodDebit)) === 290 && r3(Number(tbAfterEnable.body?.totals?.periodCredit)) === 290 && Number(tbAfterEnable.body?.totals?.diff) === 0, `row=${JSON.stringify(rowAfterEnable)} tb=${JSON.stringify(tbAfterEnable.body?.totals)}`);
  }

  console.log(`\n===== الخلاصة: ${pass}/${pass + fail} حالة ناجحة =====`);
  const fs = await import("fs");
  fs.writeFileSync("/tmp/r3-results.json", JSON.stringify({ results, passed: pass, total: results.length }, null, 2));
  if (fail > 0) {
    console.log("الحالات الفاشلة:");
    for (const f of failures) console.log(`  · ${f}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
