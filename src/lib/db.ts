// ============================================================
// db.ts — عميل Prisma محمي بسياق الشركة (SaaS — Task 85)
// ------------------------------------------------------------
// الفكرة: كل الجداول التشغيلية تحمل company_id، وهذا الملف يصدّر
// `db` كغلاف (Proxy) فوق PrismaClient يحقن/يفرض company_id آليًا:
//   - القراءة (findMany/findFirst/count/aggregate/groupBy): دمج where.companyId
//   - findUnique/findUniqueOrThrow: توسيع حيث-الفريد إلى findFirst محصور
//   - create/createMany: حقن data.companyId (يطمس أي قيمة واردة)
//   - update/delete/upsert: تحقق ملكية مسبق (بالـ id) أو حقن المفتاح المركّب
//   - $transaction: يمرر معاملة ملّافة بنفس الحجب (tx.client آمنة تلقائيًا)
// مصدر السياق: توكن الجلسة (userId.companyId.timestamp.hmac) من كوكي
// ctrk_session — موقّع HMAC فلا يمكن تزويره. أو forCompany(id) للسياقات
// النظامية (بذر البيانات عند الدخول).
// الجداول العامة (User/UserPermission/FeatureFlag/AuditLog/PurgeAudit/
// AppNotification/DismissedAlert/Company) تمر بلا حجب.
// ============================================================
import { PrismaClient } from "@prisma/client";
import { cookies } from "next/headers";
import { parseToken, SESSION_COOKIE } from "@/lib/session-token";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

