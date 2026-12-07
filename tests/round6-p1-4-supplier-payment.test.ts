/**
 * جولة 6 — P1-4: سند صرف لمورد — بلا حساب مصروف، الطرف المدين مثبت 2111،
 * وحد السداد = رصيد المورد مع تحذير الزيادة كدفعة مقدمة (نمط overpay 422).
 * الدليل الحي: POST /api/vouchers {vtype:payment, partyType:supplier, partyId:2,
 * amount:100} كان يرفض 400 «حساب المصروف مطلوب لسند الصرف…» رغم أن محرك الترحيل
 * يثبت مدين المورد على 2111 تلقائيًا (جولة 4 P0-2).
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { supplierOverpayDecision } from "@/lib/purchase-core";

describe("P1-4 — قرار تجاوز رصيد المورد", () => {
  test("سداد ضمن الرصيد: مقبول مباشرة", () => {
    const d = supplierOverpayDecision(100, 150, false);
    expect(d.ok).toBe(true);
  });

  test("سداد بالرصيد تمامًا: مقبول", () => {
    expect(supplierOverpayDecision(150, 150, false).ok).toBe(true);
  });

  test("تجاوز الرصيد: 422 برسالة بالأرقام وعلم overpay والرصيد", () => {
    const d = supplierOverpayDecision(200, 150, false);
    expect(d.ok).toBe(false);
    if (!d.ok) {
      expect(d.status).toBe(422);
      expect(d.extra.overpay).toBe(true);
      expect(d.extra.remaining).toBe(150);
      expect(d.error).toContain("دفعة مقدمة");
      expect(d.error).toContain("150");
    }
  });

  test("allowOverpay بعد التأكيد: مقبول", () => {
    expect(supplierOverpayDecision(200, 150, true).ok).toBe(true);
  });

  test("مورد بلا رصيد: أي صرف تحذير دفعة مقدمة", () => {
    const d = supplierOverpayDecision(50, 0, false);
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.extra.remaining).toBe(0);
  });

  test("رصيد سالب (دفعة مقدمة قائمة على المورد): يُعامل صفرًا للحد", () => {
    // رصيد سالب = المورد مدين لنا (دفعة مقدمة سابقة) — الحد لا يقل عن صفر
    const d = supplierOverpayDecision(50, -100, false);
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.extra.remaining).toBe(0);
  });
});

describe("P1-4 — عقد مسار المورد في prepareVoucher (فحص المصدر)", () => {
  const ROOT = join(import.meta.dir, "..");
  const src = readFileSync(join(ROOT, "src/lib/voucher-server.ts"), "utf8");

  test("فرع المورد يسبق بوابة حساب المصروف — لا مطالبة بحساب مصروف للمورد", () => {
    const supplierIdx = src.indexOf("base.partyType === \"supplier\"");
    const gateIdx = src.indexOf("حساب المصروف مطلوب لسند الصرف");
    expect(supplierIdx).toBeGreaterThan(-1);
    expect(gateIdx).toBeGreaterThan(-1);
    expect(supplierIdx).toBeLessThan(gateIdx);
  });

  test("مسار المورد يحسم supplierId من partyId أيضًا ويقيد بالسقف", () => {
    expect(src).toContain("const supId = base.supplierId || base.partyId || 0");
    expect(src).toContain("supplierOverpayDecision(amount, balance, Boolean(input.allowOverpay))");
  });

  test("محرك الترحيل يثبت مدين المورد على 2111 (من الجولة 4 — يظل ساريًا)", () => {
    expect(src).toContain('base.partyType === "supplier"');
    const rules = readFileSync(join(ROOT, "src/lib/posting-rules-server.ts"), "utf8");
    expect(rules).toContain('v.vtype === "payment" && v.partyType === "supplier"');
    expect(rules).toContain('const sup = chart.find((c) => c.code === "2111")');
  });
});
