/**
 * e-sign-core.ts — النواة النقية لر6-أ «التوقيع الإلكتروني للعقود»
 * (docs/e-signature-design.md §1 — أمر المالك «ابدا» على الحصر المنتهي بالمرشحة
 * الأولى القابلة وفق الترتيب الكلي — السابقة الموثقة السادسة):
 *
 * د1 — الرمز الصريح لا يُخزن إطلاقًا — هاش SHA-256 حصرًا (إعادة استعمال
 *      hashPortalToken/generatePortalToken من portal-core — النمط الموثق).
 * د2 — الصلاحية حكم خادمي عند كل طلب — بلا cron ولا تحويل صامت.
 * د3 — «الأحدث يحكم»: الحالة تُشتق من أحدث سجل توقيع للعقد حصرًا — السوابق
 *      أثر تاريخي يبقى بلا إبطال ولا superseded (سجل لا حالة — G9).
 * د5 — التوقيع أثر موثق حصرًا — صفر انقلابات حالة العقد.
 * د6 — قرار المزود SIGN_PROVIDER ثابت معلن قابل للتبديل بسطر (نمط قراري ق2).
 * د7 — الجدول عام للعقد والعروض كليهما — كلاهما Contract.
 * د8 — سبب الرفض/ملاحظة القبول بعد تريم بحد 300 حرفًا.
 *
 * كلها دوال خالصة تُختبَر bun قبل أي ربط مسار أو واجهة (نمط ر5/م1/ق2/ق3).
 */

import {
  generatePortalToken,
  hashPortalToken,
} from "./portal-core";

/* ==================== الثوابت المعلنة (د6 — قائمة مغلقة صفر enums) ==================== */

/** قائمة حالة سجل التوقيع — مغلقة بالثوابت حصرًا */
export const SIGNATURE_STATUSES = ["pending", "signed", "rejected"] as const;
export type SignatureStatus = (typeof SIGNATURE_STATUSES)[number];

/** قرار العميل على الصفحة العامة — قائمة مغلقة */
export const SIGNATURE_DECISIONS = ["approve", "reject"] as const;
export type SignatureDecision = (typeof SIGNATURE_DECISIONS)[number];

/** خيارات صلاحية الرابط بالأيام — الافتراض 14 (البطاقة §1) */
export const SIGNATURE_VALIDITY_CHOICES = [7, 14, 30] as const;
export type SignatureValidityDays = (typeof SIGNATURE_VALIDITY_CHOICES)[number];
export const SIGNATURE_DEFAULT_DAYS: SignatureValidityDays = 14;

/** قرار المزود — ثابت معلن قابل للتبديل بسطر (د6 — نمط LABOR_DAY_DIVISOR). المزود
 * الخارجي (DocuSign/Zoho) بناء محوّل عند قرار المالك دون لمس هذه النواة ولا المسارات. */
export const SIGN_PROVIDER = "internal" as const;

/** حد سبب الرفض/ملاحظة القبول بعد التريم (د8) */
export const SIGNATURE_NOTE_MAX = 300;

/** حد الوصف المعروض بالصفحة العامة (البطاقة §1 — الحد الأدنى للقرار التوقيعي) */
export const SIGNATURE_VIEW_DESC_MAX = 800;

/* ==================== صف الحكم ==================== */

/** الصف الذي يكفي للحكم — يأتي من قاعدة البيانات (كائنات تاريخ Prisma أو نص ISO) */
export interface SignatureRow {
  status: string;
  sentAt: Date | string;
  expiresAt: Date | string;
  decidedAt: Date | string | null;
}

/* ==================== التوليد والهاش (د1 — إعادة استعمال نمط ر5 حرفيًا) ==================== */

/** هاش SHA-256 hex حتمي — نفس الرمز يعطي نفس الهاش دائمًا */
export function hashSignatureToken(token: string): string {
  return hashPortalToken(token);
}

/** توليد رمز جديد: 256-bit عشوائي base64url (43 محرفًا) + هاشه — الرمز مرة واحدة حواريًا */
export function generateSignatureToken(): { token: string; tokenHash: string } {
  return generatePortalToken();
}

/* ==================== الصلاحية (د2) ==================== */

/** صلاحية الرابط من لحظة الإرسال — خيارات 7/14/30 والافتراض 14 */
export function signatureExpiry(
  days: SignatureValidityDays = SIGNATURE_DEFAULT_DAYS,
  from: Date = new Date(),
): Date {
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}

/** صلاحية مسموحة: من خيارات القائمة المعلنة حصرًا — وإلا الافتراض (دفاع حارس الشكل) */
export function coerceValidityDays(raw: unknown): SignatureValidityDays {
  return SIGNATURE_VALIDITY_CHOICES.includes(raw as SignatureValidityDays)
    ? (raw as SignatureValidityDays)
    : SIGNATURE_DEFAULT_DAYS;
}

/* ==================== الحالة المشتقة «الأحدث يحكم» (د3) ==================== */

