import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  getSessionUser,
  hasPermission,
  isSuperRole,
  unauthorized,
  forbidden,
  SessionUser,
} from "@/lib/auth";
import { currentCompanyId } from "@/lib/db";
import { enabledModuleCodes } from "@/lib/modules-server";
import { isEffectivelyEnabled } from "@/lib/feature-flags";
import { subscriptionGate } from "@/lib/saas-guard";
import { loadLocalCrmPilot, type CrmPilot } from "@/lib/permissions-v4-crm-pilot";

export { unauthorized, forbidden } from "@/lib/auth";

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export function ok<T>(data: T, status = 200) {
  return NextResponse.json(data as unknown as Record<string, unknown>, { status });
}

/** حارس المصادقة: يعيد المستخدم أو استجابة خطأ */
export async function authGuard(
  req: NextRequest,
  permKey?: string
): Promise<{ user: SessionUser; localCrmPilot?: CrmPilot } | { response: NextResponse }> {
  const user = await getSessionUser(req);
  if (!user) return { response: unauthorized() };
  // (إصلاح عطل M7) بوابة انتهاء الاشتراك: شركة منتهية/مجمّدة/ملغاة ترفض كل المسارات
  // برسالة عربية واضحة وكود 402 — والمطور (companyId 0) و«none» غير متأثرين
  if (user.companyId > 0) {
    const gate = await subscriptionGate(user.companyId);
    if (gate.blocked) {
      return {
        response: NextResponse.json(
          { error: gate.message, code: "SUBSCRIPTION_EXPIRED", subscriptionStatus: gate.status },
          { status: 402 }
        ),
      };
    }
  }
  if (permKey && !isSuperRole(user.role)) {
    const allowed = await hasPermission(user.id, user.role, permKey);
    if (!allowed) return { response: forbidden() };
  }
  // Match exact pilot surfaces. Old explicit denials are checked above and never overridden.
  const localCrmPilot = await loadLocalCrmPilot(user);
  const pilotGet = req.method === "GET";
  const path = req.nextUrl.pathname;
  const sessionMetadata = pilotGet && path === "/api/auth/me";
  const crmReadSurface = pilotGet && (path === "/api/opportunities" || path === "/api/opportunities/summary" || /^\/api\/opportunities\/[1-9]\d{0,9}$/.test(path));
  if (localCrmPilot && !sessionMetadata && (!localCrmPilot.allowed || !crmReadSurface)) {
    return { response: forbidden("هذا المسار غير متاح لحساب تجربة فرص البيع") };
  }
  return { user, localCrmPilot };
}

export async function adminGuard(req: NextRequest): Promise<{ user: SessionUser } | { response: NextResponse }> {
  const user = await getSessionUser(req);
  if (!user) return { response: unauthorized() };
  if (!isSuperRole(user.role)) return { response: forbidden("هذا الإجراء للمدير فقط") };
  return { user };
}

/**
 * حارس الموديول (خطة الأنشطة) — يمنع مسارات نشاطٍ لم تُفعّله الشركة برسالة عربية (403)،
 * ويسمح للمطور (companyId=0/بلا سياق) كما الشل. يُستدعى بعد authGuard في مسارات الموديولات.
 * الإيقاف = تجميد: المسارات ترفض الكتابة والقراءة معًا والبيانات باقية كاملة.
 */
export async function moduleGuard(
  companyId: number | null | undefined,
  code: string,
  label?: string
): Promise<NextResponse | null> {
  if (companyId == null || companyId <= 0) return null; // المطور بلا شركة — الكل
  const codes = await enabledModuleCodes(companyId);
  if (codes && codes.includes(code)) return null;
  return jsonError(`نشاط «${label || code}» غير مفعّل لهذه الشركة — التفعيل من لوحة المطور`, 403);
}

/** حالة المقاولات من جلسة الخادم التي تقرأ موديولات الشركة في كل طلب. */
export function contractingInactiveForCompany(user: SessionUser): boolean {
  return user.companyId > 0 && user.modules?.includes("contracting") !== true;
}

/** فواتير أوامر العمل التابعة للصيانة لها أهلية مستقلة عن المقاولات. */
export function contractHistoryReadOnly(user: SessionUser, contractId: number | null, maintenanceOwned = false): boolean {
  return contractId != null && contractingInactiveForCompany(user)
    && !(maintenanceOwned && user.modules?.includes("maintenance") === true);
}

