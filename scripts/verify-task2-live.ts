/**
 * verify-task2-live.ts — تحقق حي محلي للمهمة 2 (الجلسة 42) على شركة محلية معزولة
 * السلسلة: مورد + صنف + مستودع → أمر شراء 10 × 500 = 5,000 → إرسال للمورد →
 *   استلام 6 وحدات في المستودع الرئيسي → قيد مدين 1160 3,000 / دائن 2111 3,000 →
 *   رصيد الصنف 6 → استلام 5 إضافية (فوق المتبقي 4) يُرفض برسالة بالأرقام.
 * يشغَّل على الخادم المحلي حصرًا: BASE=http://localhost:3000 bun scripts/verify-task2-live.ts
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

async function main() {
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: USER, password: PASS }),
  });
  token = ((await login.json()) as { token?: string }).token || "";
  report("دخول", login.status === 200 && !!token, `status=${login.status}`);

  const stamp = Date.now().toString().slice(-6);
  let poItemId = 0;

  // 1) مورد
  const sup = await api("POST", "/api/purchase/suppliers", { name: `مورد SUP TEST ${stamp}` });
  const supplierId = (sup.json.supplier as { id: number } | undefined)?.id;
  report("إنشاء مورد", sup.status === 201 || sup.status === 200, `id=${supplierId} status=${sup.status}`);

  // 2) صنف حديد تسليح
  const item = await api("POST", "/api/warehouses/items", { name: `حديد تسليح TEST ${stamp}`, unit: "قضيب" });
  const itemId = (item.json.item as { id: number } | undefined)?.id;
  report("إنشاء صنف", item.status === 201 || item.status === 200, `id=${itemId} status=${item.status}`);

  // 3) مستودع رئيسي
  const wh = await api("POST", "/api/warehouses/warehouses", { name: `مستودع رئيسي TEST ${stamp}` });
  const warehouseId = (wh.json.warehouse as { id: number } | undefined)?.id;
  report("إنشاء مستودع", wh.status === 201 || wh.status === 200, `id=${warehouseId} status=${wh.status}`);

  // 4) أمر شراء 10 × 500
  const po = await api("POST", "/api/purchase/orders", {
    supplierId,
    orderDate: today,
    items: [{ itemId, qty: 10, unitPrice: 500, note: `أمر شراء TEST ${stamp}` }],
  });
  const poId = (po.json.order as { id: number } | undefined)?.id;
  const poNumber = (po.json.order as { poNumber?: string } | undefined)?.poNumber;
  report("أمر شراء 10×500=5,000", (po.status === 201 || po.status === 200) && !!poId, `id=${poId} number=${poNumber} status=${po.status} ${po.status >= 400 ? JSON.stringify(po.json).slice(0, 160) : ""}`);

  // 5) إرسال للمورد
  const send = await api("PATCH", `/api/purchase/orders/${poId}`, { status: "مرسل للمورد" });
  report("إرسال للمورد", send.status === 200 || send.status === 201, `status=${send.status} ${send.status >= 400 ? JSON.stringify(send.json).slice(0, 120) : ""}`);

  // 6) استلام 6 وحدات
  poItemId = ((send.json.order as { items?: { id: number }[] } | undefined)?.items || [])[0]?.id ?? 0;
  if (!poItemId) {
    const detail = await api("GET", `/api/purchase/orders/${poId}`);
    poItemId = ((detail.json.order as { items?: { id: number }[] } | undefined)?.items || [])[0]?.id;
  }
  const recv = await api("POST", `/api/purchase/orders/${poId}/receive`, {
    vdate: today,
    warehouseId,
    lines: [{ poItemId, qty: 6 }],
  });
  report("استلام 6 وحدات", recv.status === 200 || recv.status === 201, `status=${recv.status} ${recv.status >= 400 ? JSON.stringify(recv.json).slice(0, 200) : ""}`);

  // 7) القيد: مدين 1160 3,000 / دائن 2111 3,000 — sourceType=inventory_entry
  const entries = await api("GET", "/api/journal-entries?limit=200");
  const allEntries = (entries.json.entries as { entryNo: number; sourceType: string; lines: { accountCode: string; debit: number; credit: number }[] }[]) || [];
  const recvEntry = allEntries.find((e) => e.sourceType === "inventory_entry" && e.lines.some((l) => l.accountCode === "1160" && l.debit > 0));
  const d1160 = recvEntry ? r3(recvEntry.lines.filter((l) => l.accountCode === "1160").reduce((s, l) => s + l.debit, 0)) : 0;
  const c2111 = recvEntry ? r3(recvEntry.lines.filter((l) => l.accountCode === "2111").reduce((s, l) => s + l.credit, 0)) : 0;
  report("قيد الاستلام 1160/2111 بقيمة 3,000", !!recvEntry && d1160 === 3000 && c2111 === 3000, `entryNo=${recvEntry?.entryNo} مدين1160=${d1160} دائن2111=${c2111}`);

  // 8) رصيد الصنف 6 — من /api/warehouses/balances
  const bal = await api("GET", `/api/warehouses/balances`);
  const rows = (bal.json.balances as { itemId: number; qty: number }[]) || [];
  const row = rows.find((r) => r.itemId === itemId);
  report("رصيد الصنف 6", !!row && r3(Number(row.qty)) === 6, `balance=${row?.qty ?? "غير موجود بالأرصدة"}`);

  // 9) نسبة الاستلام 60%
  const detail2 = await api("GET", `/api/purchase/orders/${poId}`);
  const order2 = detail2.json.order as { receivedAmount?: number; totalAmount?: number; receivedPct?: number } | undefined;
  const pct = order2?.receivedPct ?? (order2 && order2.totalAmount ? r3((Number(order2.receivedAmount) / Number(order2.totalAmount)) * 100) : null);
  report("نسبة الاستلام 60%", pct === 60, `receivedAmount=${order2?.receivedAmount} total=${order2?.totalAmount} pct=${pct}`);

  // 10) استلام 5 إضافية (فوق المتبقي 4) → رفض برسالة بالأرقام
  const over = await api("POST", `/api/purchase/orders/${poId}/receive`, {
    vdate: today,
    warehouseId,
    lines: [{ poItemId, qty: 5 }],
  });
  const overMsg = String((over.json as { error?: string }).error || "");
  report("استلام 5 إضافية مرفوض برسالة بالأرقام", over.status >= 400 && /\d/.test(overMsg), `status=${over.status} message="${overMsg.slice(0, 160)}"`);

  const pass = results.filter((r) => r.ok).length;
  console.log(`\n=== النتيجة: ${pass}/${results.length} ===`);
  if (pass !== results.length) process.exit(1);
}

main().catch((e) => {
  console.error("فشل السكربت:", e);
  process.exit(1);
});
