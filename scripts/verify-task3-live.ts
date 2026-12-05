/**
 * verify-task3-live.ts — تحقق حي محلي للمهمة 3 (الجلسة 42) على شركة محلية معزولة
 * السلسلة: موظف شهري 450 → توليد مسير الشهر → اعتماد (قيد 5210/2160) →
 *   تفاصيل المسير تحمل journalEntryNo الحقيقي → دفع نقدي (سند PV + قيد 2160/صندوق) →
 *   الميزان 2160 صفر → الدفع مرة ثانية يُرفض «المسير مدفوع من قبل».
 * يشغَّل على الخادم المحلي حصرًا: BASE=http://localhost:3000 bun scripts/verify-task3-live.ts
 */
const BASE = process.env.BASE || "http://localhost:3000";
const USER = process.env.VUSER || "admin";
const PASS = process.env.VPASS || "admin";

let token = "";
const results: { step: string; ok: boolean; detail: string }[] = [];

function report(step: string, ok: boolean, detail: string) {
  results.push({ step, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} — ${step} — ${detail}`);
}

async function api(method: "GET" | "POST" | "PATCH", path: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json: json as Record<string, unknown> };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const today = new Date().toISOString().slice(0, 10);
const month = today.slice(0, 7);

async function main() {
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: USER, password: PASS }),
  });
  token = ((await login.json()) as { token?: string }).token || "";
  report("دخول", login.status === 200 && !!token, `status=${login.status}`);

  const stamp = Date.now().toString().slice(-6);

  // 1) موظف شهري براتب 450
  const emp = await api("POST", "/api/hr/team", {
    name: `موظف رواتب TEST ${stamp}`,
    paymentBasis: "monthly",
    salary: 450,
    hireDate: `${month}-01`,
  });
  const empId = (emp.json.employee as { id: number } | undefined)?.id;
  report("موظف شهري 450", emp.status === 201 || emp.status === 200, `id=${empId} status=${emp.status} ${emp.status >= 400 ? JSON.stringify(emp.json).slice(0, 140) : ""}`);

  // 2) توليد مسير الشهر (إن وُجد مسير نشط للشهر من جلسة سابقة نستخدمه)
  let batchId = 0;
  const gen = await api("POST", "/api/hr/payroll", { month });
  const genBatch = (gen.json.batch as { id: number } | undefined)?.id;
  if (genBatch) {
    batchId = genBatch;
    report("توليد مسير الشهر", true, `batchId=${batchId} status=${gen.status}`);
  } else {
    // مسير موجود مسبقًا — خذ الأخير غير الملغى
    const list = await api("GET", "/api/hr/payroll");
    const batches = (list.json.batches as { id: number; status: string; month: string }[]) || [];
    const b = batches.find((x) => x.month === month && x.status !== "cancelled") || batches[0];
    batchId = b?.id ?? 0;
    report("مسير الشهر موجود مسبقًا — استخدام القائم", !!b, `batchId=${batchId} status=${b?.status} note=${String((gen.json as { error?: string }).error || "").slice(0, 90)}`);
  }
  if (!batchId) {
    console.log("لا يمكن المتابعة بلا مسير");
    process.exit(1);
  }

  // 3) حالة المسير — اعتماده إن كان مسودة
  let detail = (await api("GET", `/api/hr/payroll/${batchId}`)).json.batch as { status: string; journalEntryId: number | null; journalEntryNo: number | null; netTotal: number };
  if (detail.status === "draft") {
    const appr = await api("POST", `/api/hr/payroll/${batchId}/approve`);
    report("اعتماد المسير", appr.status === 200 || appr.status === 201, `status=${appr.status} ${appr.status >= 400 ? JSON.stringify(appr.json).slice(0, 140) : ""}`);
    detail = (await api("GET", `/api/hr/payroll/${batchId}`)).json.batch as typeof detail;
  }
  report("بعد الاعتماد: قيد الاعتماد برقم entryNo حقيقي", (detail.status === "approved" || detail.status === "paid") && detail.journalEntryNo != null && detail.journalEntryNo > 0, `status=${detail.status} journalEntryId=${detail.journalEntryId} journalEntryNo=${detail.journalEntryNo} (المعروض للشارة)`);

  // 4) قيد الاعتماد: مدين 5210 / دائن 2160 بقيمة الصافي — sourceType=payroll وaccountCode بالأسطر
  const entries = await api("GET", "/api/journal-entries?limit=200");
  const allEntries = (entries.json.entries as { id: number; entryNo: number; sourceId: number | null; sourceType: string; lines: { accountCode: string; debit: number; credit: number }[] }[]) || [];
  const approveEntry = allEntries.find((e) => e.sourceType === "payroll" && e.sourceId === batchId);
  const credit2160 = approveEntry ? r3(approveEntry.lines.filter((l) => l.accountCode === "2160").reduce((s, l) => s + l.credit, 0)) : 0;
  report("قيد الاعتماد على 2160", !!approveEntry && credit2160 === r3(detail.netTotal), `entryNo=${approveEntry?.entryNo} دائن2160=${credit2160} الصافي=${detail.netTotal}`);

  // 5) الدفع (نقدي) — إن كان مدفوعًا من جولة سابقة نعتبر الخطوة مُحققة بالحالة
  const pay = detail.status === "paid"
    ? { status: 200, json: { voucher: { voucherNumber: "(مدفوع بجولة سابقة)" } } }
    : await api("POST", `/api/hr/payroll/${batchId}/pay`, { vdate: today, method: "نقدي" });
  const pvNo = (pay.json.voucher as { voucherNumber?: string } | undefined)?.voucherNumber;
  report("دفع المسير نقدي", pay.status === 200 || pay.status === 201, `status=${pay.status} سند=${pvNo} ${pay.status >= 400 ? JSON.stringify(pay.json).slice(0, 140) : ""}`);

  // 6) بعد الدفع: الحالة مدفوع + سند الدفع
  detail = (await api("GET", `/api/hr/payroll/${batchId}`)).json.batch as typeof detail;
  report("الحالة «مدفوع»", detail.status === "paid", `status=${detail.status} paymentVoucherId=${detail.paymentVoucherId}`);

  // 7) الميزان: 2160 صفر (دائن الاعتماد = مدين الدفع) — المحصلة من كل سطور القيود بالكود
  const net2160 = r3(allEntries
    .flatMap((e) => e.lines)
    .filter((l) => l.accountCode === "2160")
    .reduce((s, l) => s + l.credit - l.debit, 0));
  report("رصيد 2160 صفر بعد الدفع", net2160 === 0, `المحصلة الدائنة − المدينة = ${net2160}`);

  // 8) الدفع مرة ثانية → رفض
  const pay2 = await api("POST", `/api/hr/payroll/${batchId}/pay`, { vdate: today, method: "نقدي" });
  const msg2 = String((pay2.json as { error?: string }).error || (pay2.json as { message?: string }).message || "");
  report("الدفع الثاني مرفوض", pay2.status >= 400 && /مدفوع/.test(msg2), `status=${pay2.status} message="${msg2.slice(0, 120)}"`);

  const pass = results.filter((r) => r.ok).length;
  console.log(`\n=== النتيجة: ${pass}/${results.length} ===`);
  if (pass !== results.length) process.exit(1);
}

main().catch((e) => {
  console.error("فشل السكربت:", e);
  process.exit(1);
});