/** الحالة المشتقة للشارة — من أحدث سجل حصرًا */
export type SignatureState =
  | "none" // بلا سجل إرسال — لا شارة (صفر تشويش)
  | "awaiting" // بانتظار التوقيع — pending ساري
  | "expired" // pending انتهت صلاحيته — القرار المستحيل حتى إعادة الإرسال
  | "signed" // قرار نهائي
  | "rejected"; // قرار نهائي

/** الحكم الخادمي على أحدث سجل — د2: منتهي الصلاحية pending لا يقبل قرارًا مهما كان */
export function deriveSignatureState(latest: SignatureRow | null, now: Date): SignatureState {
  if (!latest) return "none";
  if (latest.status === "signed") return "signed";
  if (latest.status === "rejected") return "rejected";
  // pending حصرًا هنا — الحكم بالصلاحية خادمي عند كل طلب (د2)
  const expires = new Date(latest.expiresAt);
  return expires.getTime() > now.getTime() ? "awaiting" : "expired";
}

/** هل يقبل هذا السجل قرارًا الآن؟ pending ساري حصرًا — لا قرار ثانٍ لنفس الرمز */
export function canDecide(row: SignatureRow, now: Date): boolean {
  if (row.status !== "pending") return false;
  return new Date(row.expiresAt).getTime() > now.getTime();
}

/* ==================== نص القرار (د8) ==================== */

/** تريم + حد 300 حرفًا — الملاحظة الفارغة قبولًا مسموحة، سبب الرفض إلزامي بالمسار */
export function sanitizeNote(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  return s.length > SIGNATURE_NOTE_MAX ? s.slice(0, SIGNATURE_NOTE_MAX) : s;
}

/** قرار صالح: قائمة مغلقة حصرًا — والرفض بلا سبب مرفوض هنا (الحاكم النقي) */
export function validateDecision(
  decision: unknown,
  note: unknown,
): { ok: true; decision: SignatureDecision; note: string } | { ok: false; reason: "decision" | "note" } {
  const d = typeof decision === "string" ? decision : "";
  if (!SIGNATURE_DECISIONS.includes(d as SignatureDecision)) return { ok: false, reason: "decision" };
  const clean = sanitizeNote(note);
  if (d === "reject" && !clean) return { ok: false, reason: "note" };
  return { ok: true, decision: d as SignatureDecision, note: clean };
}

/* ==================== العرض العام الآمن (البطاقة §1 — الحد الأدنى للقرار) ==================== */

/** ما يكفي من العقد للصفحة العامة — الحقول المعلنة حصرًا (بلا مبالغ تفصيلية ولا بنود) */
export interface ContractPublicView {
  contractNumber: string;
  contractName: string;
  customerName: string;
  contractType: string;
  amount: string;
  description: string;
  contractDate: string;
  startDate: string;
  endDate: string;
}

/** تنسيق Decimal/Arial إلى نص — الصفحة العامة نصوص حصرًا */
function moneyText(raw: unknown): string {
  if (raw === null || raw === undefined || raw === "") return "0";
  return String(raw);
}

/** تاريخ نصي بلا تحويل مناطق — سلاسل العقد القائمة تمر كما هي والكائن يُنسّق خادميًا */
function dateText(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return "";
}

/** العرض الآمن للصفحة العامة — الوصف مقتطع 800 (د8 للحد التوقيعي) — بلا أي حقل غير معلن */
export function signViewForPublic(
  contract: {
    contractNumber: string;
    contractName: string;
    customer?: { name?: string | null } | null;
    contractType: string;
    amount: unknown;
    description: string;
    contractDate: string;
    startDate: string;
    endDate: string;
  },
): ContractPublicView {
  const desc = (contract.description || "").trim();
  return {
    contractNumber: contract.contractNumber,
    contractName: contract.contractName,
    customerName: contract.customer?.name || "",
    contractType: contract.contractType,
    amount: moneyText(contract.amount),
    description: desc.length > SIGNATURE_VIEW_DESC_MAX ? desc.slice(0, SIGNATURE_VIEW_DESC_MAX) : desc,
    contractDate: dateText(contract.contractDate),
    startDate: dateText(contract.startDate),
    endDate: dateText(contract.endDate),
  };
}

/* ==================== أحداث ContractEvent الحرفية (د5) ==================== */

/** نص حدث الإرسال — بالحرف الموثق */
export function signatureSentEvent(sentBy: string, days: SignatureValidityDays): string {
  return `أرسل للتوقيع الإلكتروني — بواسطة ${sentBy} — صلاحية ${days} يومًا`;
}

/** نص حدث القبول — بالحرف الموثق */
export function signatureApprovedEvent(ip: string, note: string): string {
  const extra = note ? ` — ملاحظة: ${note}` : "";
  return `وقّع العقد إلكترونيًا (موافقة العميل) — IP: ${ip}${extra}`;
}

/** نص حدث الرفض — بالحرف الموثق */
export function signatureRejectedEvent(ip: string, reason: string): string {
  return `رفض العميل توقيع العقد إلكترونيًا — السبب: ${reason} — IP: ${ip}`;
}

/* ==================== الرابط ==================== */

/** رابط الصفحة العامة — بنمط portalStatementUrl حرفيًا */
export function signatureUrl(origin: string, token: string): string {
  return `${origin}/sign/${token}`;
}
