/**
 * اختبارات المرحلة 2 — الأمان والصلاحيات (برومبت مطابقة المكتبي V9.15.19):
 *   أ) حدّ محاولات الدخول: MAX_ATTEMPTS=3 (حرفيًا من ui/login.py) + قفل مؤقت + رسائل عربية.
 *   ب) افتراضيات الأدوار: السكرتير بندًا بندًا (أعلام secretary من PAGE_PERMS المكتبي)
 *      والمدير/المطور الكل — مع مواءمة موثقة للمفاتيح.
 * التشغيل: bun test tests/phase2-auth-security.test.ts
 */
import { describe, expect, test } from "bun:test";
import {
  MAX_ATTEMPTS,
  LOCK_MS,
  applyFailedAttempt,
  attemptKey,
  evaluateLock,
  clientIp,
} from "../src/lib/login-rate-limit-core";
import { PERMISSIONS, roleDefaultAllowed } from "../src/lib/permissions-catalog";

// ============================================================
// 1) حدّ المحاولات — سلوك المكتبي (3 محاولات) مع قفل مؤقت
// (M8-ج) النواة النقية بزمن اصطناعي — طبقة الجدول في login-rate-limit.ts
// ============================================================
describe("حدّ محاولات الدخول (المرحلة 2/أ)", () => {
  test("MAX_ATTEMPTS = 3 مطابق للمكتبي ui/login.py:19", () => {
    expect(MAX_ATTEMPTS).toBe(3);
  });

  test("المحاولتان الأوليان تُرجعان متبقيًا متناقصًا ثم الثالثة تقفل", () => {
    const now = 1_000_000;
    let rec = null;
    const a1 = applyFailedAttempt(rec, now);
    expect({ remaining: a1.remaining, lockedNow: a1.lockedNow }).toEqual({ remaining: 2, lockedNow: false });
    rec = a1.next;
    const a2 = applyFailedAttempt(rec, now + 1);
    expect({ remaining: a2.remaining, lockedNow: a2.lockedNow }).toEqual({ remaining: 1, lockedNow: false });
    rec = a2.next;
    const a3 = applyFailedAttempt(rec, now + 2);
    expect(a3.lockedNow).toBe(true);
    expect(a3.remaining).toBe(0);
    rec = a3.next;
    // القفل يمتد LOCK_MS من لحظة القفل
    expect(rec.lockedUntil).toBe(now + 2 + LOCK_MS);
  });

  test("بعد القفل: evaluateLock يرجع مقفولًا مع ثوانٍ متبقية", () => {
    const now = 2_000_000;
    let rec = null;
    for (let i = 0; i < MAX_ATTEMPTS; i++) rec = applyFailedAttempt(rec, now + i).next;
    const st = evaluateLock(rec, now + MAX_ATTEMPTS);
    expect(st.locked).toBe(true);
    expect(st.retryAfterSec).toBeGreaterThan(0);
    expect(st.retryAfterSec).toBeLessThanOrEqual(LOCK_MS / 1000);
  });

  test("انتهاء القفل ⇒ غير مقفول، وانتهاء النافذة ⇒ نافذة جديدة", () => {
    const now = 3_000_000;
    let rec = null;
    for (let i = 0; i < MAX_ATTEMPTS; i++) rec = applyFailedAttempt(rec, now + i).next;
    const lockUntil = now + (MAX_ATTEMPTS - 1) + LOCK_MS; // القفل من لحظة آخر محاولة
    // بعد القفل بكامل مدته: غير مقفول
    expect(evaluateLock(rec, lockUntil).locked).toBe(false);
    // محاولة بعد انتهاء القفل والنافذة ⇒ نافذة جديدة من أول محاولة
    const after = applyFailedAttempt(rec, lockUntil + 1);
    expect(after.reset).toBe(true);
    expect(after.next.count).toBe(1);
  });

  test("نجاح الدخول يصفر المحاولات (حذف السجل — محاكاة clearAttempts)", () => {
    const now = 4_000_000;
    let rec = null;
    rec = applyFailedAttempt(rec, now).next;
    rec = applyFailedAttempt(rec, now + 1).next;
    // clearAttempts = حذف السجل — المحاولة التالية نافذة جديدة
    rec = null;
    const again = applyFailedAttempt(rec, now + 2);
    expect({ remaining: again.remaining, lockedNow: again.lockedNow }).toEqual({ remaining: 2, lockedNow: false });
  });

  test("مفاتيح مختلفة (مستخدم/IP) معزولة عن بعضها — attemptKey", () => {
    expect(attemptKey("Tester", "9.9.9.9")).toBe("tester|9.9.9.9");
    expect(attemptKey("tester", "9.9.9.9")).not.toBe(attemptKey("tester", "8.8.8.8"));
    expect(attemptKey("tester-a", "9.9.9.9")).not.toBe(attemptKey("tester-b", "9.9.9.9"));
    // بلا ترويسات ⇒ unknown
    expect(clientIp({ headers: { get: () => null } })).toBe("unknown");
    // أول قيمة من x-forwarded-for
    expect(clientIp({ headers: { get: (n) => (n === "x-forwarded-for" ? "1.2.3.4, 5.6.7.8" : null) } })).toBe("1.2.3.4");
  });
});