/** لا تغيّر مستندات المقاولات بعد إيقاف النشاط. ضوابط القراءة تبقى مستقلة. */
export function contractHistoryWriteGuard(user: SessionUser, contractId: number | null, maintenanceOwned = false): NextResponse | null {
  return contractHistoryReadOnly(user, contractId, maintenanceOwned)
    ? forbidden("المقاولات غير مفعّلة لهذه الشركة. المستندات السابقة متاحة للقراءة فقط حسب الصلاحية.")
    : null;
}

/**
 * حارس المزايا (المرحلة 3/أ) — مطابقة المكتبي feature_service.enabled:
 * يعيد 403 برسالة عربية إن كانت الميزة معطّلة فعليًا (مع اعتمادياتها requires)
 * وnull إن كانت مفعّلة — يُستدعى بعد authGuard في المسار.
 */
export async function featureGuard(
  featureKey: string,
  message = "هذه الميزة معطّلة في النظام"
): Promise<NextResponse | null> {
  const rows = await db.featureFlag.findMany({ where: { key: featureKey } });
  const stored: Record<string, boolean> = {};
  for (const r of rows) stored[r.key] = r.enabled;
  if (isEffectivelyEnabled(featureKey, stored)) return null;
  return jsonError(message, 403);
}

/** قراءة حالة ميزة خادميًا (true افتراضيًا — كالمكتبي عند غياب الصف) */
export async function featureOn(featureKey: string): Promise<boolean> {
  const rows = await db.featureFlag.findMany({ where: { key: featureKey } });
  const stored: Record<string, boolean> = {};
  for (const r of rows) stored[r.key] = r.enabled;
  return isEffectivelyEnabled(featureKey, stored);
}

/** ترقيم ذري عبر number_sequences لكل شركة — داخل معاملة إن مُمرَّرت */
export async function nextNumber(prefix: string, width = 4, tx?: Prisma.TransactionClient): Promise<string> {
  const client = tx || db;
  const name = `voucher:${prefix}`;
  const companyId = await currentCompanyId();
  if (companyId == null) throw new Error("سياق الشركة مفقود للترقيم التسلسلي");
  const row = await client.numberSequence.upsert({
    where: { companyId_name: { companyId, name } },
    update: { lastNo: { increment: 1 } },
    create: { name, lastNo: 1 },
  });
  return `${prefix}-${String(row.lastNo).padStart(width, "0")}`;
}

export async function nextAddendumNumber(contractId: number, tx?: Prisma.TransactionClient): Promise<string> {
  const client = tx || db;
  const name = `addendum:contract:${contractId}`;
  const companyId = await currentCompanyId();
  if (companyId == null) throw new Error("سياق الشركة مفقود للترقيم التسلسلي");
  const row = await client.numberSequence.upsert({
    where: { companyId_name: { companyId, name } },
    update: { lastNo: { increment: 1 } },
    create: { name, lastNo: 1 },
  });
  return `ADD-${String(row.lastNo).padStart(3, "0")}`;
}

export async function nextClaimNumber(tx?: Prisma.TransactionClient): Promise<string> {
  return nextNumber("CLM", 4, tx);
}

/** تحقق تاريخ YYYY-MM-DD */
export function parseDay(value: unknown): string {
  const s = typeof value === "string" ? value.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const d = new Date(`${s}T00:00:00`);
  return isNaN(d.getTime()) ? "" : s;
}

export function todayStr(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** عتبة المقارنة المالية الموحدة 0.001 */
export const EPS = 0.001;
export function isZero(n: number | Prisma.Decimal) {
  return Math.abs(Number(n)) < EPS;
}

/** كتابة سطر تدقيق */
export async function audit(
  tx: Prisma.TransactionClient,
  data: {
    username: string;
    action: string;
    entityType: string;
    entityId?: number;
    entityName?: string;
    oldStatus?: string;
    newStatus?: string;
    reason?: string;
  }
) {
  await tx.auditLog.create({
    data: {
      username: data.username,
      action: data.action,
      entityType: data.entityType,
      entityId: data.entityId ?? 0,
      entityName: data.entityName ?? "",
      oldStatus: data.oldStatus ?? "",
      newStatus: data.newStatus ?? "",
      reason: data.reason ?? "",
    },
  });
}

/** تطبيع البحث العربي (مطابق لـ search_utils.py) */
export function normalizeArabic(s: string): string {
  return (s || "")
    .replace(/[\u064B-\u065F\u0670]/g, "") // التشكيل
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .trim()
    .toLowerCase();
}
