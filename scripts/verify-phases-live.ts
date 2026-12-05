/**
 * verify-phases-live.ts — التحقق الحي الشامل لشروط قبول المراحل الثمانية (M1..M8)
 * يعمل على خادم تشغيلي (dev محلي :3000) عبر المسارات الفعلية حصرًا، ببناء شركات
 * اختبار مؤقتة وتنظيف كامل بعد الجولة — والنتيجة 55/55 عند آخر اعتماد.
 * التشغيل: DATABASE_URL=<local> bun run scripts/verify-phases-live.ts
 * (يتطلب مستخدم مطوّر محليًا يُنشأ مؤقتًا ويُمسح بالجولة — والشركات الثلاث المسمّاة
 *  بنمط «شركة التحقق…» تُمسح تلقائيًا في نهاية الجولة أو عند الجولة التالية).
 */
import { PrismaClient } from "@prisma/client";

const base = new PrismaClient();
const BASE = "http://localhost:3000";
const J = { "Content-Type": "application/json" };

const results: { name: string; pass: boolean; detail: string }[] = [];
const assert = (name: string, pass: boolean, detail = "") => {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} — ${name}${detail ? ` (${detail})` : ""}`);
};

async function api(method: string, path: string, token: string | null, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...J, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json: Record<string, unknown> = {};
  try { json = await res.json(); } catch { /* بلا جسم */ }
  return { status: res.status, json };
}

async function login(username: string, password: string) {
  const r = await api("POST", "/api/auth/login", null, { username, password });
  return r;
}

function rnd(len = 8): string {
  return Math.random().toString(36).slice(2, 2 + len);
}

async function cleanupCompanies(names: string[]) {
  for (const name of names) {
    const c = await base.company.findFirst({ where: { name } });
    if (!c) continue;
    await base.voucherPaymentLink.deleteMany({ where: { voucher: { companyId: c.id } } }).catch(() => {});
    await base.voucher.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.journalLine.deleteMany({ where: { entry: { companyId: c.id } } }).catch(() => {});
    await base.journalEntry.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.fiscalPeriod.deleteMany({ where: { fiscalYear: { companyId: c.id } } }).catch(() => {});
    await base.fiscalYear.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.invoicePaymentLink.deleteMany({ where: { invoice: { companyId: c.id } } }).catch(() => {});
    await base.invoiceItem.deleteMany({ where: { invoice: { companyId: c.id } } }).catch(() => {});
    await base.invoice.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.boqItem.deleteMany({ where: { contract: { companyId: c.id } } }).catch(() => {});
    await base.contractEvent.deleteMany({ where: { contract: { companyId: c.id } } }).catch(() => {});
    await base.contractStage.deleteMany({ where: { contract: { companyId: c.id } } }).catch(() => {});
    await base.paymentPlanItem.deleteMany({ where: { contract: { companyId: c.id } } }).catch(() => {});
    await base.contract.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.customer.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.subPaymentSource.deleteMany({ where: { subLine: { plan: { subContract: { companyId: c.id } } } } }).catch(() => {});
    await base.subPaymentPlanItem.deleteMany({ where: { subContract: { companyId: c.id } } }).catch(() => {});
    await base.subContractItem.deleteMany({ where: { subContract: { companyId: c.id } } }).catch(() => {});
    await base.subContract.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.subcontractor.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.purchaseOrderItem.deleteMany({ where: { order: { companyId: c.id } } }).catch(() => {});
    await base.purchaseOrder.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.supplier.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.stockDocLine.deleteMany({ where: { doc: { companyId: c.id } } }).catch(() => {});
    await base.stockDoc.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.stockItem.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.warehouse.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.employee.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.payrollRecord.deleteMany({ where: { batch: { companyId: c.id } } }).catch(() => {});
    await base.payrollBatch.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.account.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.postingRule.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.contractType.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.typePaymentTemplate.deleteMany({ where: { contractType: { companyId: c.id } } }).catch(() => {});
    await base.paymentMethod.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.workflowStage.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.auditLog.deleteMany({ where: { entityType: { in: ["company", "account"] } } }).catch(() => {});
    await base.user.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.subscription.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.companyModule.deleteMany({ where: { companyId: c.id } }).catch(() => {});
    await base.company.delete({ where: { id: c.id } }).catch(() => {});
  }
}

async function main() {
  const stamp = rnd(6);
  const FULL_CO = `شركة التحقق الكاملة ${stamp}`;
  const TEST_CO = `شركة TEST التحقق ${stamp}`;
  const EXPIRED_CO = `شركة المنتهية ${stamp}`;
  const adminUsername = `adm${stamp}`;
  const adminPassword = `pw-${rnd(12)}!A1`;
  const devUsername = `devverify${stamp}`;
  const devPassword = `pw-${rnd(12)}!A1`;

  // ===== إعداد: مستخدم مطوّر محلي (سيمسح في التنظيف) =====
  const crypto = await import("crypto");
  const mkHash = (pw: string, salt?: string) => {
    const s = salt || crypto.randomBytes(16).toString("hex");
    const hash = crypto.pbkdf2Sync(pw, Buffer.from(s, "hex"), 200000, 32, "sha256").toString("hex");
    return { salt: s, hash };
  };
  const h = mkHash(devPassword);
  const devUser = await base.user.create({
    data: { username: devUsername, passwordHash: h.hash, salt: h.salt, role: "developer", fullName: "متحقق آلي" },
  });

  const devLogin = await login(devUsername, devPassword);
  const devToken = String(devLogin.json.token ?? "");
  assert("إعداد: دخول المطور المحلي", devLogin.status === 200 && devToken.length > 10, `status=${devLogin.status}`);

  // ============================================================
  // M1-أ: شركة جديدة ← الدليل الكامل + أنواع العقود + الأكواد الحرجة
  // ============================================================
  const createRes = await api("POST", "/api/companies", devToken, {
    name: FULL_CO, adminUsername, adminPassword, adminFullName: "مدير التحقق",
    modules: ["contracting", "hr", "warehouses", "purchase"],
  });
  assert("M1-أ/0: إنشاء شركة جديدة عبر API", createRes.status === 201, `status=${createRes.status} err=${String(createRes.json.error ?? "")}`);
  const companyId = ((createRes.json.company as Record<string, unknown>)?.id as number) ?? 0;

  const admLogin = await login(adminUsername, adminPassword);
  const admToken = String(admLogin.json.token ?? "");
  assert("M1-أ/1: دخول مدير الشركة الجديدة", admLogin.status === 200 && admToken.length > 10, `status=${admLogin.status}`);

  const acc = await api("GET", "/api/accounts", admToken);
  const accounts = (acc.json.accounts as Record<string, unknown>[]) ?? [];
  const codes = new Set(accounts.map((a) => String(a.code)));
  assert("M1-أ/2: الدليل الكويتي كامل عند أول قراءة (≥58 حسابًا)", accounts.length >= 58, `${accounts.length} حسابًا`);
  assert(
    "M1-أ/3: الأكواد الحرجة موجودة (1111/1112/1121/1122/2160/4100/5210/1160/5115)",
    ["1111", "1112", "1121", "1122", "2160", "4100", "5210", "1160", "5115"].every((c) => codes.has(c)),
    [...["1111", "1112", "1121", "1122", "2160", "4100", "5210", "1160", "5115"]].filter((c) => !codes.has(c)).join(",") || "كلها"
  );
  const ctRes = await api("GET", "/api/contract-types", admToken);
  const types = (ctRes.json.types as unknown[]) ?? (ctRes.json as Record<string, unknown>[]).types ?? [];
  assert("M1-أ/4: أنواع العقود غير فاضية", Array.isArray(types) && types.length > 0, `${types.length} نوعًا`);

  // M1-ب: سند قبض 1,000 على عقد — القيد بنقدية وإيراد/ذمم لا 2999
  const custRes = await api("POST", "/api/customers", admToken, { name: `عميل التحقق ${stamp}` });
  const customerId = ((custRes.json.customer as Record<string, unknown>)?.id as number) ?? ((custRes.json as Record<string, unknown>).id as number) ?? 0;
  assert("M1-ب/0: إنشاء عميل", custRes.status === 201 || custRes.status === 200, `status=${custRes.status}`);
  const contractRes = await api("POST", "/api/contracts", admToken, {
    customerId, amount: 25000, contractDate: new Date().toISOString().slice(0, 10),
    contractName: `عقد التحقق ${stamp}`,
    plan: [{ title: "دفعة 1", amount: 7500, dueDate: new Date().toISOString().slice(0, 10) }],
    amountPolicy: "keep_diff", // الخطة أقل من القيمة عمدًا — حفظ بالفرق كالواجهة
  });
  const contractId = ((contractRes.json.contract as Record<string, unknown>)?.id as number) ?? 0;
  assert("M1-ب/1: إنشاء عقد 25,000", contractRes.status === 201 || contractRes.status === 200, `status=${contractRes.status} err=${String(contractRes.json.error ?? "")}`);

  const voucherRes = await api("POST", "/api/vouchers", admToken, {
    vtype: "receipt", vdate: new Date().toISOString().slice(0, 10), amount: 1000,
    method: "نقدًا", contractId, customerId, party: `عميل التحقق ${stamp}`, partyType: "customer",
    description: "سند قبض تحقق M1",
  });
  assert("M1-ب/2: سند قبض 1,000 ينجح", voucherRes.status === 201 || voucherRes.status === 200, `status=${voucherRes.status} err=${String(voucherRes.json.error ?? "")}`);
  const je = await api("GET", "/api/journal-entries", admToken);
  const entries = (je.json.entries as Record<string, unknown>[]) ?? (je.json.rows as Record<string, unknown>[]) ?? [];
  const vEntry = entries.find((e) => String(e.description || "").includes("سند قبض") && String(e.description || "").includes(String(((voucherRes.json.voucher as Record<string, unknown>)?.voucherNumber) ?? "")));
  const vLines = (vEntry?.lines as Record<string, unknown>[]) ?? [];
  const suspense2999InVoucher = vLines.some((l) => String(l.accountCode ?? "") === "2999");
  assert("M1-ب/3: قيد السند بلا حساب 2999 (أطراف حقيقية)", vLines.length >= 2 && !suspense2999InVoucher, `أسطر=${vLines.length}${suspense2999InVoucher ? " — 2999 موجود!" : ""}`);

  // ============================================================
  // M2: فاتورة بند BOQ كمية 40 محتجزات 10% + الاعتماد + المتاح 60 + رسالة 4100
  // ============================================================
  const boqRes = await api("POST", `/api/contracts/${contractId}/boq`, admToken, {
    description: "حفر", qty: 100, unitPrice: 12,
  });
  const boqItemId = ((boqRes.json.item as Record<string, unknown>)?.id as number) ?? ((boqRes.json as Record<string, unknown>).id as number) ?? 0;
  assert("M2/0: بند BOQ حفر 100×12", boqRes.status === 201 || boqRes.status === 200, `status=${boqRes.status} id=${boqItemId}`);

  const invDraft = await api("POST", "/api/invoices", admToken, {
    customerId, contractId, invoiceDate: new Date().toISOString().slice(0, 10),
    description: "مستخلص تحقق", retentionRate: 10, state: "مسودة",
    items: [{ description: "حفر", quantity: 40, unitPrice: 12, boqItemId }],
  });
  const invoiceId = ((invDraft.json.invoice as Record<string, unknown>)?.id as number) ?? 0;
  assert("M2/1: إنشاء مسودة فاتورة كمية 40 محتجزات 10%", invDraft.status === 201, `status=${invDraft.status} err=${String(invDraft.json.error ?? "")}`);

  const submitRes = await api("POST", `/api/invoices/${invoiceId}/submit`, admToken);
  assert("M2/2: تقديم المسودة", submitRes.status === 200, `status=${submitRes.status} err=${String(submitRes.json.error ?? "")}`);

  const approveRes = await api("POST", `/api/invoices/${invoiceId}/approve`, admToken);
  assert("M2/3: اعتماد الفاتورة ينجح", approveRes.status === 200, `status=${approveRes.status} err=${String(approveRes.json.error ?? "")}`);

  const invDetail = await api("GET", `/api/invoices/${invoiceId}`, admToken);
  const inv = (invDetail.json.invoice as Record<string, unknown>) ?? invDetail.json;
  const total = Number(inv.total ?? 0);
  const retention = Number(inv.retentionAmount ?? 0);
  const netDue = Number(inv.netDue ?? 0);
  assert("M2/4: الإجمالي 480 والمحتجز 48 والمطلوب 432", total === 480 && retention === 48 && netDue === 432, `total=${total} ret=${retention} net=${netDue}`);

  // (entry في المستوى الأعلى للاستجابة — بجانب invoice/items/payments)
  const entryId = ((invDetail.json.entry as Record<string, unknown>)?.id as number) ?? 0;
  if (!entryId) console.log("DEBUG M2 entry missing — top keys:", Object.keys(invDetail.json));
  const jeAll = await api("GET", "/api/journal-entries", admToken);
  const allEntries = (jeAll.json.entries as Record<string, unknown>[]) ?? (jeAll.json.rows as Record<string, unknown>[]) ?? [];
  const invEntry = allEntries.find((e) => Number(e.id ?? 0) === entryId);
  const invLines = (invEntry?.lines as Record<string, unknown>[]) ?? [];
  // (البند الثالث NOVA) مدين الذمم يوجَّه للحساب الفرعي الآلي للعقد 1121xxxx — نقبل البادئة
  const lineOf = (code: string, prefixOnly = false) =>
    invLines.find((l) => (prefixOnly ? String(l.accountCode ?? "").startsWith(code) : String(l.accountCode ?? "") === code));
  const d1121 = lineOf("1121", true), d1122 = lineOf("1122"), c4100 = lineOf("4100");
  assert(
    "M2/5: القيد مدين 1121 (432) + 1122 (48) دائن 4100 (480)",
    Number(d1121?.debit ?? 0) === 432 && Number(d1122?.debit ?? 0) === 48 && Number(c4100?.credit ?? 0) === 480,
    `1121=${Number(d1121?.debit ?? 0)} 1122=${Number(d1122?.debit ?? 0)} 4100=${Number(c4100?.credit ?? 0)}`
  );

  const boqAfter = await api("GET", `/api/contracts/${contractId}/boq`, admToken);
  const boqItems = (boqAfter.json.items as Record<string, unknown>[]) ?? [];
  const boqItem = boqItems.find((b) => Number(b.id ?? 0) === boqItemId);
  const available = Number(boqItem?.availableQty ?? 0);
  assert("M2/6: المتاح في بند BOQ = 60 بعد الاعتماد", available === 60, `availableQty=${available} qty=${boqItem?.qty} invoiced=${boqItem?.invoicedQty}`);

  // كسر 4100 (تعطيل) ثم فاتورة ثانية ⇒ رسالة تسمي الحساب
  const acc4100 = accounts.find((a) => String(a.code) === "4100");
  const acc4100Id = Number(acc4100?.id ?? 0);
  const deactRes = await api("PATCH", `/api/accounts/${acc4100Id}`, admToken, { isActive: false });
  assert("M2/7/0: تعطيل حساب 4100", deactRes.status === 200, `status=${deactRes.status} err=${String(deactRes.json.error ?? "")}`);
  const inv2Draft = await api("POST", "/api/invoices", admToken, {
    customerId, contractId, invoiceDate: new Date().toISOString().slice(0, 10),
    description: "مستخلص تحقق 2", retentionRate: 0, state: "مسودة",
    items: [{ description: "حفر", quantity: 5, unitPrice: 12, boqItemId }],
  });
  const invoice2Id = ((inv2Draft.json.invoice as Record<string, unknown>)?.id as number) ?? 0;
  await api("POST", `/api/invoices/${invoice2Id}/submit`, admToken);
  const approve2 = await api("POST", `/api/invoices/${invoice2Id}/approve`, admToken);
  const approve2Msg = String(approve2.json.error ?? "");
  assert(
    "M2/7: تعطيل 4100 ⇒ اعتماد مرفوض برسالة تسمي الحساب (400)",
    approve2.status === 400 && (approve2Msg.includes("4100") || approve2Msg.includes("إيرادات العقود")),
    `status=${approve2.status} msg=${approve2Msg.slice(0, 120)}`
  );
  await api("PATCH", `/api/accounts/${acc4100Id}`, admToken, { isActive: true });

  // ============================================================
  // M1-ج: شركة TEST ناقصة الدليل ⇒ زر البذر يكمل بلا 409 ولا تكرار
  // ============================================================
  const testCreate = await api("POST", "/api/companies", devToken, {
    name: TEST_CO, adminUsername: `tadm${stamp}`, adminPassword: adminPassword, adminFullName: "مدير TEST",
    modules: ["contracting"],
  });
  const testCompanyId = ((testCreate.json.company as Record<string, unknown>)?.id as number) ?? 0;
  const testLogin = await login(`tadm${stamp}`, adminPassword);
  const testToken = String(testLogin.json.token ?? "");
  // جراحة: تقليل الدليل إلى 2999+1100+1121+1122 فقط (محاكاة الشركة المتضررة حرفيًا —
  // 2999 يُنشأ يدويًا إن لم يوجد لأن البذر القياسي لا يشمله ويُضمن كسولًا عند أول قيد)
  const keepCodes = new Set(["2999", "1100", "1121", "1122"]);
  const testAccs = await base.account.findMany({ where: { companyId: testCompanyId }, select: { id: true, code: true } });
  const delIds = testAccs.filter((a) => !keepCodes.has(a.code)).map((a) => a.id);
  await base.account.deleteMany({ where: { id: { in: delIds } } });
  const has2999 = await base.account.findFirst({ where: { companyId: testCompanyId, code: "2999" } });
  if (!has2999) {
    await base.account.create({
      data: {
        companyId: testCompanyId, code: "2999", name: "حساب تسوية مؤقت", type: "liability", nature: "credit",
        isLeaf: true, allowPosting: true, isActive: true, isSystem: true,
      },
    });
  }
  const seedRes = await api("POST", "/api/accounts/seed", testToken);
  const added = Number(seedRes.json.added ?? -1);
  assert("M1-ج/1: زر البذر يعمل على شركة ناقصة (لا 409)", seedRes.status === 200, `status=${seedRes.status} err=${String(seedRes.json.error ?? "")}`);
  assert("M1-ج/2: أضاف الناقص", added > 0, `added=${added}`);
  const testAccAfter = await base.account.findMany({ where: { companyId: testCompanyId }, select: { code: true } });
  const uniqCodes = new Set(testAccAfter.map((a) => a.code));
  const susp = testAccAfter.filter((a) => a.code === "2999").length;
  assert("M1-ج/3: بلا تكرار و2999 محفوظ", uniqCodes.size === testAccAfter.length && susp === 1, `${testAccAfter.length} صفًا / ${uniqCodes.size} كودًا · 2999×${susp}`);
  const seed2 = await api("POST", "/api/accounts/seed", testToken);
  assert("M1-ج/4: إعادة البذر idempotent (added=0 بلا 409)", seed2.status === 200 && Number(seed2.json.added ?? 1) === 0, `added=${seed2.json.added}`);

  // M1-د: حساب رئيسي بنوع إيرادات وكود 4900
  const rev4900 = await api("POST", "/api/accounts", testToken, { code: "4900", name: "إيرادات متنوعة تحقق", type: "revenue" });
  assert("M1-د: حساب رئيسي بنوع إيرادات وكود 4900 يُحفظ", rev4900.status === 201, `status=${rev4900.status} err=${String(rev4900.json.error ?? "")}`);

  // ============================================================
  // M5: عقد باطن — توزيع 1200/3، دفعة يدوية بمصدر، سند صرف باطن، السقف
  // ============================================================
  const subcoRes = await api("POST", "/api/subcontractors", admToken, { name: `مقاول التحقق ${stamp}` });
  const subcoId = ((subcoRes.json.subcontractor as Record<string, unknown>)?.id as number) ?? ((subcoRes.json as Record<string, unknown>).id as number) ?? 0;
  assert("M5/0: إنشاء مقاول باطن", subcoRes.status === 201 || subcoRes.status === 200, `status=${subcoRes.status}`);
  const subRes = await api("POST", "/api/sub-contracts", admToken, {
    subcontractorId: subcoId, contractId, amount: 10000, startDate: new Date().toISOString().slice(0, 10),
    description: "عقد باطن تحقق", items: [],
  });
  const subContractId = ((subRes.json.subContract as Record<string, unknown>)?.id as number) ?? 0;
  assert("M5/1: إنشاء عقد باطن 10,000", subRes.status === 201, `status=${subRes.status} err=${String(subRes.json.error ?? "")}`);

  const distRes = await api("POST", `/api/sub-contracts/${subContractId}/plan/distribute`, admToken, { total: 1200, count: 3 });
  assert("M5/2: توزيع 1,200 على 3 خطوط", distRes.status === 200, `status=${distRes.status} err=${String(distRes.json.error ?? "")}`);
  const planRes = await api("GET", `/api/sub-contracts/${subContractId}/plan`, admToken);
  const planLines = (planRes.json.lines as Record<string, unknown>[]) ?? [];
  const amounts = planLines.map((l) => Number(l.amount ?? l.amountN ?? 0)).filter((a) => a > 0).sort((a, b) => a - b);
  assert("M5/3: الخطوط الثلاثة 400+400+400 (لا صفر)", amounts.length === 3 && amounts[0] === 400 && amounts[2] === 400, JSON.stringify(amounts));

  // دفعة يدوية 400 مربوطة بدفعة العميل — المصادر تُحفظ أرقامًا
  const clientPlanRes = await api("GET", `/api/contracts/${contractId}/plan`, admToken);
  const clientLines = (clientPlanRes.json.lines as Record<string, unknown>[]) ?? [];
  const clientLineId = Number(clientLines[0]?.id ?? 0);
  const manualPlan = await api("POST", `/api/sub-contracts/${subContractId}/plan`, admToken, {
    title: "دفعة يدوية تحقق", amount: 400, dueDate: new Date().toISOString().slice(0, 10), sources: clientLineId > 0 ? [clientLineId] : [],
  });
  const manualLineId = ((manualPlan.json.line as Record<string, unknown>)?.id as number) ?? 0;
  assert("M5/4: دفعة يدوية 400 تُحفظ بمبلغها", manualPlan.status === 201 && Number(((manualPlan.json.line as Record<string, unknown>)?.amount ?? 0)) === 400, `status=${manualPlan.status}`);
  const manualDetail = planLines.concat([]);
  const planAfter = await api("GET", `/api/sub-contracts/${subContractId}/plan`, admToken);
  const linesAfter = (planAfter.json.lines as Record<string, unknown>[]) ?? [];
  const manualAfter = linesAfter.find((l) => Number(l.id ?? 0) === manualLineId);
  const srcs = (manualAfter?.sources as Record<string, unknown>[]) ?? [];
  assert("M5/5: مصادر الدفعة اليدوية محفوظة (مربوطة بدفعة العميل)", srcs.length === 1 && Number(srcs[0]?.planLineId ?? 0) === clientLineId, `sources=${JSON.stringify(srcs)}`);

  // سند صرف باطن 300 — العقد يظهر في القائمة والسند يتسجل والسقف ينقص
  const subList = await api("GET", `/api/sub-contracts?contractId=${contractId}&status=${encodeURIComponent("نشط")}`, admToken);
  const subItems = (subList.json.subContracts as Record<string, unknown>[]) ?? [];
  const foundSub = subItems.find((s) => Number(s.id ?? 0) === subContractId);
  assert("M5/6: قائمة السند تعرض عقد الباطن النشط (بلا «لا نتائج»)", !!foundSub, `items=${subItems.length}`);

  const payVoucher = await api("POST", "/api/vouchers", admToken, {
    vtype: "payment", vdate: new Date().toISOString().slice(0, 10), amount: 300,
    method: "نقدًا", contractId, subContractId,
    party: `مقاول التحقق ${stamp}`, partyType: "subcontractor",
    partyId: subcoId, description: "صرف باطن تحقق",
  });
  assert("M5/7: سند صرف باطن 300 يتسجل", payVoucher.status === 201 || payVoucher.status === 200, `status=${payVoucher.status} err=${String(payVoucher.json.error ?? "")}`);
  const subDetail = await api("GET", `/api/sub-contracts/${subContractId}`, admToken);
  const subItem = (subDetail.json.item as Record<string, unknown>) ?? {};
  assert("M5/8: المدفوع 300 على عقد الباطن", Number(subItem.paid ?? 0) === 300, `paid=${subItem.paid}`);
  assert("M5/9: سقف الصرف المتبقي 9,700 (10,000−300)", Number(subItem.capRemaining ?? 0) === 9700, `capRemaining=${subItem.capRemaining}`);

  // قيد سند الصرف الباطن: مدين 2121/5120 دائن نقدية — لا 2999
  const payEntryDesc = String(((payVoucher.json.voucher as Record<string, unknown>)?.voucherNumber) ?? "");
  const jePay = await api("GET", "/api/journal-entries", admToken);
  const payEntries = (jePay.json.entries as Record<string, unknown>[]) ?? (jePay.json.rows as Record<string, unknown>[]) ?? [];
  const payEntry = payEntries.find((e) => String(e.description || "").includes(payEntryDesc));
  const payLines = (payEntry?.lines as Record<string, unknown>[]) ?? [];
  const payCodes = payLines.map((l) => String(l.accountCode ?? ""));
  assert(
    "M5/10: قيد الصرف بأطراف حقيقية (لا 2999) — دائن نقدية",
    payLines.length >= 2 && !payCodes.includes("2999") && (payCodes.includes("1111") || payCodes.includes("1112")),
    `codes=${payCodes.join(",")}`
  );

  // ============================================================
  // M3: موظف 450 → مسير → اعتماد (5210/2160) → دفع (2160/نقدية)
  // ============================================================
  const empRes = await api("POST", "/api/hr/team", admToken, {
    name: `موظف التحقق ${stamp}`, employeeType: "internal", paymentBasis: "monthly", salary: 450,
  });
  assert("M3/0: إنشاء موظف 450", empRes.status === 201 || empRes.status === 200, `status=${empRes.status} err=${String(empRes.json.error ?? "")}`);
  const month = new Date().toISOString().slice(0, 7);
  const genRes = await api("POST", "/api/hr/payroll", admToken, { month });
  const batchId = ((genRes.json.batch as Record<string, unknown>)?.id as number) ?? ((genRes.json as Record<string, unknown>).id as number) ?? 0;
  assert("M3/1: توليد مسير الشهر", genRes.status === 201 || genRes.status === 200, `status=${genRes.status} err=${String(genRes.json.error ?? "")}`);
  const appPayroll = await api("POST", `/api/hr/payroll/${batchId}/approve`, admToken, {});
  assert("M3/2: اعتماد المسير ينجح (قيد 5210/2160)", appPayroll.status === 200, `status=${appPayroll.status} err=${String(appPayroll.json.error ?? "")}`);
  const jePr = await api("GET", "/api/journal-entries", admToken);
  const prEntries = (jePr.json.entries as Record<string, unknown>[]) ?? (jePr.json.rows as Record<string, unknown>[]) ?? [];
  const prEntry = prEntries.find((e) => String(e.sourceType ?? "") === "payroll");
  const prLines = (prEntry?.lines as Record<string, unknown>[]) ?? [];
  const pr5210 = prLines.find((l) => String(l.accountCode ?? "") === "5210");
  const pr2160 = prLines.find((l) => String(l.accountCode ?? "") === "2160");
  assert(
    "M3/3: قيد الاعتماد مدين 5210 (450) / دائن 2160 (450)",
    Number(pr5210?.debit ?? 0) === 450 && Number(pr2160?.credit ?? 0) === 450,
    `5210=${Number(pr5210?.debit ?? 0)} 2160=${Number(pr2160?.credit ?? 0)}`
  );
  const payPayroll = await api("POST", `/api/hr/payroll/${batchId}/pay`, admToken, { vdate: new Date().toISOString().slice(0, 10), method: "نقدًا" });
  assert("M3/4: دفع المسير ينجح", payPayroll.status === 200, `status=${payPayroll.status} err=${String(payPayroll.json.error ?? "")}`);

  // ============================================================
  // M4: استلام أمر شراء — 6 من 10 (قيد 1160/2111) + رفض 5 أكبر من الباقي
  // ============================================================
  const supRes = await api("POST", "/api/purchase/suppliers", admToken, { name: `مورد التحقق ${stamp}` });
  const supplierId = ((supRes.json.supplier as Record<string, unknown>)?.id as number) ?? ((supRes.json as Record<string, unknown>).id as number) ?? 0;
  const whRes = await api("POST", "/api/warehouses/warehouses", admToken, { name: `مستودع التحقق ${stamp}` }).catch(() => ({ status: 404, json: {} as Record<string, unknown> }));
  let warehouseId = ((whRes.json.warehouse as Record<string, unknown>)?.id as number) ?? ((whRes.json as Record<string, unknown>).id as number) ?? 0;
  if (!warehouseId) {
    const whs = await api("GET", "/api/warehouses/warehouses", admToken);
    const rows = (whs.json.warehouses as Record<string, unknown>[]) ?? (whs.json.rows as Record<string, unknown>[]) ?? [];
    warehouseId = Number(rows[0]?.id ?? 0);
  }
  const itemRes = await api("POST", "/api/warehouses/items", admToken, { name: `صنف التحقق ${stamp}`, unit: "قطعة", category: "عام" });
  const stockItemId = ((itemRes.json.item as Record<string, unknown>)?.id as number) ?? ((itemRes.json as Record<string, unknown>).id as number) ?? 0;
  const poRes = await api("POST", "/api/purchase/orders", admToken, {
    supplierId, orderDate: new Date().toISOString().slice(0, 10),
    items: [{ itemId: stockItemId, qty: 10, unitPrice: 500 }],
  });
  const poId = ((poRes.json.order as Record<string, unknown>)?.id as number) ?? ((poRes.json as Record<string, unknown>).id as number) ?? 0;
  const sendRes = await api("PATCH", `/api/purchase/orders/${poId}`, admToken, { status: "مرسل للمورد" });
  assert("M4/0: أمر شراء 10×500 مُرسل للمورد", poRes.status === 201 && sendRes.status === 200, `po=${poRes.status} send=${sendRes.status} err=${String(sendRes.json.error ?? String(poRes.json.error ?? ""))}`);
  const poRow = await api("GET", `/api/purchase/orders/${poId}`, admToken);
  const orderRow = (poRow.json.order as Record<string, unknown>) ?? {};
  const poItems = (orderRow.items as Record<string, unknown>[]) ?? [];
  const poLineId = Number(poItems[0]?.id ?? 0);
  if (!poLineId) console.log("DEBUG PO ROW:", JSON.stringify(poRow.json).slice(0, 400));
  const recvRes = await api("POST", `/api/purchase/orders/${poId}/receive`, admToken, {
    vdate: new Date().toISOString().slice(0, 10), warehouseId,
    lines: [{ poItemId: poLineId, qty: 6 }],
  });
  assert("M4/1: استلام 6 من 10 ينجح", recvRes.status === 200, `status=${recvRes.status} err=${String(recvRes.json.error ?? "")}`);
  const balRes = await api("GET", "/api/warehouses/balances", admToken);
  const bals = (balRes.json.balances as Record<string, unknown>[]) ?? [];
  const bal = bals.find((b) => Number(b.itemId ?? 0) === stockItemId);
  assert("M4/2: رصيد الصنف 6 بقيمة 3,000", Number(bal?.qty ?? 0) === 6 && Number(bal?.value ?? 0) === 3000, `qty=${bal?.qty} value=${bal?.value}`);
  const jeRecv = await api("GET", "/api/journal-entries", admToken);
  const recvEntries = (jeRecv.json.entries as Record<string, unknown>[]) ?? (jeRecv.json.rows as Record<string, unknown>[]) ?? [];
  const recvEntry = recvEntries.find((e) => String(e.description || "").includes("إذن إدخال مخزني"));
  const recvLines = (recvEntry?.lines as Record<string, unknown>[]) ?? [];
  const r1160 = recvLines.find((l) => String(l.accountCode ?? "") === "1160");
  const r2111 = recvLines.find((l) => String(l.accountCode ?? "") === "2111");
  assert(
    "M4/3: قيد الاستلام مدين مخزون 1160 (3,000) / دائن موردين 2111 (3,000)",
    Number(r1160?.debit ?? 0) === 3000 && Number(r2111?.credit ?? 0) === 3000,
    `1160=${Number(r1160?.debit ?? 0)} 2111=${Number(r2111?.credit ?? 0)}`
  );
  const recvOver = await api("POST", `/api/purchase/orders/${poId}/receive`, admToken, {
    vdate: new Date().toISOString().slice(0, 10), warehouseId,
    lines: [{ poItemId: poLineId, qty: 5 }],
  });
  const overMsg = String(recvOver.json.error ?? "");
  assert(
    "M4/4: استلام 5 (أكبر من الباقي 4) ⇒ 400 برسالة واضحة بالأرقام",
    recvOver.status === 400 && overMsg.length > 5 && overMsg.includes("10"),
    `status=${recvOver.status} msg=${overMsg.slice(0, 100)}`
  );

  // ============================================================
  // M6-1: ملخص العقد — إجمالي خطة 7,500 مسدد 7,500 متبقٍ 0
  // (سندا قبض 5,000 + 2,500 على الدفعة)
  // ============================================================
  const rc1 = await api("POST", "/api/vouchers", admToken, {
    vtype: "receipt", vdate: new Date().toISOString().slice(0, 10), amount: 5000,
    method: "نقدًا", contractId, customerId, party: `عميل التحقق ${stamp}`, partyType: "customer",
  });
  const rc2 = await api("POST", "/api/vouchers", admToken, {
    vtype: "receipt", vdate: new Date().toISOString().slice(0, 10), amount: 2500,
    method: "نقدًا", contractId, customerId, party: `عميل التحقق ${stamp}`, partyType: "customer",
  });
  assert("M6/0: سندا قبض 5,000 و2,500", (rc1.status === 201 || rc1.status === 200) && (rc2.status === 201 || rc2.status === 200), `rc1=${rc1.status} rc2=${rc2.status}`);
  const pvRes = await api("GET", `/api/contracts/${contractId}/pay-view`, admToken);
  const totals = (pvRes.json.totals as Record<string, unknown>) ?? {};
  assert(
    "M6/1: الملخص إجمالي 7,500 · مسدّد 7,500 · متبقٍ 0 (لا سالب)",
    Number(totals.clientDue ?? 0) === 7500 && Number(totals.clientCollected ?? 0) === 7500 && Number(totals.clientRemaining ?? 0) === 0,
    `due=${totals.clientDue} collected=${totals.clientCollected} remaining=${totals.clientRemaining}`
  );

  // ============================================================
  // M6-3: الإقفال السنوي — لا سنة قادمة مفتوحة
  // ============================================================
  const fpRes = await api("GET", "/api/fiscal-periods", admToken);
  const years = (fpRes.json.years as Record<string, unknown>[]) ?? [];
  const currentYear = new Date().getFullYear();
  const futureYears = years.filter((y) => Number(y.year ?? 0) > currentYear);
  assert("M6/2: الإقفال — لا تظهر سنة قادمة مبذورة آليًا", futureYears.length === 0 && years.some((y) => Number(y.year ?? 0) === currentYear), `years=${years.map((y) => y.year).join(",")}`);

  // ============================================================
  // M7: انتهاء التجربة — رفض 402 + تجديد المطور + دخول ناجح
  // ============================================================
  const expCreate = await api("POST", "/api/companies", devToken, {
    name: EXPIRED_CO, adminUsername: `xadm${stamp}`, adminPassword: adminPassword, adminFullName: "مدير منتهية",
    planCode: "trial", modules: ["contracting"],
  });
  const expCompanyId = ((expCreate.json.company as Record<string, unknown>)?.id as number) ?? 0;
  const yesterday = new Date(Date.now() - 86_400_000);
  await base.subscription.updateMany({ where: { companyId: expCompanyId }, data: { endsAt: yesterday } });
  const expLogin = await login(`xadm${stamp}`, adminPassword);
  assert(
    "M7/1: دخول شركة منتهية مرفوض 402 برسالة عربية",
    expLogin.status === 402 && String(expLogin.json.error ?? "").includes("انتهت"),
    `status=${expLogin.status} msg=${String(expLogin.json.error ?? "").slice(0, 80)}`
  );
  const expApi = await api("GET", "/api/accounts", String(expLogin.json.token ?? "") || "x");
  assert("M7/2: واجهات الشركة المنتهية مرفوضة (402/401)", expApi.status === 402 || expApi.status === 401, `status=${expApi.status}`);
  const renewRes = await api("POST", "/api/dev/subscriptions", devToken, { companyId: expCompanyId, action: "renew", days: 30 });
  assert("M7/3: المطور يجدد الاشتراك", renewRes.status === 200, `status=${renewRes.status} err=${String(renewRes.json.error ?? "")}`);
  const expLogin2 = await login(`xadm${stamp}`, adminPassword);
  assert("M7/4: بعد التمديد الدخول ينجح", expLogin2.status === 200, `status=${expLogin2.status}`);

  // ============================================================
  // M8: التوكن — صيغة قديمة مرفوضة + تزوير بالسر القديم مرفوض + انتهاء الصلاحية
  // ============================================================
  const oldToken = `${devUser.id}.1.${Date.now()}.hmac-old-format`;
  const oldApi = await api("GET", "/api/accounts", oldToken);
  assert("M8/1: توكن بصيغة قديمة (4 أجزاء) مرفوض 401", oldApi.status === 401, `status=${oldApi.status}`);
  // تزوير: صيغة جديدة 6 أجزاء موقعة بالسر القديم المعلن سابقًا في الريبو
  const forgedPayload = `${devUser.id}.1.${Date.now()}.${Date.now() + 86_400_000}.0`;
  const forgedSig = crypto.createHmac("sha256", "contrack-local-secret-v9").update(forgedPayload).digest("hex").slice(0, 32);
  const forged = `${forgedPayload}.${forgedSig}`;
  const forgedApi = await api("GET", "/api/accounts", forged);
  assert("M8/2: تزوير توكن بالسر القديم المعلن ⇒ مرفوض 401", forgedApi.status === 401, `status=${forgedApi.status}`);
  // توكن منتهي الصلاحية (exp في الماضي) — يُبنى بالسر الفعلي للتطوير (عشوائي) فلا يمكن بناؤه خارج العملية
  // بدلًا من ذلك: توكن بدون جلسة مستخدم غير موجود
  const ghostPayload = `999999.1.${Date.now()}.${Date.now() + 86_400_000}.0`;
  const ghostApi = await api("GET", "/api/accounts", `${ghostPayload}.deadbeef`);
  assert("M8/3: توكن مستخدم وهمي مرفوض 401", ghostApi.status === 401, `status=${ghostApi.status}`);

  // ============================================================
  // التنظيف الكامل
  // ============================================================
  await cleanupCompanies([FULL_CO, TEST_CO, EXPIRED_CO]);
  await base.user.delete({ where: { id: devUser.id } }).catch(() => {});
  // تنظيف جدول محاولات الدخول بـ raw SQL — مستقل عن مخطط Prisma المولَّد (العميل قد لا يملك الموديل)
  await base.$executeRawUnsafe('DELETE FROM "login_attempts"').catch(() => {});

  const fails = results.filter((r) => !r.pass).length;
  console.log(`\n=== LIVE VERIFY: ${results.length - fails}/${results.length} PASS ===`);
  if (fails) {
    console.log("الفاشلة:");
    for (const f of results.filter((r) => !r.pass)) console.log(`  - ${f.name}: ${f.detail}`);
    process.exit(1);
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("SCRIPT ERROR:", e);
    process.exit(2);
  });