// ============================================================
// 2) افتراضيات الأدوار — السكرتير بندًا بندًا كالمكتبي
// ============================================================
describe("افتراضيات الصلاحيات (المرحلة 2/ب/ج)", () => {
  test("المدير والمطور: الكل دائمًا (كالمكتبي role_perm_defaults)", () => {
    for (const p of PERMISSIONS) {
      expect(roleDefaultAllowed("admin", p.key)).toBe(true);
      expect(roleDefaultAllowed("developer", p.key)).toBe(true);
    }
  });

  test("السكرتير: الممنوعات المكتبية (secretary:false) من固定ة", () => {
    const denied = PERMISSIONS.filter((p) => !p.secretary).map((p) => p.key);
    // عيّنة من الممنوع على السكرتير كالمكتبي حرفيًا:
    for (const k of [
      "screen_gateway",
      "screen_clearing",
      "report_customers_balances",
      "report_customer_profitability",
      "report_cashflow",
      "report_journal",
      "action_cancel_voucher",
      "action_view_financial",
      "action_delete",
      "action_supervision_waive",
      "action_form_design",
      "action_change_status",
      "action_add_subcontractor",
    ]) {
      expect(denied).toContain(k);
      expect(roleDefaultAllowed("secretary", k)).toBe(false);
    }
  });

  test("السكرتير: المسموحات المكتبية (secretary:true) ثابتة", () => {
    for (const k of [
      "screen_customers",
      "screen_subcontractors",
      "screen_vouchers",
      "screen_visits",
      "screen_statement",
      "screen_reports",
      "screen_followup",
      "screen_settings",
      "screen_claims",
      "report_supervision_delays",
      "report_subcontractors",
      "report_contracts",
      "report_execution",
      "report_prospects",
      "action_add_voucher",
      "action_edit_voucher",
      "action_whatsapp",
      "action_print_statement",
    ]) {
      expect(roleDefaultAllowed("secretary", k)).toBe(true);
    }
  });

  test("مفتاح مجهول لا يُقيّد السكرتير (كالمصدر)", () => {
    expect(roleDefaultAllowed("secretary", "key_does_not_exist")).toBe(true);
  });

  test("كل مفاتيح الكتالوج تحمل علم secretary صريحًا (لا غموض)", () => {
    for (const p of PERMISSIONS) {
      expect(typeof p.secretary).toBe("boolean");
    }
  });

  test("المفاتيح الـ16 المطلوب إضافتها موجودة في الكتالوج", () => {
    const keys = new Set(PERMISSIONS.map((p) => p.key));
    for (const k of [
      "screen_statement",
      "screen_reports",
      "screen_followup",
      "screen_settings",
      "screen_claims",
      "screen_forms",
      "screen_receipts",
      "screen_payments",
      "report_customer_profitability",
      "action_print_statement",
      "action_view_financial",
      "action_whatsapp",
      "action_delete",
      "action_supervision_waive",
      "action_form_design",
      "action_change_status",
      "action_edit_voucher",
      "action_add_subcontractor",
    ]) {
      expect(keys.has(k)).toBe(true);
    }
  });
});