const base: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['query'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = base

// الجداول التشغيلية الخاضعة لفصل الشركات (57 نموذجًا)
const TENANT_MODELS = new Set<string>([
  "transactionParticipant", "stageMove", "numberSequence", "customer", "contract",
  "contractStage", "boqItem", "paymentPlanItem", "voucher", "project",
  // جولة 12 — 12-1 دورة حياة الشيك: صف لكل سند بطريقة «شيك» — فصل الشركات من اليوم الأول (درس T111)
  "cheque",
  // جولة S2 — مخزن الإعدادات الموحد (مقترح — الجدول يُنشأ بملف prisma/migrations-proposed/
  // عند موافقة المالك): قيم company_settings وسجل التدقيق — فصل الشركات من اليوم الأول (درس T111)
  "companySetting", "settingsAudit",
  // NOVA 5 — التنفيذ الميداني (docs/field-execution-design.md): سجلات الكميات الميدانية — FK عقود وبنود كميات
  "fieldExecution",
  // ب1 — البرنامج الزمني CPM (docs/schedule-import-design.md §2): دفعات الاستيراد والأنشطة — بنفس قاعدة درس T111
  "scheduleImport", "scheduleActivity",
  "quotation", "quotationItem", "voucherPaymentLink", "addendum", "addendumItem",
  "claim", "subcontractor", "subContract", "subContractItem", "subPaymentPlanItem",
  "subPaymentSource",
  // المرحلة (أ) — مستخلصات الباطن SubIPC (docs/retention-subipc-advance-design.md §3) — بنفس قاعدة درس T111
  "subCertificate", "subCertificateLine", "contractType", "typePaymentTemplate", "typePaymentStage", "typeBundleComponent",
  "contractComponent", "entityBackup", "workflowStage", "contractScope", "setting",
  "paymentMethod", "contractGroup", "contractGroupItem", "invoice",
  // Task 107 — بنود الفواتير وروابط سدادها (فصل الشركات من اليوم الأول)
  "invoiceItem", "invoicePaymentLink",
  "employee", "task", "visitStaff", "visit", "comment",
  "contractAttachment", "gatewayProfile", "gatewayOp", "bankLine", "otherCompanyTransfer",
  "transferOpAlloc", "otherCompanyOpening", "gatewayFeeVoucher", "matchAlias", "journalEntry",
  "contractEvent", "formCategory", "formTemplate", "formField", "formDocument",
  "stageNote", "txMessage",
  // Task 102 — المحاسبة الكاملة: دليل الحسابات لكل شركة
  "account",
  // جولة 5 — P0-3: قواعد الترحيل لكل شركة (كانت خارج الحجب فتقرأ ensurePostingRules
  // صفوف كل الشركات وتُصلح صفوف شركة أخرى — درس T111 بنفس القاعدة)
  "postingRule",
  // Task 104 — نواة القيد المزدوج: الأستاذ العام والفترات المالية
  "journalLine", "fiscalYear", "fiscalPeriod",
  // Task 109 — سجل الإقفالات السنوية الموثق
  "fiscalClosing",
  // Task 111 — إقرارات الزكاة/الضريبة (فصل الشركات إلزامي — الحجب يمنع قراءة إقرارات شركة أخرى)
  "taxDeclaration",
  // Task 113 — التسوية البنكية: خرائط الكشوف وإقفالاتها لكل شركة
  "bankMap", "bankRecon",
  // الاستشارات الهندسية (موديول consulting — خطة الأنشطة): الفريق والإسنادات والساعات والإجازات
  // المشاريع الاستشارية المستقلة (قرار المالك docs/consulting-projects-design.md) — فصل الشركات إلزامي
  "engineer", "engineerAssignment", "engineerTimesheet", "engineerLeave", "consultingProject",
  // NOVA 4 — رادار المواعيد: حجز الخانات الزمنية للمهندسين (فصل الشركات بنفس قاعدة الاستشارات)
  "engineerAppointment",
  // HR-1 — الموارد البشرية (الموظف الموحد + الحضور + الإجازات + المسير): فصل الشركات إلزامي منذ اليوم الأول (درس T111)
  // HR-2 — الأذونات ونهاية الخدمة: بنفس القاعدة بنفس الـcommit
  "employeeAttendance", "employeeLeave", "payrollBatch", "payrollRecord",
  "employeePermission", "employeeTermination",
  // HR-3 — الأطقم والتكليفات وتخصيص العمالة وتدقيق الملف: بنفس القاعدة بنفس الـcommit (درس T111)
  "employeeAuditLog", "workTeam", "workTeamMember", "employeeAssignment", "laborAllocation",
  // المخازن (docs/warehouses-design.md §3): المستودعات والأصناف وأذون الحركة الأربعة — بنفس القاعدة بنفس الـcommit (درس T111)
  "warehouse", "stockItem", "stockDoc", "stockDocLine",
  // الصيانة والتشغيل (docs/maintenance-design.md §3): الخطة والأحداث وأوامر العمل — بنفس القاعدة بنفس الـcommit (درس T111)
  // بالترتيب الطوبولوجي: maintenancePlan (بعد contract) ⇐ maintenanceOccurrence ⇐ workOrder (بعد invoice/stockDoc/visitStaff لارتباطاته)
  "maintenancePlan", "maintenanceOccurrence", "workOrder",
  // الاستشارات — مراجعات المخططات (docs/revisions-ipc-design.md §1): بعد contract/engineer لارتباطاته
  "consultingRevision",
  // القوائم المرجعية (الجلسة 11): الأوزان/المناطق/الوظائف/الأقسام/الإدارات والمخصصة — فصل الشركات من اليوم الأول
  "refList", "refItem", "refItemStage",
  // ربط القوائم المرجعية مع الدفعات: بنود القوائم على سطور خطة الدفعات — فصل الشركات بنفس القاعدة (درس T111)
  "refItemPayment",
  // ر3 — فرص البيع (docs/opportunities-design.md): جدول واحد بخط أنابيب مغلق — فصل الشركات بنفس القاعدة (درس T111)
  "opportunity",
  // ر4 — الموردون وأوامر الشراء (docs/purchase-design.md): الرأس ثم بنوده — بنفس القاعدة بنفس الـcommit (درس T111)
  "supplier", "purchaseOrder", "purchaseOrderItem",
  // جولة 10 R10-1 — طلبات الشراء وأسطرها: فصل الشركات من اليوم الأول (درس T111)
  "purchaseRequest", "purchaseRequestItem",
  // جولة 10 R10-2 — طلبات عروض الأسعار وأسطرها: بنفس القاعدة بنفس الـcommit (درس T111)
  "purchaseRfq", "purchaseRfqQuote",
  // ر5 — بوابة العميل (docs/customer-portal-design.md): رموز الكشف المؤقتة — فصل الشركات بنفس القاعدة (درس T111)
  "customerPortalToken",
  // تصحيح الجلسة 11: وثائق BOQ المستقلة (كوميت المرحلة أ) حملت company_id في المخطط
  // لكنها فاتتها قائمة الحجب — والمسارات تعتمد على الغلاف (findMany بلا where.companyId)
  // ⇒ تسريب بين الشركات على نمط درس T111 — تسجيلهما إلزامي
  "boqDoc", "boqDocItem",
]);

interface Ctx { companyId: number }

/**
 * قراءة سياق الشركة وقت الاستعلام:
 * - fixedId: شركة مقفلة داخل غلاف forCompany() (بذر/نظام) — آمن للتزامن (بلا حالة عامة)
 * - وإلا: توكن الجلسة من كوكي ctrk_session (موقّع HMAC)
 */
async function resolveCtx(fixedId: number | null): Promise<Ctx> {
  if (fixedId != null) return { companyId: fixedId };
  const c = await currentCompanyId();
  if (c == null) throw new Error("سياق الشركة مفقود — استدعاء جدول تشغيلي بلا جلسة ولا forCompany()");
  return { companyId: c };
}

/** معرّف الشركة الحالي من الجلسة (Bearer ثم كوكي — مطابق لأولوية getSessionUser) — أو null خارج الطلب */
export async function currentCompanyId(): Promise<number | null> {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    const auth = h.get("authorization") || "";
    if (auth.startsWith("Bearer ")) {
      const p = parseToken(auth.slice(7).trim());
      if (p) return p.companyId;
    }
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;
    if (!token) return null;
    const p = parseToken(token);
    return p ? p.companyId : null;
  } catch {
    return null;
  }
}

