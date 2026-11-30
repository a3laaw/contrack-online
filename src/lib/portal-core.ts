/**
 * portal-core.ts — النواة النقية لر5 «بوابة العميل — رابط الكشف المؤقت الآمن»
 * (docs/customer-portal-design.md §4): دوال خالصة للتوليد والهاش وحكم الصلاحية
 * وحدود النافذة — تُختبَر bun قبل أي ربط مسار أو واجهة (نمط consulting-v1/opportunities).
 */

import { createHash, randomBytes } from "crypto";
import {
  PORTAL_DEFAULT_DAYS,
  PORTAL_IP_FAIL_RATE_PER_HOUR,
  PORTAL_LINK_CHOICES,
  PORTAL_ACTIVE_STATUS,
  PORTAL_LINK_STATUSES,
  PORTAL_NO_PLAN_DUE_TITLE,
  PORTAL_RATE_WINDOW_MS,
  PORTAL_STATEMENT_EXCLUDED_STATUSES,
  PORTAL_TOKEN_RATE_PER_HOUR,
  type PortalLinkDays,
  type PortalLinkStatus,
  type PortalRejectReason,
} from "./portal-constants";

/** الصف الذي يكفي للحكم — يأتي من قاعدة البيانات (كائنات تاريخ Prisma أو نص ISO) */
export interface PortalTokenRow {
  tokenHash: string;
  customerId: number;
  expiresAt: Date | string;
  revokedAt: Date | string | null;
}

/* ==================== التوليد والهاش (د1) ==================== */

/** هاش SHA-256 hex حتمي — نفس الرمز يعطي نفس الهاش دائمًا */
export function hashPortalToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** توليد رمز جديد: 256-bit عشوائي → base64url (43 محرفًا) + هاشه (د1) */
export function generatePortalToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashPortalToken(token) };
}

/* ==================== الصلاحية (د2/د3) ==================== */

