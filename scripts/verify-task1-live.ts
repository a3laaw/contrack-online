/**
 * verify-task1-live.ts — تحقق حي محلي للمهمة 1 (الجلسة 42) على شركة محلية معزولة
 * السلسلة: عميل → عقد 25,000 → مقاول باطن → عقد باطن 10,000 نشط →
 *   قائمة السند تعرض الباطن (items) → سند صرف باطن 400 → القيد والسقف 9,600 →
 *   تجاوز السقف يرفض 422 برسالة بالأرقام.
 * يشغَّل على الخادم المحلي حصرًا: BASE=http://localhost:3000 bun scripts/verify-task1-live.ts
 */
const BASE = process.env.BASE || "http://localhost:3000";
const USER = process.env.VUSER || "admin";
const PASS = process.env.VPASS || "admin";

let token = "";
let results: { step: string; ok: boolean; detail: string }[] = [];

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

async function main() {
  // 0) دخول
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: USER, password: PASS }),
  });
  const loginJson = (await login.json()) as { token?: string };
  token = loginJson.token || "";
  report("دخول", login.status === 200 && !!token, `status=${login.status}`);

  const stamp = Date.now().toString().slice(-6);

  // 1) عميل
  const cust = await api("POST", "/api/customers", { name: `عميل تجريبي — شركة النور ${stamp}`, customerCode: `C-${stamp}` });
  const customerId = (cust.json.customer as { id: number } | undefined)?.id;
  report("إنشاء عميل", cust.status === 201 || cust.status === 200, `id=${customerId} status=${cust.status} ${JSON.stringify(cust.json).slice(0, 120)}`);

  // 2) عقد 25,000
  const contracts = await api("GET", "/api/contract-types");
  const typeId = (contracts.json.types as { id: number }[] | undefined)?.[0]?.id;
  const contract = await api("POST", "/api/contracts", {
    customerId,
    contractNumber: `CON-TEST-${stamp}`,
    contractName: "عقد تجريبي للمهمة 1",
    amount: 25000,
    contractDate: new Date().toISOString().slice(0, 10),
    contractTypeId: typeId,
  });
  const contractId = (contract.json.contract as { id: number } | undefined)?.id;
  report("إنشاء عقد 25,000", (contract.status === 201 || contract.status === 200) && !!contractId, `id=${contractId} status=${contract.status} ${JSON.stringify(contract.json).slice(0, 160)}`);

  // 3) مقاول باطن
  const sub = await api("POST", "/api/subcontractors", { name: `مقاول باطن تجريبي TEST ${stamp}`, subCode: `SUBT-${stamp}` });
  const subcontractorId = (sub.json.subcontractor as { id: number } | undefined)?.id;
  report("إنشاء مقاول باطن", sub.status === 201 || sub.status === 200, `id=${subcontractorId} status=${sub.status}`);

  // 4) عقد باطن 10,000 نشط على العقد
  const sc = await api("POST", "/api/sub-contracts", {
    subcontractorId,
    contractId,
    amount: 10000,
    status: "نشط",
    startDate: new Date().toISOString().slice(0, 10),
    description: "عقد باطن للمهمة 1",
  });
  const scId = (sc.json.subContract as { id: number } | undefined)?.id;
  report("إنشاء عقد باطن 10,000", (sc.status === 201 || sc.status === 200) && !!scId, `id=${scId} status=${sc.status}`);

  // 5) قائمة السند: GET /api/sub-contracts?contractId&status=نشط — يجب items بالسطر
  const list = await api("GET", `/api/sub-contracts?contractId=${contractId}&status=${encodeURIComponent("نشط")}`);
  const items = (list.json.items as { id: number; subcontractor: { name: string }; amount: number; remaining: number }[]) || [];
  const found = items.find((i) => i.id === scId);
  report(
    "قائمة السند تعرض عقد الباطن (المفتاح items)",
    list.status === 200 && items.length === 1 && !!found,
    `items=${items.length} first="${found ? `${found.subcontractor.name} — متبقٍ ${found.remaining}` : "غير موجود"}"`
  );

  // 6) سند صرف باطن 400 مربوط بعقد الباطن
  const accounts = await api("GET", "/api/accounts");
  const accs = (accounts.json.accounts as { id: number; code: string; allowPosting: boolean }[]) || [];
  const cash = accs.find((a) => a.code === "1111");
  const expense = accs.find((a) => a.allowPosting && a.type === "expense" && a.code.startsWith("5"));
  const pv = await api("POST", "/api/vouchers", {
    vtype: "payment",
    party: `مقاول باطن ${stamp}`,
    partyType: "subcontractor",
    partyId: subcontractorId,
    subContractId: scId,
    contractId,
    amount: 400,
    vdate: new Date().toISOString().slice(0, 10),
    method: "نقدي",
    accountId: expense?.id,
    description: `سند صرف باطن 400 — المهمة 1 (${stamp})`,
  });
  const voucherId = (pv.json.voucher as { id: number } | undefined)?.id;
  const voucherNumber = (pv.json.voucher as { voucherNumber?: string } | undefined)?.voucherNumber;
  report("سند صرف باطن 400", (pv.status === 201 || pv.status === 200) && !!voucherId, `id=${voucherId} number=${voucherNumber} status=${pv.status} ${pv.status >= 400 ? JSON.stringify(pv.json).slice(0, 200) : ""}`);

  // 7) القيد متوازن ومربوط — يُحدد بوصف القيد الذي يحمل رقم السند حرفيًا
  if (voucherNumber) {
    const entries = await api("GET", "/api/journal-entries?limit=200");
    const list2 = (entries.json.entries as { id: number; entryNo: number; description: string; lines: { accountCode: string; debit: number; credit: number }[] }[]) || [];
    const e = list2.find((x) => x.description.includes(voucherNumber));
    const debit = e ? r3(e.lines.reduce((s, l) => s + l.debit, 0)) : 0;
    const credit = e ? r3(e.lines.reduce((s, l) => s + l.credit, 0)) : 0;
    report("قيد السند متوازن", !!e && debit === 400 && credit === 400, `entryNo=${e?.entryNo} مدين=${debit} دائن=${credit}`);
  }

  // 8) كشف المقاول: المنصرف 400 والمتبقي 9,600
  const list3 = await api("GET", `/api/sub-contracts?contractId=${contractId}`);
  const after = ((list3.json.items as { id: number; paid: number; remaining: number }[]) || []).find((i) => i.id === scId);
  report("كشف المقاول بعد الصرف", !!after && after.paid === 400 && after.remaining === 9600, `paid=${after?.paid} remaining=${after?.remaining}`);

  // 9) تجاوز السقف: 20,000 > المتبقي 9,600 → رفض برسالة بالأرقام
  const over = await api("POST", "/api/vouchers", {
    vtype: "payment",
    party: `مقاول باطن ${stamp}`,
    partyType: "subcontractor",
    partyId: subcontractorId,
    subContractId: scId,
    contractId,
    amount: 20000,
    vdate: new Date().toISOString().slice(0, 10),
    method: "نقدي",
    accountId: expense?.id,
    description: "تجاوز سقف — يجب رفضه",
  });
  const msg = String((over.json as { error?: string; message?: string }).error || (over.json as { message?: string }).message || "");
  report(
    "تجاوز السقف مرفوض برسالة بالأرقام",
    over.status >= 400 && /9,?600|9600|المتبقي/.test(msg),
    `status=${over.status} message="${msg.slice(0, 140)}"`
  );

  const pass = results.filter((r) => r.ok).length;
  console.log(`\n=== النتيجة: ${pass}/${results.length} ===`);
  if (pass !== results.length) process.exit(1);
}

main().catch((e) => {
  console.error("فشل السكربت:", e);
  process.exit(1);
});