/** دمج where القراءة مع companyId (AND) */
function mergeWhere(where: unknown, ctx: Ctx): Record<string, unknown> {
  return { AND: [(where as object) ?? {}, { companyId: ctx.companyId }] };
}

/** توسيع حيث-الفريد (id / مركّب companyId_x / مركّب عام) إلى where عادي محصور بالشركة */
function flattenUnique(w: Record<string, unknown> | undefined, ctx: Ctx): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(w ?? {})) {
    if (k === "id") {
      out.id = v;
      out.companyId = ctx.companyId;
    } else if (k === "companyId") {
      out.companyId = ctx.companyId; // فرض السياق (Setting PK)
    } else if (typeof k === "string" && k.includes("_") && v && typeof v === "object") {
      // مفتاح الفريد المركّب (companyId_x أو عام كـ visitDate_hourSlot_staffId — د1):
      // يُفك إلى حقوله ويحصور بالشركة — findFirst لا يقبل مفاتيح الفريد المركّب أصلًا
      Object.assign(out, v as object);
      out.companyId = ctx.companyId;
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** حقن companyId داخل حيث-الفريد (لتحديث/حذف/upsert بالمفتاح المركّب) */
function injectCompound(w: Record<string, unknown>, ctx: Ctx): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(w ?? {})) {
    if (k === "companyId" || (typeof k === "string" && k.startsWith("companyId_"))) {
      out[k] = { ...(v as object), companyId: ctx.companyId };
    } else {
      out[k] = v;
    }
  }
  return out;
}