/** موضع التاريخ إلى وقت مقارنة — يقبل كائن Date أو نص ISO (متسامح مع القاعدة) */
function asTime(value: Date | string | null): number | null {
  if (value == null) return null;
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

/**
 * حكم صف الرمز — السبب الدقيق داخلي (للسجل) والطرف العام يرفض عامًا (د4).
 * ترتيب الفحص: مبطول قبل منتهٍ (الإبطال اليدوي فوري مهما كانت الصلاحية).
 */
export function validatePortalToken(
  row: PortalTokenRow | null,
  now: Date = new Date()
): { ok: true } | { ok: false; reason: PortalRejectReason } {
  if (!row) return { ok: false, reason: "not_found" };
  const revoked = asTime(row.revokedAt);
  if (revoked != null && revoked <= now.getTime()) return { ok: false, reason: "revoked" };
  const expires = asTime(row.expiresAt);
  if (expires == null || expires <= now.getTime()) return { ok: false, reason: "expired" };
  return { ok: true };
}

/** تاريخ الانتهاء من المدة المختارة (د2) — خادمي بلا cron */
export function portalLinkExpiry(days: PortalLinkDays = PORTAL_DEFAULT_DAYS, from: Date = new Date()): Date {
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}

/** شارة الحالة بالقائمة (د3) — نفس ترتيب الحكم أعلاه */
export function portalLinkStatus(
  row: Pick<PortalTokenRow, "expiresAt" | "revokedAt">,
  now: Date = new Date()
): PortalLinkStatus {
  const v = validatePortalToken({ ...row, tokenHash: "", customerId: 0 }, now);
  return v.ok ? "نشط" : v.reason === "revoked" ? "مبطول" : "منتهي";
}

/* ==================== حد الطلبات (د6) ==================== */

/** فحص نافذة نقّي — عداد النافذة لم يتجاوز الحد؟ */
export function checkRateWindow(count: number, limit: number): boolean {
  return count < limit;
}

/**
 * نوافذ الطلبات في الذاكرة المحلية (د6) — فئة نقية قابلة للاختبار كاملًا:
 * عدّاد انزلاقي لكل مفتاح (هاش الرمز أو IP) بنافذة ساعة، وتنظيف صحي للذاكرة
 * عند تجاوز السعة. على dev يعاد بناء الوحدة لكل طلب (تشتيت معطّل مؤقتًا)،
 * وعلى إنتاج lambda تحفظ الذاكرة بين الطلبات — والدفاع الفعلي إنتروبيا الرمز.
 */
export class RateWindowStore {
  private map = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly cap = 10_000
  ) {}

  /** عدد الطلبات الحية للنافذة — ينظف المفاتيح الميتة أثناء العدّ */
  count(key: string, now: number): number {
    const fresh = (this.map.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (fresh.length === 0) this.map.delete(key);
    else this.map.set(key, fresh);
    return fresh.length;
  }

  /** تسجيل طلب جديد — مع تنظيف صحي عند تجاوز السعة */
  push(key: string, now: number): void {
    if (this.map.size > this.cap) {
      for (const [k, v] of this.map) {
        const fresh = v.filter((t) => now - t < this.windowMs);
        if (fresh.length === 0) this.map.delete(k);
        else this.map.set(k, fresh);
      }
      if (this.map.size > this.cap) this.map.clear();
    }
    this.map.set(key, [...(this.map.get(key) ?? []), now]);
  }

  /** هل تجاوز المفتاح حده؟ (نمط المسار: count ثم push عند القرار) */
  exceeds(key: string, now: number): boolean {
    return !checkRateWindow(this.count(key, now), this.limit);
  }
}

/** ثوابت السياسة للتصدير (تستعملها المسارات) — د6 */
export const PORTAL_RATE_LIMITS = {
  tokenPerHour: PORTAL_TOKEN_RATE_PER_HOUR,
  ipFailPerHour: PORTAL_IP_FAIL_RATE_PER_HOUR,
  windowMs: PORTAL_RATE_WINDOW_MS,
} as const;

/* ==================== الروابط (د8) ==================== */

/** بناء رابط الكشف العام من أصل الطلب — يُعرض مرة واحدة عند الإنشاء (د1) */
export function portalStatementUrl(origin: string, token: string): string {
  return `${origin}/api/portal/statement/${encodeURIComponent(token)}`;
}

/** طول الرمز المتوقع — فحص سريع قبل الهاش (base64url لـ32 بايت = 43 محرفًا) */
export const PORTAL_TOKEN_LENGTH = 43;

/** عدد المدد المعتمدة في الحوار — فحص اتساق القوائم */
export const PORTAL_CHOICES_COUNT = PORTAL_LINK_CHOICES.length;
export const PORTAL_STATUS_COUNT = PORTAL_LINK_STATUSES.length;

/* ==================== المرحلة ب — ملخص صفحة بوابة العميل (§9) ==================== */

import { EPS, isDueNowLine, r3 } from "./contrack-core";

/** سطر خطة دفعات كما تعيده نواة الحساب القائمة (بنيوي — بلا استيراد خادمي) */
export interface PortalDueLineLike {
  title: string;
  dueDate: string;
  amountN: number;
  remaining: number;
  state: string;
  daysDiff: number;
  stateLabel: string;
}

/** عقد كما تعيده loadContractsFinance (بنيوي — الحقول المستهلكة حصرًا) */
export interface PortalContractLike {
  contractNumber: string;
  contractName: string;
  status: string;
  current: number;
  dueNow: number;
  hasPlan: boolean;
  planLines: PortalDueLineLike[];
}

/** آخر دفعة — من استعلام المسار (سند قبض ساري أحدث بنطاق الكشف) */
export interface PortalLastPayment {
  date: string;
  amount: number;
  voucherNumber: string;
}

export interface PortalDueRow {
  contractNumber: string;
  contractName: string;
  title: string;
  dueDate: string;
  amount: number;
  remaining: number;
  stateLabel: string;
  overdue: boolean;
}

export interface PortalSummary {
  activeValue: number;
  activeCount: number;
  dueTotal: number;
  dues: PortalDueRow[];
  lastPayment: PortalLastPayment | null;
}

/**
 * ملخص صفحة البوابة (§9.1) — اشتقاق خالص فوق حقول المحرك الجاهزة:
 * النطاق خارج الملغى/المسودة (نطاق الكشف PDF ذاته) · «قيمة العقود النشطة» = Σ
 * current للحالة «نشط» حرفيًا · «المستحق غير المسدد» = Σ dueNow للمحرك (لا إعادة
 * حساب — مصدر واحد) · الجدول تفصيل المؤشر: أسطر الخطة بمرشح dueNowStrict القائم
 * ذاته + لكل عقد بلا خطة له متبقٍ سطر مجمّع واحد — فالهوية Σ متبقي الأسطر =
 * المؤشر محفوظة (r3). القادمة غير المستحقة لا تظهر — المؤشر لا يكذب.
 */
export function derivePortalSummary(
  contracts: PortalContractLike[],
  today: string,
  lastPayment: PortalLastPayment | null = null
): PortalSummary {
  const scope = contracts.filter(
    (c) => !(PORTAL_STATEMENT_EXCLUDED_STATUSES as readonly string[]).includes(c.status)
  );
  const active = scope.filter((c) => c.status === PORTAL_ACTIVE_STATUS);

  const dueTotal = r3(scope.reduce((s, c) => s + c.dueNow, 0));

  const dues: PortalDueRow[] = [];
  for (const c of scope) {
    if (c.hasPlan) {
      // مسند isDueNowLine القائم (dueNowStrict يستعمله ذاته) — الجدول تفصيل المؤشر لا حساب موازٍ (§9.1-3)
      const dueLines = c.planLines.filter(isDueNowLine);
      for (const l of dueLines) {
        dues.push({
          contractNumber: c.contractNumber,
          contractName: c.contractName,
          title: l.title,
          dueDate: l.dueDate,
          amount: r3(l.amountN),
          remaining: r3(l.remaining),
          stateLabel: l.stateLabel,
          overdue: l.dueDate !== "" && l.dueDate < today,
        });
      }
    } else if (c.dueNow > EPS) {
      // هوية تقرير المستحقات القائم: بلا خطة ⇒ المتبقي كاملًا سطرًا مجمّعًا واحدًا
      dues.push({
        contractNumber: c.contractNumber,
        contractName: c.contractName,
        title: PORTAL_NO_PLAN_DUE_TITLE,
        dueDate: "",
        amount: r3(c.dueNow),
        remaining: r3(c.dueNow),
        stateLabel: "مستحقة",
        overdue: false,
      });
    }
  }
  dues.sort((a, b) => {
    if (a.dueDate !== b.dueDate) {
      if (a.dueDate === "") return 1; // السطر المجمّع بلا تاريخ آخرًا
      if (b.dueDate === "") return -1;
      return a.dueDate < b.dueDate ? -1 : 1;
    }
    return a.contractNumber < b.contractNumber ? -1 : a.contractNumber > b.contractNumber ? 1 : 0;
  });

  return {
    activeValue: r3(active.reduce((s, c) => s + c.current, 0)),
    activeCount: active.length,
    dueTotal,
    dues,
    lastPayment: lastPayment
      ? {
          date: lastPayment.date,
          amount: r3(Number(lastPayment.amount) || 0),
          voucherNumber: lastPayment.voucherNumber,
        }
      : null,
  };
}
