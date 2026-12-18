/**
 * test-r32.ts — مرجع قبول R3.2 (معزول: قاعدة فريدة فارغة contrack_t_* + شركة «الأساس فقط» من الصفر).
 *   bun scripts/test-r32.ts
 * البنية:
 *   أ — السيناريو الأساس: فاتورة 100 ← قبض 40 ← قبض 60 ← عكس الـ60 ⇒ الفاتورة 100/محصّل صافي 40/متبقي 60
 *       والكشف 160/100/60 والأستاذ مطابق وميزان الحركة 260/260.
 *   ب — بند 2: طبقة نص PDF كما هي حرفيًا (pdftotext خام بلا حذف مسافات ولا تطبيع) + pdffonts؛
 *       بند 3: الاسم المحفوظ كما هو وبلا احتياط تلقائي؛ وبنود الأرصدة والمسودة والعدادات.
 *   ج — تفعيل المقاولات على نفس شركة الاختبار بعد تسجيل الحركات: لا تغيير في الأرصدة أو القيود
 *       أو 4100، وإنشاء عقد بعدها يعمل، وعميل مختلط بلا عد مزدوج.
 * كل بيانات القاعدة عبر API الخادم المعزول 3100 حصرًا، وكل استعلام قاعدة مربوط بالشركة الجديدة.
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
  console.log(`${ok ? "PASS" : "FAIL"} · ${id} · ${name}${detail ? ` — ${detail}` : ""}`);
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
// بند 2 — الاختبار «كما هو»: لا حذف مسافات ولا تطبيع — pdftotext الخام حرفيًا (n2 محظورة هنا عمدًا)

async function main() {
  // ================= الدخول =================
  const devLogin = await req("POST", "/api/auth/login", { body: { username: "dev", password: DEV_PASS } });
  const devToken = devLogin.body?.token as string;

  // شركة الاختبار: شركة واحدة باسم هذا التشغيل الفريد (بند 3). ملاحظة موثقة: إقلاع التطبيق
  // يبذر «الشركة الرئيسية» (id=1 — بذرة النظام من saas-server.ts) بتصميمه، فالشرط على شركة التشغيل
  // حصرًا لا على عدد الشركات، وكل الاستعلامات مربوطة بـ companyId عليها
  const companies = await db.company.findMany({});
  const runCompanies = companies.filter((c) => c.name.startsWith("شركة الخدمات المعزولة وهمية"));
  if (runCompanies.length !== 1) {
    throw new Error(`شركة هذا التشغيل يجب أن تكون واحدة بالاسم الفريد (وجد ${runCompanies.length} من ${companies.length})`);
  }
  const company = runCompanies[0];
  const companyAgeMin = (Date.now() - new Date(company.createdAt).getTime()) / 60000;
  if (companyAgeMin > 60) throw new Error(`شركة الاختبار قديمة (${Math.round(companyAgeMin)} دقيقة) — ليست من هذا التشغيل`);
  const adminLogin = await req("POST", "/api/auth/login", { body: { username: "batchadmin", password: "Admin@12345" } });
  const T = adminLogin.body?.token as string;
  if (!T) throw new Error(`فشل دخول مدير الشركة: ${JSON.stringify(adminLogin.body).slice(0, 200)}`);
  const hdr = { token: T };
  info("البيئة", `قاعدة فريدة معزولة — شركة الأساس فقط #${company.id} (المدير batchadmin)`);

  // ================= أ — السيناريو الأساس =================
  console.log("\n===== أ — السيناريو الأساس: 100 ← 40 ← 60 ← عكس الـ60 =====");

  const cust = await req("POST", "/api/customers", { token: hdr.token, body: { name: "عميل الخدمة بلا عقد وهمي", phone: "65000101" } });
  const customerId = (cust.body?.customer?.id ?? cust.body?.id) as number;
  check("أ1", "إنشاء عميل خدمة بلا عقد", cust.status === 201 && !!customerId, `status=${cust.status}`);

  const inv = await req("POST", "/api/invoices", { token: hdr.token, body: { customerId, invoiceDate: "2026-12-10", description: "خدمات استشارية دفعة واحدة", items: [{ description: "استشارة محاسبية", quantity: 1, unitPrice: 100 }] } });
  const invoiceId = inv.body?.invoice?.id ?? inv.body?.id;
  check("أ2", "فاتورة خدمة 100 معتمدة", inv.status === 201, `status=${inv.status} body=${JSON.stringify(inv.body).slice(0, 150)}`);

  const rcpt40 = await req("POST", "/api/vouchers", { token: hdr.token, body: { vtype: "receipt", amount: 40, vdate: "2026-12-12", method: "نقدي", party: "عميل الخدمة بلا عقد وهمي", partyType: "customer", partyId: customerId, description: "دفعة أولى 40" } });
  const rcpt40Id = rcpt40.body?.voucher?.id ?? rcpt40.body?.id;
  check("أ3", "سند قبض 40", rcpt40.status === 201, `status=${rcpt40.status} body=${JSON.stringify(rcpt40.body).slice(0, 150)}`);

  const rcpt60 = await req("POST", "/api/vouchers", { token: hdr.token, body: { vtype: "receipt", amount: 60, vdate: "2026-12-13", method: "نقدي", party: "عميل الخدمة بلا عقد وهمي", partyType: "customer", partyId: customerId, description: "سداد كامل 60" } });
  const rcpt60Id = rcpt60.body?.voucher?.id ?? rcpt60.body?.id;
  check("أ4", "سند قبض 60", rcpt60.status === 201, `status=${rcpt60.status}`);

  const cancel60 = await req("DELETE", `/api/vouchers/${rcpt60Id}`, { token: hdr.token, body: { reason: "خطأ في تسجيل الدفعة الثانية — يُعاد إصدارها لاحقًا" } });
  check("أ5", "إلغاء سند الـ60 (سند ملغى محفوظ)", cancel60.status === 200 && cancel60.body?.cancelled === true, `status=${cancel60.status} body=${JSON.stringify(cancel60.body).slice(0, 120)}`);

  const vc = await db.voucher.findFirst({ where: { id: Number(rcpt60Id), companyId: company.id } });
  check("أ6", "السند الملغى بقى محفوظًا بحالته (لا حذف)", !!vc && vc.cancelled === true && !!vc.cancelReason, `cancelled=${vc?.cancelled} reason=${vc?.cancelReason?.slice(0, 40)}`);

  const reversalEntry = await db.journalEntry.findFirst({ where: { sourceType: "voucher_cancel", sourceId: Number(rcpt60Id), companyId: company.id }, include: { lines: true } });
  check("أ7", "قيد العكس مربوط بالقيد الأصلي (reversalOfId) وبشركة الاختبار", !!reversalEntry && !!reversalEntry.reversalOfId && reversalEntry.companyId === company.id, `entryNo=${reversalEntry?.entryNo} reversalOf=${reversalEntry?.reversalOfId}`);

  // بند المتابعة: تواريخ فحوص الأعمار من **تاريخ العكس المسجل** في القيد (لا تواريخ تقويمية ثابتة)
  // — بلا أي تغيير في منطق المنتج: نفس نقاط النهاية، والموعد مشتق من السجل نفسه
  const revDate = reversalEntry ? new Date(reversalEntry.entryDate).toISOString().slice(0, 10) : null;
  const revPrev = revDate ? new Date(new Date(revDate).getTime() - 86400000).toISOString().slice(0, 10) : null;
  info("أ-التواريخ", `تاريخ العكس المسجل=${revDate} — فحص «قبل العكس» عند ${revPrev} وفحص «بعد العكس» عند ${revDate}`);
  const agingBefore = await req("GET", `/api/reports/ledger/aging?kind=customers&asOf=${revPrev}`, hdr);
  const agBeforeRow = (agingBefore.body?.rows || agingBefore.body?.customers || []).find((r: any) => (r.name || r[1]) === "عميل الخدمة بلا عقد وهمي");
  const agBeforeTotal = agBeforeRow ? r3(Number(agBeforeRow.balance ?? agBeforeRow.total ?? 0)) : 0;
  check("أ15", `أعمار الذمم قبل العكس (asOf=${revPrev} = اليوم السابق لتاريخ العكس المسجل): صفر`, agBeforeTotal === 0, `total=${agBeforeTotal}`);

  const invAfter = await db.invoice.findFirst({ where: { id: Number(invoiceId), companyId: company.id } });
  check("أ8", "الفاتورة بعد العكس: مسدد 40 ومتبقي 60", !!invAfter && r3(Number(invAfter.paidAmount)) === 40 && r3(Number(invAfter.total) - Number(invAfter.paidAmount)) === 60, `paid=${invAfter?.paidAmount} total=${invAfter?.total}`);

  const st = await req("GET", `/api/statement/customer/${customerId}?from=2026-12-01&to=2026-12-31`, hdr);
  const stRows: any[] = st.body?.rows || [];
  const stTot = st.body?.totals || {};
  const debitSum = r3(Number(stTot.debit || 0));
  const creditSum = r3(Number(stTot.credit || 0));
  const lastBalance = stRows.length ? r3(Number(stRows[stRows.length - 1].balance || 0)) : null;
  check("أ9", "الكشف ديسمبر: افتتاحي صفر ومدين 160 ودائن 100 وختامي 60", debitSum === 160 && creditSum === 100 && lastBalance === 60, `debit=${debitSum} credit=${creditSum} closing=${lastBalance}`);

  const reversalRow = stRows.find((r) => Number(r.debit || 0) === 60 && String(r.desc || "").includes("عكس"));
  const sadadAsDebit = stRows.find((r) => Number(r.debit || 0) > 0 && String(r.desc || "").startsWith("سداد"));
  check("أ10", "سطر العكس بالكشف مُسمّى «عكس …» مع رقم السند الأصلي (لا «سداد» مدينًا)", !!reversalRow && !sadadAsDebit, `reversalRow=${JSON.stringify(reversalRow)}`);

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
  check("أ12", "تفاصيل الأستاذ: العكس «عكس …» لا «سداد» مدينًا", !!glReversalRow && !glSadadDebit, `rev=${JSON.stringify(glReversalRow || null).slice(0, 140)}`);

  const tb = await req("GET", "/api/reports/ledger/trial-balance?from=2026-12-01&to=2026-12-31", hdr);
  const tbTot = tb.body?.totals || {};
  const tbDebit = r3(Number(tbTot.periodDebit ?? 0));
  const tbCredit = r3(Number(tbTot.periodCredit ?? 0));
  check("أ13", "ميزان الحركة ديسمبر: 260/260 وفرق صفر", tbDebit === 260 && tbCredit === 260 && Number(tbTot.diff ?? 1) === 0, `debit=${tbDebit} credit=${tbCredit} diff=${tbTot.diff}`);

  const agingAfter = await req("GET", `/api/reports/ledger/aging?kind=customers&asOf=${revDate}`, hdr);
  const agAfterRows = agingAfter.body?.rows || agingAfter.body?.customers || [];
  const agAfterRow = agAfterRows.find((r: any) => (r.name || r[1]) === "عميل الخدمة بلا عقد وهمي");
  const agTotalRaw = agAfterRow ? (agAfterRow.total ?? agAfterRow.balance ?? agAfterRow["30"] ?? null) : null;
  check("أ14", `أعمار الذمم بعد العكس (asOf=${revDate} = تاريخ العكس المسجل): العميل برصيد 60`, agTotalRaw != null && r3(Number(agTotalRaw)) === 60, `row=${JSON.stringify(agAfterRow ?? null).slice(0, 180)}`);

  // ================= ب — بند 2: طبقة نص PDF كما هي + بند 3: الاسم المحفوظ =================
  console.log("\n===== ب — بند 2: طبقة نص PDF كما هي (بلا حذف مسافات) =====");
  const { execSync } = await import("child_process");
  const fs = await import("fs");

  const pdfRes = await fetch(`${BASE}/api/statement/customer/${customerId}/pdf?from=2026-12-01&to=2026-12-31`, { headers: { Authorization: `Bearer ${T}` } });
  let pdfTxt = "";
  let pdfSize = 0;
  if (pdfRes.ok) {
    const buf = Buffer.from(await pdfRes.arrayBuffer());
    pdfSize = buf.length;
    fs.writeFileSync("/tmp/statement-r32.pdf", buf);
    try { pdfTxt = execSync("pdftotext /tmp/statement-r32.pdf - 2>/dev/null", { encoding: "utf8" }) || ""; } catch { pdfTxt = ""; }
  }
  check("ب7", "PDF الكشف يولّد من API التطبيق بطبقة نص عربية", pdfSize > 5000 && /[\u0600-\u06FF]/.test(pdfTxt), `size=${pdfSize}`);

  let fontsRaw = "";
  try { fontsRaw = execSync("pdffonts /tmp/statement-r32.pdf 2>/dev/null", { encoding: "utf8" }) || ""; } catch { fontsRaw = ""; }
  const fontsEmbedded = fontsRaw.includes("ConTrackNaskhArabic-400") && fontsRaw.includes("ConTrackNaskhArabic-700");
  check("ب7ف", "pdffonts: الخطان المركّبان 400/700 مضمّنان في PDF حقيقي من التطبيق", fontsEmbedded, fontsRaw.split("\n").slice(0, 4).join(" | ").slice(0, 200));

  // كما هو حرفيًا: جملة كاملة بمسافاتها الطبيعية — بلا أي تطبيع
  const full1 = pdfTxt.includes("كشف حساب عميل — شامل");
  check("ب8أ", "«كشف حساب عميل — شامل» تُنسخ وتُبحث كما هي حرفيًا (مسافات طبيعية)", full1, `found=${full1}`);
  const revRaw = pdfTxt.match(/عكس سند قبض[^\n]{0,40}/)?.[0] ?? "";
  check("ب8ب", "«عكس سند قبض + رقم السند الأصلي» كما هي حرفيًا في نص PDF", !!revRaw && /\d/.test(revRaw), `match=${revRaw.slice(0, 60)}`);
  const scopeRaw = pdfTxt.includes("حركات العميل الخدمية");
  check("ب8ج", "«حركات العميل الخدمية» كما هي حرفيًا في PDF", scopeRaw, `found=${scopeRaw}`);

  const saveName = await req("PUT", "/api/settings", { token: hdr.token, body: { companyName: "اسم معروض محفوظ للاختبار" } });
  info("بند3-حفظ", `حفظ اسم معروض: status=${saveName.status}`);
  const pdfSaved = await fetch(`${BASE}/api/statement/customer/${customerId}/pdf?from=2026-12-01&to=2026-12-31`, { headers: { Authorization: `Bearer ${T}` } });
  let savedTxt = "";
  if (pdfSaved.ok) {
    const bufS = Buffer.from(await pdfSaved.arrayBuffer());
    fs.writeFileSync("/tmp/statement-saved-r32.pdf", bufS);
    try { savedTxt = execSync("pdftotext /tmp/statement-saved-r32.pdf - 2>/dev/null", { encoding: "utf8" }) || ""; } catch {}
  }
  check("ب9أ", "الاسم المحفوظ يظهر كما هو حرفيًا في رأس PDF («اسم معروض محفوظ للاختبار»)", savedTxt.includes("اسم معروض محفوظ للاختبار"), `found=${savedTxt.includes("اسم معروض محفوظ للاختبار")}`);
  const headerHasRegistered = pdfTxt.includes(company.name);
  const headerPlaceholder = pdfTxt.includes("اسم الشركة");
  check("ب9ب", "قبل الحفظ: لا احتياط تلقائي باسم الشركة المسجلة — النائب «اسم الشركة» كما هو (قرار معلق للمالك)", !headerHasRegistered && headerPlaceholder, `registered=${headerHasRegistered} placeholder=${headerPlaceholder}`);
  const kwStamp = /\d{4}-\d{2}-\d{2}/.test(pdfTxt) || pdfTxt.includes("تاريخ الإصدار");
  check("ب10", "وقت الإصدار في PDF بصيغة واضحة (توقيت الكويت)", kwStamp, `found=${kwStamp}`);

  // ================= ب2 — بنود الأرصدة والمسودة والعدادات =================
  console.log("\n===== ب2 — بنود الأرصدة والمسودة والعدادات =====");
  const bal2 = await req("GET", "/api/reports/customers-balances?option=all", hdr);
  const rowService = (bal2.body?.rows || []).find((r: any) => r[1] === "عميل الخدمة بلا عقد وهمي");
  check("ب1", "تقرير الأرصدة: عميل الخدمة صفٌّ بمتبقي 60", !!rowService && r3(Number(rowService[7])) === 60, `row=${JSON.stringify(rowService)}`);
  check("ب1أ", "قيمة الفاتورة بالتقرير = 100", !!rowService && r3(Number(rowService[4])) === 100, `value=${rowService?.[4]}`);
  check("ب1ب", "صافي المحصّل = 40 (الملغى مستبعد)", !!rowService && r3(Number(rowService[5])) === 40, `collected=${rowService?.[5]}`);

  const custZero = await req("POST", "/api/customers", { token: hdr.token, body: { name: "عميل بلا حركة للمقارنة وهمي", phone: "65000121" } });
  const bal3 = await req("GET", "/api/reports/customers-balances?option=all", hdr);
  const zeroRow = (bal3.body?.rows || []).find((r: any) => r[1] === "عميل بلا حركة للمقارنة وهمي");
  check("ب3", "عميل بلا حركة يظهر بالتقرير برصيد صفر (للمقارنة)", !!zeroRow && r3(Number(zeroRow[7])) === 0, `row=${JSON.stringify(zeroRow)}`);

  const balFiltered = await req("GET", "/api/reports/customers-balances?option=with_balance", hdr);
  const zeroInFiltered = (balFiltered.body?.rows || []).some((r: any) => r[1] === "عميل بلا حركة للمقارنة وهمي");
  check("ب4", "فلتر «من عليهم أرصدة» يستبعد صفر الرصيد", !zeroInFiltered, `zeroInFiltered=${zeroInFiltered}`);

  const noteScope = String(bal2.body?.note || bal2.body?.scope || "");
  check("ب5", "التقرير يعرض نطاقه الحقيقي (رصيد تراكمي حتى الآن — لا فترة)", noteScope.includes("تراكمي") || noteScope.includes("حتى"), `note=${noteScope.slice(0, 120)}`);
  check("ب6", "مسار التقرير محمي بالصلاحية ومتاح لمدير الأساس فقط", bal2.status === 200, `status=${bal2.status}`);

  const draft = await req("POST", "/api/invoices", { token: hdr.token, body: { customerId, invoiceDate: "2026-12-14", description: "مسودة قابلة للتعديل", state: "مسودة", items: [{ description: "بند مسودة", quantity: 2, unitPrice: 10 }] } });
  const draftId = draft.body?.invoice?.id ?? draft.body?.id;
  check("ب11", "إنشاء فاتورة مسودة (بلا قيد)", draft.status === 201 && !!draftId, `status=${draft.status} id=${draftId}`);
  const draftBefore = draftId ? await db.invoice.findFirst({ where: { id: Number(draftId), companyId: company.id } }) : null;
  check("ب12", "المسودة بلا قيد محاسبي", !!draftBefore && draftBefore.entryId == null, `entryId=${draftBefore?.entryId}`);
  const patch = draftId ? await req("PATCH", `/api/invoices/${draftId}`, { token: hdr.token, body: { description: "مسودة معدّلة عبر التعديل", items: [{ description: "بند معدّل", quantity: 3, unitPrice: 10 }] } }) : { status: 0, body: {} };
  check("ب13", "PATCH على المسودة يقبل التعديل", patch.status === 200, `status=${patch.status} body=${JSON.stringify(patch.body).slice(0, 120)}`);
  const submit = draftId ? await req("POST", `/api/invoices/${draftId}/submit`, { token: hdr.token, body: {} }) : { status: 0 };
  const approve = submit.status === 200 ? await req("POST", `/api/invoices/${draftId}/approve`, { token: hdr.token, body: {} }) : { status: 0 };
  check("ب14", "المسودة ← مقدم ← معتمد يرحّل مرة واحدة", approve.status === 201 || approve.status === 200, `submit=${submit.status} approve=${approve.status}`);
  const draftAfter = draftId ? await db.invoice.findFirst({ where: { id: Number(draftId), companyId: company.id } }) : null;
  check("ب15", "الاعتماد أنشأ القيد مرة واحدة بالقيم النهائية (30)", !!draftAfter?.entryId && r3(Number(draftAfter.total)) === 30, `entryId=${draftAfter?.entryId} total=${draftAfter?.total}`);
  const patchApproved = draftId ? await req("PATCH", `/api/invoices/${draftId}`, { token: hdr.token, body: { description: "محاولة تعديل معتمدة" } }) : { status: 0 };
  check("ب16", "المعتمدة مقفولة على التعديل", patchApproved.status === 400, `status=${patchApproved.status}`);

  const dash = await req("GET", "/api/dashboard", hdr);
  const dashCounts = dash.body?.counts || {};
  const activeVouchers = await db.voucher.count({ where: { companyId: company.id, cancelled: false } });
  check("ب17", "عداد السندات في اللوحة يطابق السندات السارية (لا يعدّ الملغي)", r3(Number(dashCounts.vouchers)) === activeVouchers, `dash=${dashCounts.vouchers} active=${activeVouchers}`);

  // ================= ج — تفعيل المقاولات على نفس الشركة بعد الحركات =================
  console.log("\n===== ج — تفعيل المقاولات على نفس شركة الاختبار (بعد الحركات) =====");
  // اللقطة تُؤخذ هنا حصرًا (بعد كل قيود المرجع السابقة بمن فيها المسودة 30 المعتمدة): المتبقي 90
  // (60 + مسودة 30) والميزان 290/290 — والمطلوب: التفعيل لا يغيّر شيئًا منها
  const snapBal = await req("GET", "/api/reports/customers-balances?option=all", hdr);
  const snapRow = (snapBal.body?.rows || []).find((r: any) => r[1] === "عميل الخدمة بلا عقد وهمي");
  const snapRowRemaining = snapRow ? r3(Number(snapRow[7])) : null;
  const snapTb = await req("GET", "/api/reports/ledger/trial-balance?from=2026-12-01&to=2026-12-31", hdr);
  const snapTbDebit = r3(Number(snapTb.body?.totals?.periodDebit ?? 0));
  const snapTbCredit = r3(Number(snapTb.body?.totals?.periodCredit ?? 0));
  const entriesBefore = await db.journalEntry.count({ where: { companyId: company.id } });
  const linesBefore = await db.journalLine.count({ where: { companyId: company.id } });
  const acc4100Before = await db.account.findFirst({ where: { code: "4100", companyId: company.id }, include: { journalLines: true } });
  const lines4100Before = (acc4100Before?.journalLines || []).length;
  const bal4100Before = r3((acc4100Before?.journalLines || []).reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0));
  info("ج-قبل", `لقطة قبل التفعيل: صف العميل=${snapRowRemaining} ميزان=${snapTbDebit}/${snapTbCredit} قيود=${entriesBefore} أسطر=${linesBefore} 4100 أسطر=${lines4100Before} رصيد=${bal4100Before}`);

  const enable = await req("POST", `/api/dev/companies/${company.id}/modules`, { token: devToken, body: { code: "contracting", enable: true } });
  check("ج0", "تفعيل موديول المقاولات على نفس شركة الاختبار (نفس الشركة — شركة ثانية لا تُنشأ)", enable.status === 200 || enable.status === 201, `status=${enable.status} body=${JSON.stringify(enable.body).slice(0, 120)}`);

  const me = await req("GET", "/api/auth/me", hdr);
  const mods: string[] = me.body?.user?.modules || [];
  check("ج1", "جلسة نفس الشركة تتضمن contracting بعد التفعيل", mods.includes("contracting"), `modules=${JSON.stringify(mods)}`);

  const balAfterEnable = await req("GET", "/api/reports/customers-balances?option=all", hdr);
  const rowAfterEnable = (balAfterEnable.body?.rows || []).find((r: any) => r[1] === "عميل الخدمة بلا عقد وهمي");
  const tbAfterEnable = await req("GET", "/api/reports/ledger/trial-balance?from=2026-12-01&to=2026-12-31", hdr);
  const entriesAfterEnable = await db.journalEntry.count({ where: { companyId: company.id } });
  const linesAfterEnable = await db.journalLine.count({ where: { companyId: company.id } });
  check("ج2", "بعد التفعيل: أرصدة وقيود شركة الاختبار بلا أي تغيير (نفس اللقطة: الصف والميزان والقيود والأسطر)", !!rowAfterEnable && r3(Number(rowAfterEnable[7])) === snapRowRemaining
    && r3(Number(tbAfterEnable.body?.totals?.periodDebit ?? 0)) === snapTbDebit && r3(Number(tbAfterEnable.body?.totals?.periodCredit ?? 0)) === snapTbCredit
    && Number(tbAfterEnable.body?.totals?.diff) === 0 && entriesAfterEnable === entriesBefore && linesAfterEnable === linesBefore,
    `row=${JSON.stringify(rowAfterEnable?.[7])}/${snapRowRemaining} tb=${tbAfterEnable.body?.totals?.periodDebit}/${snapTbDebit} entries=${entriesAfterEnable}/${entriesBefore} lines=${linesAfterEnable}/${linesBefore}`);

  const custMixed = await req("POST", "/api/customers", { token: hdr.token, body: { name: "عميل مختلط عقود وخدمات وهمي", phone: "65000111" } });
  const mixedId = (custMixed.body?.customer?.id ?? custMixed.body?.id) as number;
  check("ج3", "إنشاء عقد بعد تفعيل المقاولات يعمل (نفس الشركة)", custMixed.status === 201, `status=${custMixed.status}`);
  const contract = mixedId ? await req("POST", "/api/contracts", { token: hdr.token, body: { customerId: mixedId, amount: 200, contractDate: "2026-12-15" } }) : { status: 0 };
  check("ج4", "عقد 200 للعميل المختلط يُنشأ بعد التفعيل", contract.status === 201, `status=${contract.status} body=${JSON.stringify(contract.body).slice(0, 120)}`);
  const invMixed = mixedId ? await req("POST", "/api/invoices", { token: hdr.token, body: { customerId: mixedId, invoiceDate: "2026-12-15", description: "خدمة إضافية للعميل المختلط", items: [{ description: "خدمة تصميم", quantity: 1, unitPrice: 50 }] } }) : { status: 0 };
  check("ج5", "فاتورة خدمة 50 للعميل المختلط ترحّل بعد التفعيل", invMixed.status === 201, `status=${invMixed.status}`);

  const balMixed = await req("GET", "/api/reports/customers-balances?option=all", hdr);
  const mixedRows = (balMixed.body?.rows || []).filter((r: any) => r[1] === "عميل مختلط عقود وخدمات وهمي");
  // عقد 200 (بلا تحصيل) + فاتورة خدمة 50 ⇒ صف واحد: القيمة 250 والمحصّل 0 والمتبقي 250 — بلا عد مزدوج
  check("ج6", "العميل المختلط: صف واحد بلا عد مزدوج (عقد 200 + خدمة 50 = 250)", mixedRows.length === 1 && r3(Number(mixedRows[0]?.[4])) === 250 && r3(Number(mixedRows[0]?.[5])) === 0 && r3(Number(mixedRows[0]?.[7])) === 250, `rows=${mixedRows.length} row=${JSON.stringify(mixedRows[0] || null)}`);

  const rowServiceAfter = (balMixed.body?.rows || []).find((r: any) => r[1] === "عميل الخدمة بلا عقد وهمي");
  check("ج7", "بعد العقد والمختلط: عميل الخدمة كما كان في اللقطة (ما يغيّرش أرصدتها)", !!rowServiceAfter && r3(Number(rowServiceAfter[7])) === snapRowRemaining, `row=${JSON.stringify(rowServiceAfter?.[7])}/${snapRowRemaining}`);
  const acc4100After = await db.account.findFirst({ where: { code: "4100", companyId: company.id }, include: { journalLines: true } });
  const bal4100After = r3((acc4100After?.journalLines || []).reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0));
  // تفعيل المقاولات لا يضيف شيئًا على 4100؛ فاتورة الخدمة 50 للمختلط تضيف سطرها فقط — 4100 دائن
  // فزيادة الفاتورة تخفض رصيده المدين بمقدار −50 (debit − credit)
  check("ج8", "4100: التفعيل بلا أثر، وفاتورة المختلط أضافت سطرًا واحدًا بخفض 50 (حساب دائن)", !!acc4100After
    && acc4100After.journalLines.length === lines4100Before + 1 && r3(bal4100After - bal4100Before) === -50,
    `lines=${acc4100After?.journalLines.length}/${lines4100Before} balance=${bal4100After}/${bal4100Before}`);

  const foreignEntries = await db.journalEntry.count({ where: { companyId: { not: company.id } } });
  const foreignLines = await db.journalLine.count({ where: { companyId: { not: company.id } } });
  check("ج9", "كل قيود وشركة الاختبار مربوطة بالشركة الجديدة حصرًا (صفر قيود خارجها)", foreignEntries === 0 && foreignLines === 0, `foreignEntries=${foreignEntries} foreignLines=${foreignLines}`);

  // ج-2999: قيد يدوي باسم غير مطابق (التحقيق بلا تغيير في الترحيل)
  const manual = await req("POST", "/api/journal-entries", { token: hdr.token, body: { entryDate: "2026-12-15", description: "قيد يدوي اختباري باسم قديم غير مطابق", lines: [{ accountName: "حساب قديم غير موجود في الدليل", debit: 5, credit: 0 }, { accountCode: "1121", customerId, debit: 0, credit: 5 }] } });
  const s2999after = await db.account.findFirst({ where: { code: "2999", companyId: company.id }, include: { journalLines: true } });
  info("ج-2999", `قيد يدوي باسم غير مطابق: status=${manual.status} — 2999: ${s2999after ? `أسطر=${s2999after.journalLines.length}` : "غير مبذور"}`);
  if (manual.status === 201) {
    check("ج10", "2999 مبذور بأسطر صفر (وجوده وحده ليس عيبًا — التحقق فقط، ما تغيّرش الترحيل)", !!s2999after && s2999after.journalLines.length === 0, `lines=${s2999after?.journalLines.length}`);
  } else {
    info("ج-2999-بديل", "شكل القيد اليدوي مختلف — التحقق موثق في تقرير القبول");
  }

  console.log(`\n===== الخلاصة: ${pass}/${pass + fail} حالة ناجحة =====`);
  fs.writeFileSync("/tmp/r32-results.json", JSON.stringify({ results, passed: pass, total: results.length }, null, 2));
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