function notFound(modelName = "السجل", id: number | null = null): Error {
  // (إصلاح م2/4 — الجلسة 42) رسالة مفصلة تسمي نوع السجل ورقمه بدل الرسالة العامة —
  // مثال: «بند أمر الشراء #12 يتبع شركة أخرى» — تسمية عربية للنموذج من خريطة الحجب.
  const label = MODEL_AR_LABELS.get(modelName) || modelName;
  const e = new Error(
    id != null
      ? `${label} #${id} يتبع شركة أخرى — غير موجود في نطاق الشركة الحالية`
      : "السجل غير موجود في نطاق الشركة الحالية"
  );
  (e as unknown as { code: string }).code = "P2025";
  return e;
}

/** تسمية عربية لنماذج الحجب — رسائل حارس الملكية المفصلة (إصلاح م2/4) */
const MODEL_AR_LABELS = new Map<string, string>([
  ["purchaseOrderItem", "بند أمر الشراء"],
  ["purchaseOrder", "أمر الشراء"],
  ["purchaseRequestItem", "بند طلب الشراء"],
  ["purchaseRequest", "طلب الشراء"],
  ["purchaseRfqQuote", "سطر عرض المورد"],
  ["purchaseRfq", "طلب عروض الأسعار"],
  ["quotationItem", "بند عرض السعر"],
  ["quotation", "عرض السعر"],
  ["invoiceItem", "بند الفاتورة"],
  ["invoice", "الفاتورة"],
  ["voucher", "السند"],
  ["voucherPaymentLink", "ربط سند بالدفعة"],
  ["contract", "العقد"],
  ["boqItem", "بند الكميات"],
  ["paymentPlanItem", "دفعة الخطة"],
  ["customer", "العميل"],
  ["subcontractor", "المقاول الباطن"],
  ["subContract", "عقد الباطن"],
  ["subContractItem", "بند عقد الباطن"],
  ["subPaymentPlanItem", "دفعة خطة الباطن"],
  ["subCertificate", "مستخلص الباطن"],
  ["subCertificateLine", "سطر المستخلص"],
  ["addendum", "الملحق"],
  ["addendumItem", "بند الملحق"],
  ["claim", "المطالبة"],
  ["employee", "الموظف"],
  ["journalEntry", "القيد"],
  ["journalLine", "سطر القيد"],
  ["account", "الحساب"],
  ["stockItem", "الصنف"],
  ["stockDoc", "إذن المخزن"],
  ["stockDocItem", "سطر إذن المخزن"],
  ["warehouse", "المستودع"],
  ["payrollBatch", "مسير الرواتب"],
  ["payrollRecord", "سجل المسير"],
  ["scheduleActivity", "نشاط البرنامج الزمني"],
  ["scheduleImport", "دفعة الاستيراد"],
  ["fieldExecution", "سجل التنفيذ الميداني"],
  ["contractStage", "مرحلة العقد"],
  ["project", "المشروع"],
]);

// Durable first use: transactional with the first operational row, so deletion or
// reset does not reopen fiscal configuration. Bare contact cards and empty HR
// team headers are setup, like the chart and other reference catalogs. Their
// operational links (contracts, invoices, team members, etc.) count as first use.
const FISCAL_REFERENCE_MODELS = new Set(["customer", "supplier", "subcontractor", "workTeam"]);
const FISCAL_BUSINESS_MODELS = new Set([
  "contract", "voucher", "project", "quotation", "addendum", "claim",
  "subContract", "subCertificate", "invoice", "employee", "task", "visit",
  "gatewayOp", "bankLine", "otherCompanyTransfer", "otherCompanyOpening", "gatewayFeeVoucher",
  "journalEntry", "journalLine", "fiscalYear", "fiscalPeriod", "fiscalClosing", "taxDeclaration", "bankRecon",
  "consultingProject", "engineer", "engineerTimesheet", "engineerAppointment", "engineerLeave",
  "employeeAttendance", "employeeLeave", "payrollBatch", "payrollRecord", "employeePermission",
  "employeeTermination", "workTeamMember", "employeeAssignment", "laborAllocation", "stockDoc", "stockDocLine",
  "maintenancePlan", "maintenanceOccurrence", "workOrder", "consultingRevision", "opportunity",
  "purchaseOrder", "purchaseRequest", "purchaseRfq", "fieldExecution", "scheduleImport",
  "scheduleActivity", "boqDoc", "formDocument", "cheque",
]);

function usesFiscalCalendar(model: string, method: string, args: { data?: unknown; create?: unknown; update?: unknown }) {
  if (FISCAL_REFERENCE_MODELS.has(model)) return false;
  const create = method === "create" || method === "createMany" || method === "createManyAndReturn" || method === "upsert";
  if (create && FISCAL_BUSINESS_MODELS.has(model)) return !Array.isArray(args.data) || args.data.length > 0;
  const fields = model === "account" ? ["openingBalance"]
    : model === "setting" ? ["openingBalanceBank", "openingBalanceCash", "openingBalanceDate"] : [];
  const records = [args.data, args.create, args.update].flat();
  return records.some((item) => item != null && typeof item === "object" && fields.some((field) => {
    const v = (item as Record<string, unknown>)[field];
    return v != null && v !== "" && v !== 0 && v !== "0";
  }));
}

export async function markFiscalCalendarUsed(client: Pick<PrismaClient, "$executeRaw">, companyId: number) {
  // Closed companies do not take a row lock here. Open companies serialize
  // against the same row used by the settings writer, then close only once.
  await client.$executeRaw`UPDATE public.companies SET fiscal_calendar_setup_open = FALSE
    WHERE id = ${companyId} AND fiscal_calendar_setup_open = TRUE`;
}

function scopeDelegate(delegate: Record<string, unknown>, fixedId: number | null, modelName: string, tx?: PrismaClient) {
  function write(method: string, args: { data?: unknown; create?: unknown; update?: unknown }, companyId: number) {
    if (!usesFiscalCalendar(modelName, method, args)) return (delegate[method] as (a: unknown) => unknown)(args);
    const perform = async (client: Pick<PrismaClient, "$executeRaw">, model: Record<string, unknown>) => {
      await markFiscalCalendarUsed(client, companyId);
      return (model[method] as (a: unknown) => unknown)(args);
    };
    return tx ? perform(tx, delegate) : base.$transaction((inner) =>
      perform(inner, (inner as unknown as Record<string, Record<string, unknown>>)[modelName]));
  }
  return new Proxy(delegate, {
    get(target, prop, recv) {
      if (typeof prop !== "string") return Reflect.get(target, prop, recv);
      switch (prop) {
        case "findMany":
        case "findFirst":
        case "findFirstOrThrow":
        case "count":
        case "aggregate":
        case "groupBy":
          return async (args: { where?: unknown } = {}) => {
            const ctx = await resolveCtx(fixedId);
            args.where = mergeWhere(args.where, ctx);
            return (target[prop] as (a: unknown) => unknown)(args);
          };
        case "findUnique":
        case "findUniqueOrThrow": {
          const to = prop === "findUnique" ? "findFirst" : "findFirstOrThrow";
          return async (args: { where?: Record<string, unknown> } = {}) => {
            const ctx = await resolveCtx(fixedId);
            const where = flattenUnique(args.where, ctx);
            return (target[to] as (a: unknown) => unknown)({ ...args, where });
          };
        }
        case "create":
          return async (args: { data: Record<string, unknown> }) => {
            const ctx = await resolveCtx(fixedId);
            args.data = { ...args.data, companyId: ctx.companyId };
            return write(prop, args, ctx.companyId);
          };
        case "createMany":
        case "createManyAndReturn":
          return async (args: { data: unknown }) => {
            const ctx = await resolveCtx(fixedId);
            const d = args.data;
            if (Array.isArray(d)) args.data = d.map((x) => ({ ...(x as object), companyId: ctx.companyId }));
            else args.data = { ...(d as object), companyId: ctx.companyId };
            return write(prop, args, ctx.companyId);
          };
        case "update":
        case "upsert":
        case "delete":
          return async (args: { where?: Record<string, unknown>; create?: Record<string, unknown>; data?: unknown } = {}) => {
            const ctx = await resolveCtx(fixedId);
            const w = args.where ?? {};
            const keys = Object.keys(w);
            if (keys.length === 1 && keys[0] === "id") {
              const t2 = target as { findFirst: (a: unknown) => unknown };
              const found = (await t2.findFirst({ where: { id: w.id, companyId: ctx.companyId }, select: { id: true } })) as unknown;
              if (!found) throw notFound(modelName, typeof w.id === "number" ? w.id : null);
            } else {
              args.where = injectCompound(w, ctx);
            }
            if (prop === "upsert") args.create = { ...(args.create ?? {}), companyId: ctx.companyId };
            return write(prop, args, ctx.companyId);
          };
        case "updateMany":
        case "deleteMany":
          return async (args: { where?: unknown; data?: unknown } = {}) => {
            const ctx = await resolveCtx(fixedId);
            args.where = mergeWhere(args.where, ctx);
            return write(prop, args, ctx.companyId);
          };
        default:
          return Reflect.get(target, prop, recv);
      }
    },
  });
}

const wrappedCompanyScope = new WeakMap<object, number | null>();

/** Recover the tenant of a scoped client, including fixed-company background transactions. */
export async function scopedCompanyId(client: object): Promise<number> {
  if (!wrappedCompanyScope.has(client)) throw new Error("يلزم عميل قاعدة بيانات محصور بالشركة.");
  const { companyId } = await resolveCtx(wrappedCompanyScope.get(client) ?? null);
  if (!Number.isInteger(companyId) || companyId <= 0) throw new Error("اختر شركة أولًا.");
  return companyId;
}

function wrapClient<T extends object>(client: T, fixedId: number | null, inTransaction = false): T {
  const wrapped = new Proxy(client, {
    get(t, prop, recv) {
      if (prop === "$transaction") {
        const orig = (t as unknown as { $transaction: (...a: unknown[]) => unknown }).$transaction;
        return (...args: unknown[]) => {
          const cb = args[0];
          if (typeof cb === "function") {
            return orig.call(t, async (tx: unknown, ...rest: unknown[]) =>
              (cb as (a: unknown, ...r: unknown[]) => unknown)(wrapClient(tx as object, fixedId, true), ...rest), args[1]);
          }
          // درس PATCH 500: الشكل المصفوفة $transaction([q1, q2]) عبر الغلاف يُنشئ
          // الاستعلامات فورًا خارج المعاملة (أسلوب الـasync wrapper) ثم يرفضها Prisma —
          // فانحرفت البيانات مع رسالة فشل. المنع الصريح يجبر الشكل الدالة الآمن.
          if (Array.isArray(args[0])) {
            throw new Error(
              "$transaction(array) غير مدعوم عبر غلاف db — استخدم الشكل الدالة: $transaction(async (tx) => { ... })"
            );
          }
          return (orig as (...a: unknown[]) => unknown).apply(t, args);
        };
      }
      const v = Reflect.get(t, prop, recv);
      if (typeof prop === "string" && TENANT_MODELS.has(prop) && v && typeof v === "object") {
        return scopeDelegate(v as Record<string, unknown>, fixedId, prop, inTransaction ? t as unknown as PrismaClient : undefined);
      }
      return v;
    },
  });
  wrappedCompanyScope.set(wrapped, fixedId);
  return wrapped;
}

/** العميل المحمي — يُستخدم في كل المسارات كما كان (db.customer.findMany...) */
export const db = wrapClient(base, null);

/** عميل بلا حجب — للجداول العامة فقط أو قراءات إدارية عامة */
export const sysDb = base;

/** عميل محصور بشركة محددة — للسياقات النظامية (بذر عند الدخول، سكربتات) — آمن للتزامن */
export function forCompany(companyId: number): PrismaClient {
  return wrapClient(base, companyId);
}
