import type { ReportPresentation } from "@/lib/report-presentation";
import type { SubcontractorRetentionDisplay } from "@/lib/subcontractor-statement-core";

/**
 * أنواع مشتركة لعميل ConTrack — مطابقة لعقد الـAPI الخلفي الفعلي.
 * المبالغ تصل كأرقام (الخلفي يحوّل Decimal إلى number).
 */

export type ViewName =
  | "dashboard"
  | "due"
  | "customers"
  | "customer-file"
  // وحدة «العقود وعروض الأسعار» المستقلة (قرار المالك) — قسم العروض مع التحويل إلى عقد
  | "quotes-contracts"
  | "contracts"
  // لوحة «أين وصلنا» — ربط العقود بمراحل العمل وموقع التقدم (قرار المالك 2026-11)
  | "contract-progress"
  | "contract-groups"
  // الشاشة الموحدة «المراحل والدفعات» — قرار المالك: عقد ← مرحلة ← دفعاتها في صفحة واحدة
  | "stage-payments"
  | "forms"
  | "contract"
  | "vouchers"
  | "custody"
  | "advances"
  | "invoices"
  | "subcontractors"
  | "consulting"
  | "hr"
  | "warehouses"
  | "sales"
  | "maintenance"
  | "opportunities"
  | "purchase"
  | "projects"
  | "reports"
  | "reports-home"
  | "statement"
  | "followup"
  | "claims"
  | "tasks"
  | "visits"
  | "comments"
  | "gateway"
  | "other-company"
  | "chart-of-accounts"
  | "journal-entries"
  | "numbering-sequences"
  | "annual-obligations"
  | "ledger"
  | "fiscal-close"
  | "financial-statements"
  | "bank-recon"
  | "zakat-xbrl"
  | "settings"
  // القوائم المرجعية (الجلسة 11) — الأوزان/المناطق/الوظائف/الأقسام/الإدارات/أنواع العقود
  | "ref-lists"
  | "users"
  | "data-mgmt"
  | "dev-console";

export type UserRole = "admin" | "secretary" | "developer";

export const ROLE_LABEL: Record<string, string> = {
  admin: "مدير",
  secretary: "سكرتير",
  developer: "مطور",
};

/** المدير/المطور = صلاحيات كاملة دائمًا (قاعدة المصدر) */
export function isManagerRole(role?: string | null): boolean {
  return role === "admin" || role === "developer";
}

/** أدوار قابلة للتعيين عند إنشاء/تعديل مستخدم (الخلفي يقبل admin|secretary فقط) */
export const ASSIGNABLE_ROLES = [
  { value: "admin", label: "مدير" },
  { value: "secretary", label: "سكرتير" },
] as const;

export const CONTRACT_STATUSES = [
  "نشط",
  "مسودة",
  "تحت المراجعة",
  "معتمد",
  "متوقف",
  "منتهي",
  "مغلق",
  "ملغى",
] as const;

export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

/** حالات يمكن الانتقال إليها من نافذة تغيير الحالة — القائمة الكاملة الثمانية بترتيب المكتبي (lifecycle_service.CONTRACT_STATUSES) */
export const STATUS_CHANGE_OPTIONS = [
  "مسودة",
  "تحت المراجعة",
  "معتمد",
  "نشط",
  "متوقف",
  "منتهي",
  "مغلق",
  "ملغى",
] as const;

/** الحالات التي يُلزم فيها السبب (إلغاء/إغلاق) */
export const STATUS_REASON_REQUIRED = new Set(["ملغى", "مغلق"]);

// ==================== السندات ====================

export type VoucherType = "receipt" | "payment" | "transfer" | "custody_return" | "salary_deduction";

export const VOUCHER_TYPE_LABEL: Record<VoucherType | string, string> = {
  receipt: "قبض",
  payment: "صرف",
  transfer: "تحويل",
  custody_return: "إرجاع عهدة",
  salary_deduction: "خصم راتب",
};

export const VOUCHER_TYPE_PREFIX: Record<VoucherType | string, string> = {
  receipt: "RV",
  payment: "PV",
  transfer: "TV",
  custody_return: "CV",
  salary_deduction: "SD",
};

/** شارة لون نوع السند: RV أخضر/PV أحمر/TV سماوي/CV برتقالي/SD رمادي */
export const VOUCHER_TYPE_BADGE: Record<VoucherType | string, string> = {
  receipt: "bg-status-info-bg text-status-info",
  payment: "bg-status-danger-bg text-status-danger",
  transfer: "bg-status-done-bg text-status-done",
  custody_return: "bg-status-warn-bg text-status-warn",
  salary_deduction: "bg-status-warn-bg text-status-warn",
};

export interface VoucherItem {
  id: number;
  voucherNumber: string;
  vtype: VoucherType | string;
  vdate: string;
  party?: string;
  partyType?: string | null;
  partyName?: string;
  method?: string;
  account?: string;
  amount: number;
  advanceAmount?: number;
  description?: string;
  contractId?: number | null;
  contractNumber?: string;
  allocation?: string;
  /** Task 105 — الحساب المحاسبي الرئيسي في الدليل الموحد */
  accountId?: number | null;
  advanceEmployeeId?: number | null;
  employeeName?: string;
  /** اسم الحساب عند التسجيل (مصروف أو عهدة) — حقل موحّد للسند */
  accountSnapshot?: string | null;
  parentVoucherId?: number | null;
  cancelled: boolean;
  cancelReason?: string;
  receiptGroupRef?: string;
  feeChildren?: { voucherNumber: string; amount: number }[];
  /** أرقام القيود المرتبطة بالسند (posted مصدره سند) — Task 106 */
  entryNos?: number[];
}

export interface VouchersResponse {
  items: VoucherItem[];
}

export interface VoucherLinkRow {
  lineId: number;
  amount: number;
  kind: string;
}

/** سطر القيد المرتبط بالسند (Task 106) */
export interface VoucherJournalLineRow {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  description: string;
}

/** القيد المرتبط بالسند كما تعيده تفاصيل السند (Task 106) */
export interface VoucherJournalRow {
  id: number;
  entryNo: number;
  entryDate: string;
  description: string;
  status: string;
  sourceType: string;
  /** (جولة 5 — P3-14) معرّف القيد الأصلي عند القيد العكسي المرتبط */
  reversalOfId?: number | null;
  amount: number;
  lines: VoucherJournalLineRow[];
}

export interface VoucherDetailResponse {
  /** الـAPI يعيد كل شيء داخل كائن voucher (بما فيها links/feeChildren/journals) */
  voucher: VoucherItem & {
    notes?: string;
    chequeDueDate?: string;
    costCenter?: string;
    links?: (VoucherLinkRow & { lineTitle?: string })[];
    feeChildren?: { id: number; voucherNumber: string; vtype?: string; amount: number; cancelled?: boolean; cancelReason?: string }[];
    /** القيود المرتبطة (أصلية/عكس إلغاء/رسوم) بأسطرها — Task 106 */
    journals?: VoucherJournalRow[];
    createdAt?: string;
  };
}

/** خط دفعة من /api/payment-link — يُستخدم للربط بالسند ولخطة الباطن */
export interface PayLinkLine {
  id: number;
  title: string;
  dueDate: string;
  amountN: number;
  covered: number;
  remaining: number;
  state: string;
  stateLabel?: string;
  eligible?: boolean;
  room?: number;
  gated?: boolean;
}

export interface PaymentLinkResponse {
  lines: PayLinkLine[];
  collected: number;
}

export interface PaymentLinkValidateResult {
  valid?: boolean;
  message?: string;
  suggested?: { lineId: number; amount: number }[];
  advance?: number;
  [key: string]: unknown;
}

// ==================== المقاولون والعقود الباطنة ====================

export interface SubContractor {
  id: number;
  subCode: string;
  name: string;
  phone?: string;
  email?: string;
  activity?: string;
  notes?: string;
  /** محاذاة Task 63 لأسماء /api/subcontractors الفعلية (كانت _total/_paid/_activeContracts ولا تصلك أبدًا) */
  activeContracts?: number;
  activeAmount?: number;
  paid?: number;
  /** (م2-الجولة الثانية — التعريف الموحّد) «متبقي من العقد» = قيمة العقد − المدفوع (لا سالب) — من الخلفية */
  contractRemaining?: number;
  /** الصرف الزائد فوق قيمة العقد — يُعرض دفعةً مقدمة */
  advance?: number;
  /** «المستحق غير المسدد» في شكل القائمة = 0 (بلا خطة مُطلقة على مستوى المقاول) */
  unbilledDue?: number;
}

export interface SubContractorsResponse {
  /** شكل الخلفي الفعلي: { subcontractors: rows } */
  subcontractors: SubContractor[];
  /** احتياط قرائي للأشكال القديمة */
  items?: SubContractor[];
}

export interface SubContractListItem {
  id: number;
  subcontractor: { id: number; subCode: string; name: string };
  contract: { id: number; contractNumber: string };
  amount: number;
  status: string;
  paid: number;
  remaining: number;
}

export interface SubContractsResponse {
  items: SubContractListItem[];
}

export interface SubPlanLine {
  id: number;
  title: string;
  amount: number;
  dueDate: string;
  state?: string;
  stateLabel?: string;
  gated?: boolean;
  eligible?: boolean;
  /** سيناريو المالك 2026-11 — المرحلة المحفزة من عقد العميل الأب */
  stageId?: number | null;
  stageName?: string | null;
  sources?: { planLineId: number; title: string; dueDate: string }[];
}

export interface SubPlanPayload {
  lines: SubPlanLine[];
  paid: number;
  planTotal: number;
  capRemaining?: number;
  gateEnabled?: boolean;
}

export interface SubContractDetailItem extends SubContractListItem {
  description?: string;
  startDate?: string;
  endDate?: string;
  /** الشكل الفعلي للخطة في استجابة التفاصيل على المستوى الأعلى (detailQuery.data.plan) */
  plan?: SubPlanLine[];
  capRemaining?: number;
}

export interface SubContractDetailResponse {
  item: SubContractDetailItem;
  /** خطة الباطن على المستوى الأعلى من الاستجابة — مرجع الخطوط الحقيقي (إصلاح item.plan) */
  plan?: SubPlanPayload;
}

export interface SubContractItemsResponse {
  items: { id: number; description: string; qty: number; unit?: string; unitPrice: number; amount: number; boqItemId?: number | null }[];
}

export interface SubPayBlockSubLine {
  id: number;
  title: string;
  amount: number;
  dueDate: string;
  state?: string;
  stateLabel?: string;
  gated?: boolean;
  sourcesReady?: boolean;
}

export interface SubPayBlockRow {
  custTitle: string;
  custAmount: number;
  custCovered: number;
  custState: string;
  subLines: SubPayBlockSubLine[];
}

export interface SubPayBlocksResponse {
  rows: SubPayBlockRow[];
}

export interface EmployeeDTO {
  id: number;
  name: string;
  jobTitle?: string;
}

/**
 * (جولة 6 — P0-0) استجابة GET /api/employees — **كائن** { employees, totals } لا مصفوفة.
 * كان VoucherPage يقرأها مصفوفة فيسقط «eA.find is not a function» عند حفظ سند
 * «خصم من راتب» ولا يُرسل advanceEmployeeId أبدًا. المستهلكون الآخرون
 * (AdvancesView/HRView) يقرأون الكائن سليمًا — هذا النوع المشترك يوحّد العقد.
 */
export interface EmployeeAdvanceRow {
  id: number;
  name: string;
  phone: string;
  notes: string;
  active: boolean;
  advanced: number;
  recovered: number;
  deducted: number;
  balance: number;
  movements: number;
}

export interface EmployeesApiResponse {
  employees: EmployeeAdvanceRow[];
  totals: {
    advanced: number;
    recovered: number;
    deducted: number;
    balance: number;
  };
}

// ==================== المحاسبة الكاملة — دليل الحسابات الموحد (Task 102/105) ====================

/** حساب في دليل الحسابات الموحد كما يعيده GET /api/accounts — الدليل الوحيد بعد إسقاط شجرة المصروفات (Task 105) */
export interface AccountDTO {
  id: number;
  code: string;
  name: string;
  type: string; // asset | liability | equity | revenue | expense
  nature: string; // debit | credit
  parentId: number | null;
  isLeaf: boolean;
  allowPosting: boolean;
  isActive: boolean;
  isSystem: boolean;
  openingBalance: number; // موقَّع: مدين موجب / دائن سالب
  notes: string;
  sortOrder: number;
  xbrlElement: string;
  /** Task 110 — تصنيف التدفق النقدي: "" (اشتقاق هيكلي) | operating | investing | financing */
  cashFlowKind?: string;
  /** Task 105 — دور الحساب: standard | custody (العُهد والسلف) */
  accountRole?: string;
  /** Task 105 — يستهلكه تقارير ربحية العقود */
  includeInProfitability?: boolean;
}

export interface ChartAccountsResponse {
  accounts: AccountDTO[];
  seeded: boolean;
}

export interface User {
  id: number;
  username: string;
  role: UserRole | string;
  fullName: string;
  jobTitle?: string;
  active?: boolean;
  /** SaaS (Task 85) — سياق الجلسة: 0 = بلا شركة (لوحة المطور فقط) */
  companyId?: number;
  companyName?: string;
  /** Task 100 — الشركة الأم من سجل المستخدم: المطور بلا شركة (null)، البقية = شركتهم */
  homeCompanyId?: number | null;
  /** خطة الأنشطة — أكواد الموديولات الفعّالة للشركة: null/غياب = الكل (مطور أو جلسة قديمة) */
  modules?: string[] | null;
  contractingArchive?: boolean;
}

// ==================== العملاء ====================

export interface Customer {
  id: number;
  customerCode: string;
  name: string;
  phone?: string;
  email?: string;
  governorate?: string;
  area?: string;
  block?: string;
  plot?: string;
  address?: string;
  notes?: string;
  /** (جولة 5 — P1-6) عدد عقود العميل غير الملغاة — الخادم يرسله مباشرة في القائمة */
  contractsCount?: number;
  _count?: { contracts: number };
}

/** صف عقد داخل تفاصيل العميل (GET /api/customers/[id]) */
export interface CustomerContractRow {
  id: number;
  contractNumber: string;
  contractName: string;
  contractType: string;
  status: string;
  amount: number;
  contractDate: string;
  signDate?: string;
  startDate?: string;
  endDate?: string;
}

export interface CustomersResponse {
  customers: Customer[];
}

export interface CustomerDetailResponse {
  customer: Customer;
  contracts: CustomerContractRow[];
}

// ==================== ملف العميل (صفحة داخلية — مقابل المكتبي archive.py) ====================

/** عقد داخل ملف العميل — Master-Detail + الأهم */
export interface CustomerFileContract {
  id: number;
  contractNumber: string;
  name: string;
  contractType: string;
  status: string;
  startDate: string;
  endDate: string;
  current: number;
  collected: number;
  paid: number;
  remaining: number;
  /** (جولة 8 — F-4) المقدّم الكلي المتاح على العقد */
  advancePool?: number;
  /** (جولة 8 — F-4) المقدّم غير الموزّع على أقساط الخطة — شارة عرضية */
  advanceUnapplied?: number;
  hasOverdue: boolean;
  overdueDays: number;
  overdueTitle: string;
  isSupervision: boolean;
}

export interface CustomerFileTopContract {
  id: number;
  contractNumber: string;
  name: string;
  status: string;
  current: number;
  collected: number;
  remaining: number;
  /** (جولة 8 — F-4) المقدّم غير الموزّع على أقساط الخطة */
  advancePool?: number;
  advanceUnapplied?: number;
}

export interface CustomerFileTimelineRow {
  contractId: number;
  contractName: string;
  eventTime: string;
  eventType: string;
  description: string;
  username: string;
}

/** مرفق ضمن ملف العميل (مرفق عقد من عقود العميل) — GET /api/attachments?customerId= */
export interface CustomerAttachment {
  id: number;
  contractId: number;
  contractNumber?: string;
  contractName?: string;
  fileName: string;
  addedAt: string;
  sizeBytes: number;
}

/** GET /api/customer-file/[id] */
export interface CustomerFileResponse {
  customer: {
    id: number;
    customerCode: string;
    name: string;
    phone: string;
    email: string;
    governorate: string;
    area: string;
    block: string;
    plot: string;
    address: string;
    notes: string;
    folderPath: string;
  };
  totals: {
    count: number;
    active: number;
    overdueCount: number;
    overdueDays: number;
    current: number;
    collected: number;
    paid: number;
    remaining: number;
    /** (جولة 8 — F-4) إجمالي المقدّم غير الموزّع عبر عقود العميل */
    advanceUnapplied?: number;
    /** بند الدفعة 1 — رصيد الخدمات بلا عقد من الحركات المعتمدة + الرصيد الكلي (تعاقدي + خدمي) */
    serviceBalance?: number;
    remainingTotal?: number;
  };
  cheques14: number;
  topContracts: CustomerFileTopContract[];
  contracts: CustomerFileContract[];
  timeline: CustomerFileTimelineRow[];
  meta: { today: string; overdueTooltip: string };
}

// ==================== العقود ====================

/** صف قائمة العقود — GET /api/contracts (مُسطّح: customerName نص) */
export interface ContractListItem {
  id: number;
  contractNumber: string;
  contractName: string;
  contractType: string;
  customerId: number;
  customerName: string;
  contractDate: string;
  signDate?: string;
  startDate?: string;
  endDate?: string;
  status: string;
  statusReason?: string;
  cancelledAt?: string;
  amount: number;
  current: number;
  collected: number;
  remaining: number;
  planCount?: number;
  isSupervision?: boolean;
}

export interface ContractsResponse {
  contracts: ContractListItem[];
}

export interface ContractStage {
  id: number;
  name: string;
  level?: number;
  parentName?: string;
  expectedDays?: number;
  payPct?: number;
  payKind?: string;
  sortOrder?: number;
  startDate?: string;
  endDate?: string;
  isSkipped?: boolean;
  closedBy?: string;
  isSupervision?: boolean;
  /** الطابع الإشرافي للمرحلة (V3.21) — يعود في تفاصيل العقد من كامل صف contract_stages */
  supStart?: string;
  supEnd?: string;
  supActualEnd?: string;
  supMonthly?: number | string;
}

export interface ContractPlanBrief {
  id: number;
  title: string;
  dueDate: string;
  amount: number;
  sortOrder?: number;
  stageId?: number | null;
  triggeredAt: string;
  notes?: string;
}

/** حالة الإشراف المحسوبة (contrack-core.supervisionStatus) */
export interface SupervisionComputed {
  grossValue: number;
  baseValue: number;
  baseEnd: string;
  extensionMonths: number;
  billableExtMonths: number;
  extensionValue: number;
  totalDue: number;
  collected: number;
  remaining: number;
  fullEnd: string;
  delayMonths: number;
  delayValue: number;
  unpaidExtMonths: number;
}

/** استجابة GET /api/contracts/[id] */
export interface ContractDetailResponse {
  contract: {
    id: number;
    contractNumber: string;
    contractName: string;
    contractType: string;
    customerId: number;
    customer: { id: number; name: string; customerCode?: string } | null;
    contractDate: string;
    signDate?: string;
    startDate?: string;
    endDate?: string;
    status: string;
    statusReason?: string;
    cancelledAt?: string;
    /** المسار اليدوي — في صفحة الدفعات يظهر «🔧 مسار يدوي — المنجز X من Y · Z٪» بدل «📏 مسار إجباري» */
    manualPath?: boolean;
    description?: string;
    notes?: string;
    amount: number;
    currency?: string;
    qty?: number;
    unitPrice?: number;
    supStartDate?: string;
    supMonths?: number;
    supMonthly?: number;
    supDiscount?: number;
    supWaivedMonths?: number;
    supWaiveReason?: string;
    /** المرحلة (أ) — الدفعة المقدمة واستردادها */
    advanceAmount?: number;
    advanceRecoveryPct?: number;
  };
  stages: ContractStage[];
  plan: ContractPlanBrief[];
  current: number;
  collected: number;
  remaining: number;
  isSupervision: boolean;
  sup: SupervisionComputed | null;
}

/** بذرة تصفية وإغلاق العقد — GET /api/contracts/[id]/settle */
export interface ContractSettlementResponse {
  current: number;
  collected: number;
  remaining: number;
  fullyCollected: boolean;
  stageRequired: boolean;
  stagesComplete: boolean;
  status: string;
  closable: boolean;
  subDues: { count: number; unpaid: number };
}

/** لوحة «نظرة عامة» — GET /api/contracts/[id]/overview (contract_dashboard المكتبية) */
export interface ContractOverviewResponse {
  contract: { id: number; contractNumber: string; status: string; currency: string };
  /** G6 — نمط تسعير هذا العقد تحديدًا (bundle|items|unit|lump) */
  pricingMode?: string;
  originalValue: number;
  addendumsNet: number;
  supExtension: number;
  currentValue: number;
  totalReceipts: number;
  totalPayments: number;
  otherPayments: number;
  totalSubs: number;
  /** (جولة 6 — P0-2) تكلفة الباطن المستحقة من مستخلصات معتمدة — صافي مدين 5120 بأبعاد العقد */
  subCertCost?: number;
  /** (جولة 8 — F-3) الربح الاستحقاقي (الأساسي) = إيراد مفوتر − تكلفة مستحقة (5xxx) − عمالة */
  accruedProfit?: number;
  /** (جولة 8 — F-3) الإيراد المستحق = Σ فواتير معتمدة غير ملغاة */
  invoiced?: number;
  /** (جولة 8 — F-3) التكلفة المستحقة = صافي مدين 5xxx بأبعاد العقد من قيود posted */
  accruedCost?: number;
  /** الربح النقدي التوضيحي = المحصل − المنصرف (جولة 8 — F-3: الاستحقاق هو الأساس) */
  profit: number;
  expectedProfit: number;
  remaining: number;
  timeline: { duration: number; elapsed: number; remaining: number; percent: number; timeStatus: string };
  settlement: { fullyCollected: boolean; stageRequired: boolean; stagesComplete: boolean; closable: boolean; remaining: number };
  subDues: { count: number; unpaid: number };
  manualPath: boolean;
  stagePath: {
    current: { id: number; name: string; daysIn: number; expectedDays: number } | null;
    state: "ok" | "near" | "over" | "none" | "done";
    path: { id: number; name: string; state: "done" | "skip" | "current" | "future"; days: number; expectedDays: number; isSkipped: boolean }[];
    manualDone: number;
    manualTotal: number;
    manualPct: number;
  };
  /** جسر الإنجاز إلى الفوترة (docs/revisions-ipc-design.md §2.3) — سطور مُثارة بمراحل مغلقة بلا فاتورة نشطة */
  readyIpc?: ReadyIpcItem[];
}

/** سطر جاهز للمستخلص — الاشتقاق حي حصرًا (G9 — لا حالة مخزنة) */
export interface ReadyIpcItem {
  lineId: number;
  title: string;
  amount: number;
  stageName: string;
  finishDate: string;
  dueDate: string;
}

/** صفحة «الدفعات والمقاولون» — GET /api/contracts/[id]/pay-view (contract_payment_compare + كتل المقاولين) */
export interface PayViewLine {
  id: number;
  title: string;
  dueDate: string;
  amountN: number;
  covered: number;
  remaining: number;
  state: string;
  stateLabel?: string;
  triggeredAt?: string;
  notes?: string;
  sortOrder?: number;
  stageId?: number | null;
  /** شرط استحقاق الدفعة (شروط المالك 2026-11): ""|date|stage_start|stage_end */
  triggerKind?: string;
  /** بنود القوائم المرجعية المربوطة بهذا السطر */
  refItems?: RefTagLite[];
}

export interface PayViewSubLine extends PayViewLine {
  gated?: boolean;
  sourceIds: number[];
}

export interface PayViewSubBlock {
  id: number;
  subcontractorId: number;
  name: string;
  subCode: string;
  amount: number;
  status: string;
  /** بنود العقد الباطن كاملة (Task 63 — بدل itemsCount) */
  items: SubLedgerItem[];
  due: number;
  paid: number;
  /** (م2-الجولة الثانية) المستحق غير المسدد — لا سالب */
  remaining: number;
  /** «متبقي من العقد» — لا سالب — الصرف الزائد في advance */
  contractRemaining: number;
  advance: number;
  waiting: number;
  plan: { lines: PayViewSubLine[]; paid: number; planTotal: number; gateEnabled: boolean } | null;
}

export interface ContractPayViewResponse {
  manualPath: boolean;
  manual: { done: number; total: number; pct: number };
  currentStageName: string;
  /** (جولة 5 — P0-7) اكتمال المسار الحقيقي: كل مراحل المستوى الأول منتهية/مخطاة — لا يُستنتج من خلو المرحلة الحالية */
  pathComplete?: boolean;
  client: { lines: PayViewLine[]; due: number; collected: number; remaining: number };
  blocks: PayViewSubBlock[];
  freeClientIds: number[];
  /** المرحلة (أ) — المحتجزات والدفعة المقدمة ومستخلصات الباطن (docs/retention-subipc-advance-design.md §5.3) */
  phaseA?: {
    retention: {
      total: number;
      released: number;
      pending: number;
      invoices: {
        id: number;
        invoiceNumber: string;
        invoiceDate: string;
        customerName: string;
        total: number;
        netDue: number;
        paidAmount: number;
        retentionAmount: number;
        retentionReleased: boolean;
        retentionReleasedAt: string;
      }[];
    };
    advance: { amount: number; recoveryPct: number; recovered: number; remaining: number };
    subCerts: {
      overall: { approvedCumulative: number; paidCumulative: number; pendingRetention: number; count: number };
      list: {
        id: number;
        subContractId: number;
        certNumber: string;
        certDate: string;
        grossAmount: number;
        retentionAmount: number;
        advanceRecovery: number;
        otherDeductions: number;
        netAmount: number;
        cumulativeAmount: number;
        status: string;
        paidVoucherId: number | null;
      }[];
    };
  };
  totals: {
    clientDue: number;
    clientCollected: number;
    clientRemaining: number;
    subsDue: number;
    subsPaid: number;
    subsRemaining: number;
    subsWaiting: number;
  };
}

// ==================== كشف المقاول الموحّد (Task 63) ====================

/** بند عقد باطن مع وصفه المحسوم (من بنود الكميات أو عنوان خط الخطة المنزّل منه) */
export interface SubLedgerItem {
  id: number;
  boqItemId: number | null;
  description: string;
  unit: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

/** كتلة عقد باطن واحد في كشف المقاول — بنود + دفعات موحدة (مشترك بين ملف العميل وصفحة المقاول) */
export interface SubcontractorLedgerBlock {
  id: number;
  contractId: number;
  contractNumber: string;
  customerName: string;
  amount: number;
  status: string;
  startDate: string;
  endDate: string;
  items: SubLedgerItem[];
  itemsTotal: number;
  clientLines: PayViewLine[];
  plan: { lines: PayViewSubLine[]; paid: number; planTotal: number; gateEnabled: boolean } | null;
  due: number;
  paid: number;
  /** (م2-الجولة الثانية) المستحق غير المسدد — لا سالب */
  remaining: number;
  /** «متبقي من العقد» = قيمة العقد − المدفوع — لا سالب */
  contractRemaining: number;
  /** الصرف الزائد — دفعة مقدمة */
  advance: number;
  waiting: number;
}

/** GET /api/subcontractors/[id]/ledger — صفحة المقاول الكاملة */
export interface SubcontractorLedgerResponse {
  item: {
    id: number;
    name: string;
    subCode: string;
    phone: string;
    activity: string;
    email: string;
    notes: string;
  };
  blocks: SubcontractorLedgerBlock[];
  totals: {
    contractsCount: number;
    activeCount: number;
    totalAmount: number;
    totalPaid: number;
    /** المستحق غير المسدد إجمالًا */
    totalRemaining: number;
    /** «متبقي من العقد» إجمالًا */
    totalContractRemaining: number;
    /** منصرف زائد إجمالًا (دفعة مقدمة) */
    totalAdvance: number;
    totalWaiting: number;
  };
}


// ==================== خطة الدفعات ====================

/** ربط القوائم المرجعية مع الدفعات — وسم بند مرجعي على سطر دفعة (RefItemPayment) */
export interface RefTagLite {
  id: number;
  name: string;
  listName: string;
}

export interface PlanLine {
  id: number;
  title: string;
  dueDate: string;
  amountN: number;
  covered: number;
  explicit?: number;
  remaining: number;
  state: string;
  stateLabel?: string;
  daysDiff?: number;
  triggeredAt?: string;
  stageId?: number | null;
  notes?: string;
  /** بنود القوائم المرجعية المربوطة بهذا السطر */
  refItems?: RefTagLite[];
}

/** استجابة GET /api/contracts/[id]/plan */
export interface PlanResponse {
  contract: { id: number; contractNumber: string; contractName: string; customerId: number; customerName: string };
  /** مراحل العقد (المستوى الأول) — تغذي محدد «المرحلة المحفزة» في خطة الباطن (سيناريو المالك 2026-11) */
  stages?: { id: number; name: string; isSkipped: boolean }[];
  current: number;
  collected: number;
  totalCollected: number;
  currentCoverage?: number;
  supTotalDue?: number | null;
  lines: PlanLine[];
}

// ==================== بنود الكميات BOQ ====================

export interface BoqItemDTO {
  id: number;
  contractId: number;
  stageId?: number | null;
  stageName?: string;
  /** سيناريو المالك 2026-11 — كل مراحل البند (واحدة أو أكثر) بالترتيب: الأساسية أولًا */
  stageLinks?: { id: number; name: string }[];
  description: string;
  qty: number;
  unit: string;
  unitPrice: number;
  plannedQty?: number;
  // ب1 — نافذة البند المخططة المشتقة من البرنامج الزمني (عرض لا مصدر)
  plannedStart?: string | null;
  plannedFinish?: string | null;
  // ز1 — المفوتر بالبند والمتاح للفوترة الكمي (GET /api/contracts/[id]/boq)
  invoicedQty?: number;
  availableQty?: number;
  // ق3 — الباطن/الهامش المشتقان + شارة غير مفوَّض للباطن (عرض مشتق G9 — لا أعمدة قاعدة)
  subUnitPrice?: number | null;
  marginPct?: number | null;
  notAssignedToSub?: boolean;
  amount: number;
  sortOrder?: number;
  // استيراد BOQ (docs/boq-import-design.md §2.1) — هوية البند في ملف الأصل
  itemNo?: string; // «03.30.01» / «B1-2» / «F1»
  divisionCode?: string; // «03»
  divisionName?: string; // «CONCRETE»
  /** الحذف الناعم قائم بالمخطط — مسار /boq يفلتره خادميًا فالفحص العميلي دفاع حصرًا (بطاقة 1i §1.3-2) */
  deleted?: boolean;
}

export interface BoqResponse {
  items: BoqItemDTO[];
}

// ==================== ب+ج — وثيقة BOQ المستقلة: الربط والعرض (docs/boq-doc-design.md §9) ====================

/** صف منتقي «ربط BOQ» عند إنشاء العقد — الجاهزة ذات البنود حصراً (المسار /api/boq-docs/ready) */
export interface ReadyBoqDocDTO {
  id: number;
  name: string;
  projectName: string;
  clientName: string;
  consultantName: string;
  itemCount: number;
  grandTotal: number;
}

export interface ReadyBoqDocsResponse {
  docs: ReadyBoqDocDTO[];
}

/** فرق حقل واحد — قيمة الأصل مقابل قيمة العقد (مطابقة نواة boq-doc-link-core) */
export interface BoqLinkFieldDiff {
  field: string;
  docValue: string;
  contractValue: string;
}

export type BoqLinkRowKind = "same" | "changed" | "added_in_doc" | "missing_in_doc";

export interface BoqLinkComparisonRow {
  kind: BoqLinkRowKind;
  itemNo: string;
  description: string;
  diffs: BoqLinkFieldDiff[];
}

/** «BOQ المرتبط» — الربط مشتق من بنود العقد الحاملة للأصل (G9) والمقارنة فوق الأصل الحالي */
export interface BoqDocLinkResponse {
  linked: boolean;
  doc?: {
    id: number;
    name: string;
    projectName: string;
    clientName: string;
    consultantName: string;
    status: string;
    itemCount: number;
    grandTotal: number;
  };
  copiedCount?: number;
  rows?: BoqLinkComparisonRow[];
  summary?: { total: number; same: number; changed: number; addedInDoc: number; missingInDoc: number };
}

// ==================== ز3 — محرك الحالة الزمنية لـ BOQ (docs/boq-state-timeline-design.md §4) ====================

/** صف حالة البند: بنية as-of + سابق/حالي/نسبة/متاح — كلها مشتقة لحظيًا (G9) */
export interface BoqStateItemRow {
  id: number;
  itemNo: string;
  divisionCode: string;
  divisionName: string;
  description: string;
  unit: string;
  qty: number; // التعاقدي الظاهر عند asOf
  unitPrice: number;
  amount: number;
  visible: boolean;
  priorQty: number;
  currentQty: number;
  availableQty: number;
  totalPct: number;
  priorAmount: number;
  currentAmount: number;
}

/** دور المستخلص عند التاريخ — sakat: كان «حاليًا» ثم أغلقته اعتمادات أحدث («أصبح ساقًا») */
export interface BoqStateInvoiceRow {
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  state: string;
  approveAt: string;
  total: number;
  role: "سابق" | "حالي" | "لاحق";
  sakat: boolean;
}

export interface BoqStateResponse {
  mode: "live" | "historical";
  asOf: string | null;
  items: BoqStateItemRow[];
  totals: { contractAmount: number; priorAmount: number; currentAmount: number; pct: number };
  invoices: BoqStateInvoiceRow[];
}

/** حدث خط الزمن — date هو مفتاح «افتح كما كان في» */
export interface BoqTimelineEvent {
  date: string;
  kind: string;
  label: string;
  invoiceNumber?: string;
  invoiceId?: number;
  amount?: number;
}

export interface BoqTimelineResponse {
  events: BoqTimelineEvent[];
}

// ==================== م1 — المصالحة: التنبؤ بالأعمال (daily-report-forecast §9) ====================

export interface ForecastRowDTO {
  boqItemId: number;
  itemNo: string;
  divisionCode: string;
  divisionName: string;
  description: string;
  unit: string;
  contractQty: number;
  unitPrice: number;
  fieldQty: number;
  documentedQty: number;
  officialQty: number;
  /** الفجوة = ميداني − رسمي — موجبة مستحق قادم · سالبة استباق */
  gapQty: number;
  gapValue: number;
  remainingQty: number;
  fieldAmount: number;
  officialAmount: number;
  ratePerDay: number;
  expectedFinish: string | null;
}

export interface ForecastTotalsDTO {
  expectedNextIpc: number;
  totalGapValue: number;
  fieldAmount: number;
  officialAmount: number;
  coveragePct: number;
}

export interface ForecastSCurvePoint {
  date: string;
  fieldCum: number;
  officialCum: number;
}

export interface ForecastWarningDTO {
  kind: "late_billing" | "overrun" | "stalled";
  boqItemId: number;
  itemNo: string;
  description: string;
  title: string;
  message: string;
  value: number;
}

// م2 §10 — المحرك: المسودة المقترحة ومطابقة الباطن
export interface ForecastContractDTO {
  id: number;
  contractNumber: string;
  customerId: number;
  customerName: string;
}

export interface ForecastSubMatchRowDTO {
  boqItemId: number;
  itemNo: string;
  description: string;
  unit: string;
  fieldQty: number;
  subBilledQty: number;
  subBilledAmount: number;
  gapQty: number;
  meaning: string;
}

export interface ForecastDraftInvoiceDTO {
  id: number;
  invoiceNumber: string;
  total: number;
}

// ==================== م3 — التشغيل الكامل (docs/daily-report-forecast-design.md §11) ====================

export interface ForecastMaterialsLineDTO {
  boqItemId: number;
  itemNo: string;
  description: string;
  unit: string;
  itemId: number;
  itemName: string;
  itemUnit: string;
  consumedQty: number;
  fieldQty: number;
  ratePerFieldUnit: number;
  remainingQty: number;
  demandQty: number;
  unitCostAvg: number;
  demandValue: number;
}

export interface ForecastMaterialsByItemDTO {
  itemId: number;
  itemName: string;
  itemUnit: string;
  consumedQty: number;
  demandQty: number;
  demandValue: number;
  sources: string;
}

export interface ForecastMaterialsDTO {
  lines: ForecastMaterialsLineDTO[];
  byStockItem: ForecastMaterialsByItemDTO[];
}

export interface ForecastLaborDTO {
  expectedFinishDate: string | null;
  monthsRemaining: number | null;
  monthlyCostAvg: number | null;
  expectedLaborCost: number | null;
  monthsUsed: number;
}

export interface ForecastCashDTO {
  gross: number;
  retentionNext: number;
  advanceRecoveryNext: number;
  netExpected: number;
  retentionRateUsedPct: number;
  retentionHeld: number;
  openReceivables: number;
  advanceRecoveredToDate: number;
  advanceRemaining: number;
}

export interface ForecastCrewMemberDTO {
  employeeId: number;
  name: string;
  role: string;
  allocationPct: number;
}

export interface ForecastResponse {
  mode: "live" | "historical";
  asOf: string | null;
  today: string;
  contract: ForecastContractDTO;
  rows: ForecastRowDTO[];
  totals: ForecastTotalsDTO;
  sCurve: ForecastSCurvePoint[];
  warnings: ForecastWarningDTO[];
  subMatch: ForecastSubMatchRowDTO[];
  draftInvoice: ForecastDraftInvoiceDTO | null;
  // م3 §11 — التشغيل الكامل
  materials: ForecastMaterialsDTO;
  labor: ForecastLaborDTO;
  cash: ForecastCashDTO;
  assignedCrew: ForecastCrewMemberDTO[];
}

// ==================== ج3 — لوحة قيادة المشروع EVM (docs/project-dashboard-design.md §9) ====================

export interface DashboardContractDTO {
  id: number;
  contractNumber: string;
  contractName: string;
  customerId: number;
  customerName: string;
  startDate: string;
  endDate: string;
}

export interface EvmHeaderDTO {
  projectStart: string | null;
  plannedFinishMax: string | null;
  durationDays: number | null;
  elapsedDays: number | null;
  elapsedPct: number | null;
  expectedFinish: string | null;
}

export interface EvmMoneyDTO {
  billed: number;
  collected: number;
  retentionOutstanding: number;
  cashRemaining: number;
  burnPerDay: number;
  runwayDays: number | null;
}

export interface EvmDivisionRowDTO {
  divisionCode: string;
  divisionName: string;
  value: number;
  weightPct: number;
  plannedPct: number;
  fieldPct: number;
  officialPct: number;
  delayedCount: number;
  maxDelayDays: number;
}

export interface EvmDelayedItemDTO {
  boqItemId: number;
  itemNo: string;
  description: string;
  unit: string;
  plannedFinish: string;
  delayDays: number;
  contractQty: number;
  fieldQty: number;
  fieldPct: number;
}

export interface EvmWarningDTO {
  kind: "spi_official" | "spi_field" | "cpi_official" | "cpi_field" | "delayed_items";
  title: string;
  message: string;
  value: number;
}

export interface EvmSCurvePointDTO {
  date: string;
  plannedCum: number;
  officialCum: number;
  fieldCum: number;
}

/** ب2 §12.4 — دلاء المخطط الشهرية (بطاقة تقدم مخطط) */
export interface PvPlanMonthDTO {
  month: string;
  planned: number;
  plannedCum: number;
}

export interface EvmResultDTO {
  today: string;
  bac: number;
  pv: number;
  /** ب2 §12 — الدلاء الشهرية للمخطط (الاستحقاق الخطي) */
  pvPlan: { byMonth: PvPlanMonthDTO[] };
  evOfficial: number;
  evField: number;
  ac: number;
  acBreakdown: { vouchers: number; labor: number; materials: number };
  pvPct: number;
  evOfficialPct: number;
  evFieldPct: number;
  spiOfficial: number | null;
  spiField: number | null;
  cpiOfficial: number | null;
  cpiField: number | null;
  eacOfficial: number | null;
  eacField: number | null;
  header: EvmHeaderDTO;
  sCurve: EvmSCurvePointDTO[];
  divisions: EvmDivisionRowDTO[];
  delayedItems: EvmDelayedItemDTO[];
  money: EvmMoneyDTO;
  warnings: EvmWarningDTO[];
}

export interface DashboardResponse {
  mode: "live" | "historical";
  asOf: string | null;
  today: string;
  contract: DashboardContractDTO;
  rows: ForecastRowDTO[];
  totals: ForecastTotalsDTO;
  sCurve: ForecastSCurvePoint[];
  warnings: ForecastWarningDTO[];
  evm: EvmResultDTO;
  /** العتبات الفعّالة بعد التدقيق — للتلوين وفقها لا قيم صلبة (§9.3) */
  thresholds: { spiMin: number; cpiMin: number; maxDelayDays: number };
}


// ==================== التنفيذ الميداني — مقايسة التنفيذ (بند NOVA 5) ====================

export interface TakeoffItemDTO {
  boqItemId: number;
  description: string;
  unit: string;
  itemNo: string;
  stageId: number | null;
  stageName: string;
  contractQty: number;
  changeQty: number;
  effectiveQty: number;
  plannedQty: number;
  executedQty: number;
  documentedQty: number;
  invoicedQty: number;
  unitPrice: number;
  executedAmount: number;
  progressPct: number;
}

// ==================== قسم المشاريع — مركز عمليات الموقع ====================

/** أقسام وحدة المشاريع (لوحة المشاريع · التقرير اليومي · تنفيذ البنود) */
export type ProjectsSection = "hub" | "daily" | "takeoff";

/** صف لوحة المشاريع — GET /api/projects/hub — كل العدادات مشتقة لحظيًا (G9: مشتق لا مخزّن) */
export interface ProjectHubRow {
  id: number;
  contractNumber: string;
  contractName: string;
  customerName: string;
  status: string;
  isSupervision: boolean;
  /** القيمة التعاقدية الأصلية */
  amount: number;
  /** القيمة الحالية بعد الأوامر التغييرية المعتمدة (نفس مصدر قائمة العقود) */
  current: number;
  /** القيمة الفعّالة للبنود من مقايسة الكميات (تعاقدي + تغييري) — أساس نسبة التنفيذ */
  effectiveAmount: number;
  executedAmount: number;
  documentedAmount: number;
  progressPct: number;
  invoicedAmount: number;
  collectedAmount: number;
  boqItemCount: number;
  /** آخر تاريخ تنفيذ ميداني (YYYY-MM-DD أو "") */
  lastExecutionDate: string;
  /** عدد سجلات التنفيذ آخر 7 أيام */
  recentExecCount: number;
}

export interface ProjectsHubResponse {
  rows: ProjectHubRow[];
  totals: {
    contracts: number;
    active: number;
    amount: number;
    executed: number;
    invoiced: number;
    collected: number;
    /** نسبة التنفيذ الموزونة: Σ المنفذ ÷ Σ الفعّال */
    progressPct: number;
  };
}

/** سجل تنفيذ داخل تقرير اليوم — مع مشتقات البند (التراكمي والنسبة بعد يوم التقرير) */
export interface DailyReportRowDTO {
  id: number;
  boqItemId: number;
  itemNo: string;
  description: string;
  unit: string;
  qty: number;
  unitPrice: number;
  documented: boolean;
  note: string;
  gpsLat: string;
  gpsLng: string;
  attachmentId: number | null;
  attachmentName: string;
  createdBy: string;
  // د1 — الزيارة المرتبطة بالسجل إن وجدت (ربط الزيارات)
  visitId: number | null;
  visitHour: string;
  visitStaff: string;
  visitNote: string;
  /** الكمية الفعّالة للبند (تعاقدي + تغييري) */
  effectiveQty: number;
  /** المنفذ التراكمي الكلي بعد يوم التقرير */
  executedTotal: number;
  /** المنفذ قبل يوم التقرير */
  executedBefore: number;
  /** نسبة التراكمي من الفعّال % */
  progressPct: number;
}

export interface DailyReportResponse {
  contractId: number;
  contractNumber: string;
  contractName: string;
  customerName: string;
  date: string;
  rows: DailyReportRowDTO[];
  summary: {
    records: number;
    itemsTouched: number;
    documentedRecords: number;
    /** قيمة يوم العمل = Σ كمية × سعر الوحدة */
    dayAmount: number;
  };
  /** د1 — زيارات العقد في ذلك اليوم (بترويسة التقرير ومنتقي الإدخال السريع) */
  visits: DailyReportVisitDTO[];
  /** أحدث أيام النشاط للتنقل السريع */
  activeDates: string[];
}

/** زيارة العقد في يوم التقرير (د1 — ربط الزيارات) */
export interface DailyReportVisitDTO {
  id: number;
  hourSlot: string;
  staffName: string;
  customerName: string;
  note: string;
  /** عدد سجلات التنفيذ الدوّنة أثناء هذه الزيارة */
  executionsCount: number;
}

export interface TakeoffTotalsDTO {
  contractAmount: number;
  changeAmount: number;
  plannedAmount: number;
  executedAmount: number;
  documentedAmount: number;
  invoicedAmount: number;
  collectedAmount: number;
  progressPct: number;
}

export interface ExecutionLogDTO {
  id: number;
  boqItemId: number;
  description: string;
  unit: string;
  executionDate: string;
  qty: number;
  documented: boolean;
  gpsLat: string;
  gpsLng: string;
  attachmentId: number | null;
  attachmentName: string;
  note: string;
  createdBy: string;
  createdAt: string;
}

// ==================== الحالة الكمّية للمراحل (بند NOVA 6) ====================

/** مرآة StageQuantum من النواة النقية — مرور عبر المسارات */
export interface StageQuantumShortfallDTO {
  boqItemId: number;
  description: string;
  effectiveQty: number;
  executedQty: number;
  remaining: number;
}

export interface StageQuantumDTO {
  stageId: number;
  itemsCount: number;
  complete: boolean;
  executedPct: number;
  shortfall: StageQuantumShortfallDTO[];
}

export interface TakeoffResponse {
  items: TakeoffItemDTO[];
  totals: TakeoffTotalsDTO;
  stageQuantum?: StageQuantumDTO[];
  executions: ExecutionLogDTO[];
  nextExecutionBeforeId?: number | null;
}

// ==================== الأحداث ====================

export interface ContractEventDTO {
  id: number;
  eventTime: string;
  eventType: string;
  description: string;
  username?: string;
}

export interface EventsResponse {
  events: ContractEventDTO[];
}

// ==================== الإشراف ====================

/** استجابة GET /api/contracts/[id]/supervision */
export interface SupervisionResponse {
  isSupervision: boolean;
  supStartDate: string;
  supMonths: number;
  supMonthly: number;
  supDiscount: number;
  supWaivedMonths: number;
  supWaiveReason: string;
  actualEnd: string;
  sup: SupervisionComputed | null;
}

// ==================== المراجع والإعدادات ====================

export interface ContractTypeDTO {
  id: number;
  name: string;
  /** Task 95 — تصنيف النوع (مشتق تلقائيًا في القوائم من الأنواع نفسها) */
  category?: string;
  defaultAmount?: number;
  notes?: string;
  active?: boolean;
  /** عدد دفعات قالب النوع (type_payment_tpl) — المرحلة 3/ج: وضع القالب في التعديل */
  templatesCount?: number;
  manualTrack?: boolean;
  unitLabel?: string;
  unitPrice?: number;
  pricingMode?: string;
  isSupervision?: boolean;
  /** عدد العقود المرتبطة بالنوع (الربط اسمي عبر contract.contractType) — المرحلة 7-ج */
  contractsCount?: number;
  /** Task 89b — صفوف قالب الدفع (وضع التلقائي: توليد الدفعات مع تعديل المبالغ) */
  paymentTemplates?: TypePaymentTemplateDTO[];
  /** Task 89b — مكوّنات الشامل (pricing_mode=bundle) */
  bundleComponents?: TypeBundleComponentDTO[];
}

/** صف قالب دفع النوع — triggerStageName لربط الدفعة بمرحلة العقد بالاسم (V4.48) */
export interface TypePaymentTemplateDTO {
  title: string;
  pct: number;
  amountFixed: number;
  daysOffset: number;
  triggerStageName: string;
  /** شرط الاستحقاق من قالب القوائم المرجعية — يتوارث مع عقود النوع (قرار المالك 2026-11) */
  triggerKind: string;
}

/** مكوّن الشامل من إعدادات النوع — الإشرافي يدخل بأشهر × قيمة شهر، وغيره كمية × سعر مرجعي */
export interface TypeBundleComponentDTO {
  componentTypeId: number;
  name: string;
  qty: number;
  unitPrice: number;
  unitLabel: string;
  isSupervision: boolean;
  pricingMode: string;
}

export interface ContractTypesResponse {
  types: ContractTypeDTO[];
}

export interface WorkflowStageDTO {
  id: number;
  transactionType: string;
  stageName: string;
  stageOrder: number;
  color?: string;
  parentId?: number | null;
  expectedDays?: number;
  isPreContract?: boolean;
  contractType?: string;
  /** Task 89b — حقل النقل إلى نسخة العقد (نسبة الدفع وطابعه الإشرافي) */
  paymentPct?: number;
  payKind?: string;
  isSupervision?: boolean;
  supMonthly?: number;
}

export interface PaymentMethodDTO {
  id: number;
  name: string;
  feeType: "amount" | "percent" | string;
  feeValue: number;
  isActive: boolean;
}

export interface PaymentMethodsResponse {
  methods: PaymentMethodDTO[];
}

export interface SettingsDTO {
  id?: number;
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  headerTitle?: string;
  currency: string;
  bankFeeAmount: number;
  bankFeeMethod: string;
  bankFeeEnabled: boolean;
  cashflowEnabled?: boolean;
  openingBalanceBank: number;
  openingBalanceCash: number;
  openingBalanceDate: string;
  cashStartDate?: string;
  subPayClientGate: boolean;
  collectionAlertDays: number;
  expiryAlerts?: string;
  uiTheme?: string;
  // ج3 — عتبات لوحة المشروع EVM (§9.3)
  evmSpiMin?: number;
  evmCpiMin?: number;
  evmMaxDelayDays?: number;
}

export interface SettingsResponse {
  settings: SettingsDTO;
}

// ==================== المؤشرات ====================

// ==================== الرئيسية الكاملة (بند 7 — مطابقة المكتبي DashboardPage) ====================

/** تنبيه النظام — اللون والنص والعمر كما المكتبي حرفيًا */
export interface DashboardAlertRow {
  /** بصمة sha1 لنص التنبيه — تستخدم للإخفاء (alert_key المكتبي) */
  key: string;
  color: "danger" | "warn" | "info" | "purple" | "amber";
  text: string;
  age: number;
  noConvert?: boolean;
}

/** صف نشاط — أحداث العقود والسندات السارية (recent_activity المكتبي) */
export interface DashboardActivityRow {
  when: string;
  kind: string;
  text: string;
  amount: number;
  sign: number; // 1 وارد | -1 منصرف | 0 حدث
  contractId: number | null;
  customerId: number | null;
  customerName: string;
  contractLabel: string;
}

/** مهمة لوحة الرئيسية المضمّنة — أعمدة المهمة/الموعد/المتبقي (TasksPage compact) */
export interface DashboardTaskRow {
  id: number;
  title: string;
  details: string;
  dueAt: string; // YYYY-MM-DD HH:mm
  remindMinutes: number;
  taskType: string; // تذكير | موعد
  status: string; // مفتوحة | منجزة
  doneAt: string;
  minutesLeft: number;
  overdue: boolean;
  customerId: number | null;
  customerName: string | null;
  contractId: number | null;
  contractNumber: string | null;
}

export interface DashboardResponse {
  generatedAt: string;
  today: string;
  counts: {
    customers: number;
    contracts: number;
    vouchers: number;
    projects: number;
  };
  alerts: DashboardAlertRow[];
  alertsHidden: number;
  /** عدد التنبيهات المخفاة حاليًا للمستخدم (لبند «إظهار التنبيهات المخفية» في القائمة) */
  dismissedCount: number;
  activity: DashboardActivityRow[];
  tasks: DashboardTaskRow[];
}

// ==================== كشوف الحساب ====================

/** صف كشف حساب — kind: move | opening | subtotal | total | invoice_info */
export interface StatementRow {
  date: string;
  ref: string;
  desc: string;
  debit: number;
  credit: number;
  balance: number;
  kind?: string;
  contractNumber?: string;
  contractId?: number;
}

export interface StatementTotals {
  debit: number;
  credit: number;
  remaining: number;
  current?: number;
  collected?: number;
}

/** GET /api/statement/contract/[id]?from&to — القاعدة 5: الفواتير «للعلم» لا تخفض الرصيد */
/** (جولة 6 — P2-6) أسطر الملخص المحاسبي أسفل كشف العقد — حسب الدفتر بأبعاد العقد */
export interface ContractStatementSummary {
  /** المفوتر — مستخلصات معتمدة غير ملغاة */
  billed: number;
  /** المحتجز المعلق — صافي مدين 1122 ببُعد العقد */
  pendingRetention: number;
  /** المسترد من الدفعات المقدمة — مدين 2140 ببُعد العقد */
  advanceRecovered: number;
  /** الرصيد المدين الفعلي حسب الدفتر — صافي مدين عائلة 1121 ببُعد العقد */
  ledgerReceivable: number;
  /** غير المفوتر — قيمة العقد الحالية − المفوتر */
  unbilled: number;
}

export interface ContractStatementResponse {
  contract?: { id: number; contractNumber: string; customerName?: string };
  rows: StatementRow[];
  summary?: ContractStatementSummary;
  totals: StatementTotals;
}

/** GET /api/statement/customer/[id]?contractId&from&to — كشف مدمج زمنيًا مع «إجمالي العقد» لكل عقد و«الإجمالي العام» (buildCustomerStatement) */
export interface CustomerStatementResponse {
  customer: { id: number; name: string; customerCode: string; phone: string };
  contracts: { id: number; contractNumber: string; contractName: string; contractDate: string }[];
  contract: number | null;
  rows: StatementRow[];
  totals: StatementTotals;
  opening: number;
  contractsCount: number;
  dateFrom: string;
  dateTo: string;
  perContract: {
    contractId: number;
    contractNumber: string;
    opening: number;
    debit: number;
    credit: number;
    balance: number;
    remaining: number;
  }[];
}

/** GET /api/statement/subcontractor/[id]?from&to */
export interface SubcontractorStatementResponse {
  subcontractor?: { id: number; name: string; subCode: string };
  rows: StatementRow[];
  totals: StatementTotals & SubcontractorRetentionDisplay;
  dateFrom: string;
  asOf: string;
  retentionNeedsReconciliation: boolean;
  invalidRetentionDates: boolean;
  grossIncomplete: boolean;
  undatedMovementCount: number;
}

/** هدف فتح شاشة الكشوفات مسبق التعبئة */
export interface StatementTarget {
  kind: "contract" | "customer" | "subcontractor";
  id: number;
}

// ==================== التقارير ====================

export type ReportCellValue = string | number;

/** عقد تقرير موحد: GET /api/reports/{key} → {title, heads, rows, numberCols, accentRows?, totals?, note?} */
export interface ReportResponse {
  title: string;
  heads: string[];
  rows: ReportCellValue[][];
  numberCols: number[];
  accentRows?: number[];
  presentation?: ReportPresentation;
  totals?: ReportCellValue[] | Record<string, ReportCellValue>;
  note?: string;
  /** (جولة 9 — R9-b) رابط عرضي أسفل التقرير — يفتح شاشة مقصودة */
  link?: { action: string; label: string };
}

// ==================== المتابعة ====================

export interface FollowupDueRow {
  contractId?: number;
  contractNumber: string;
  customerName: string;
  remaining: number;
  daysDiff?: number;
  title?: string;
}

export interface FollowupOverdueRow {
  contractId?: number;
  contractNumber: string;
  customerName: string;
  remaining: number;
  daysSince: number;
  lastReceiptDate?: string;
}

export interface FollowupExpiringRow {
  contractId?: number;
  contractNumber: string;
  customerName: string;
  endDate: string;
  daysLeft: number;
  /** مستوى التنبيه من تدرّج أيام الإعدادات (أصغر حدّ ≥ المتبقي) */
  tier: FollowupExpiryTier;
}

export interface FollowupBaseEndRow {
  contractId?: number;
  contractNumber: string;
  customerName?: string;
  baseEnd: string;
  daysLeft: number;
}

/** صف «تمديد إشراف»: أساس الإشراف انتهى والتمديد ساري */
export interface FollowupExtensionRow {
  contractId?: number;
  contractNumber: string;
  customerName: string;
  baseEnd: string;
  actualEnd?: string;
  supMonthly: number;
}

/** صف تنبيه مراحل التنفيذ: متأخر (over) أو قارب (left) */
export interface FollowupExecutionRow {
  contractId?: number;
  contractNumber: string;
  customerName: string;
  stageName: string;
  kind: "overdue" | "near";
  daysIn: number;
  expected: number;
  over?: number;
  left?: number;
}

export type FollowupExpiryTier = "deep" | "warn" | "info";

/** إعدادات المتابعة المُعادة من الخادم */
export interface FollowupSettings {
  collectionAlertDays: number;
  expiryWindow: number;
}

/** GET /api/followup */
export interface FollowupNoPlanRow {
  contractId: number;
  contractNumber: string;
  customerName: string;
  remaining: number;
}

/** GET /api/followup */
export interface FollowupResponse {
  generatedAt: string;
  today: string;
  settings: FollowupSettings;
  dueNowTotal: number;
  dueNow: FollowupDueRow[];
  /** (جولة 4 — P1-6) عقود بلا خطة دفعات — حالة واضحة بلا مبلغ زائف في المستحق الآن */
  noPlan: FollowupNoPlanRow[];
  overdueCollections: FollowupOverdueRow[];
  expiring: FollowupExpiringRow[];
  nearBaseEnd: FollowupBaseEndRow[];
  extension: FollowupExtensionRow[];
  execution: FollowupExecutionRow[];
}

// ==================== البحث الشامل ====================

export type ArchiveSearchTarget = { customerId: number; contractId: number } & (
  { kind: "contract" } | { kind: "boq" | "execution" | "claim"; id: number }
  | { kind: "certificate"; id: number; subContractId: number }
);

export interface SearchItem {
  id: number;
  title: string;
  subtitle?: string;
  contractId?: number;
  archiveTarget?: ArchiveSearchTarget;
}

export interface SearchGroup {
  type: string;
  label: string;
  items: SearchItem[];
}

/** GET /api/search?q=&limit=8 */
export interface SearchResponse {
  groups: SearchGroup[];
}

// ==================== المستخدمون والصلاحيات ====================

export interface UserListItem extends User {
  active: boolean;
}

export interface UsersResponse {
  users: UserListItem[];
}

export interface PermissionCatalogItem {
  key: string;
  label: string;
  group: string;
}

/** استجابة GET /api/users/[id]/permissions */
export interface PermissionsResponse {
  user: User;
  catalog: PermissionCatalogItem[];
  permissions: { permKey: string; allowed: boolean }[];
}

// ==================== الملاحق (الأوامر التغييرية) ====================

/** حالة الملحق حرفيًا من المخطط: مسودة|تحت المراجعة|معتمد|ملغى */
export const ADDENDUM_STATUSES = ["مسودة", "تحت المراجعة", "معتمد", "ملغى"] as const;

/** شارة نوع الملحق: «عقد إضافي» teal / «أمر تغييري» سماوي */
export const ADDENDUM_TYPE_BADGE: Record<string, string> = {
  "عقد إضافي": "bg-status-info-bg text-status-info",
  "أمر تغييري": "bg-status-warn-bg text-status-warn",
};

export const ADDENDUM_TYPES = ["عقد إضافي", "أمر تغييري"] as const;

/** صف ملحق في قائمة العقد — GET /api/contracts/[id]/addendums */
export interface AddendumRow {
  id: number;
  addendumNumber: string;
  addendumType: string;
  adate: string;
  reason: string;
  description?: string;
  amountAdd: number;
  amountDeduct: number;
  net: number;
  status: string;
  approvedDate?: string;
  cancelReason?: string;
  itemsCount: number;
  side: string; // client | sub
  subContractId?: number | null;
  /** هل يمكن تعديله (مسودة/تحت المراجعة — من الخلفي) */
  editable?: boolean;
}

export interface AddendumsResponse {
  items: AddendumRow[];
}

/** جزء (بند) من ملحق — GET /api/addendums/[id] */
export interface AddendumPart {
  id: number;
  action: string; // add | delete | unlink
  refKind: string; // boq | plan | stage
  refId: number;
  boqItemId?: number | null;
  description: string;
  qty: number;
  unit?: string;
  unitPrice: number;
  amount: number;
  applied: boolean;
  createdItemId?: number;
  restoreDeletedBy?: number;
  /** تاريخ الدفعة لأجزاء plan (من الخلفي) */
  dueDate?: string;
  /** وصف العنصر المرجعي (من الخلفي) */
  refLabel?: string;
}

export interface AddendumDetailResponse {
  /** مفتاح المفرد «addendum» من الخلفي (نقبل «item» احتياطًا) */
  item?: AddendumRow;
  addendum?: AddendumRow;
  items: AddendumPart[];
}

// ==================== المطالبات ====================

/** صف مطالبة — GET /api/claims */
export interface ClaimRow {
  id: number;
  claimNumber: string;
  direction: string; // out | in
  contract: { id: number; contractNumber: string; contractName?: string; customerId: number; customerName?: string; customer: { id: number; name: string } | null };
  subContract?: { id: number; title?: string; amount?: number } | null;
  title: string;
  amount: number;
  dueDate: string;
  status: string;
  postponedUntil: string;
  voucherRef: string;
  notes: string;
}

export interface ClaimsResponse {
  claims: ClaimRow[];
  counters?: Record<string, number>;
  totals?: { count: number; openAmount: number; doneAmount: number; overdueCount: number; overdueAmount: number };
}

// ==================== العُهد ====================

/**
 * حساب عهدة = Account(accountRole='custody') في الدليل الموحد (Task 105) — الرصيد محسوب لحظيًا:
 * balance = handed (تسليم) − spent (تصفية) − returned (إرجاع). القاعدة 8.
 */
export interface CustodyAccountItem {
  id: number;
  name: string;
  parentId?: number | null;
  /** المسار الكامل مثل «مصروفات / العُهد / عهدة عامة» (من الخلفي إن وُجد) */
  fullPath?: string;
  isActive: boolean;
  balance: number;
  handed: number;
  spent: number;
  returned: number;
  children?: CustodyAccountItem[];
}

export interface CustodyAccountsResponse {
  items: CustodyAccountItem[];
  /** Task 105 — مسار custody/accounts يعيد accounts (شجرة مسطّحة) — يُقبل أي من المفتاحين */
  accounts?: CustodyAccountItem[];
}

/** نوع حركة دفتر العهدة: handover تسليم | settlement تصفية | return إرجاع */
export type CustodyLedgerKind = "handover" | "settlement" | "return";

export const CUSTODY_KIND_LABEL: Record<string, string> = {
  handover: "تسليم",
  settlement: "تصفية",
  return: "إرجاع",
};

/** شارة لون حركة العهدة: تسليم amber / تصفية sky / إرجاع teal */
export const CUSTODY_KIND_BADGE: Record<string, string> = {
  handover: "bg-status-warn-bg text-status-warn",
  settlement: "bg-status-info-bg text-status-info",
  return: "bg-status-done-bg text-status-done",
};

/** صف دفتر حركة العهدة — balance التراكمي من الخلفي إن وُجد وإلا يُحسب محليًا */
export interface CustodyLedgerRow {
  voucherId: number;
  voucherNumber: string;
  vtype: string;
  vdate: string;
  amount: number;
  kind: CustodyLedgerKind | string;
  groupRef?: string | null;
  description?: string;
  balance?: number;
}

export interface CustodyLedgerResponse {
  rows: CustodyLedgerRow[];
  balance: number;
}

/** مرجع التصفية PAY-GRP-YYYYMMDD-NNN — التصفية لا تصرف نقدًا جديدًا (توزيع مبلغ سبق صرفه) */
export interface CustodySettlementItem {
  ref: string;
  vdate: string;
  custodyAccountId: number;
  custodyName: string;
  total: number;
  linesCount: number;
  description?: string;
}

export interface CustodySettlementsResponse {
  items: CustodySettlementItem[];
  /** Task 105 — مسار settlements يعيد settlements — يُقبل أي من المفتاحين */
  settlements?: CustodySettlementItem[];
}

/** بند تصفية — كل بند سند PV مستقل تحت مرجع المجموعة نفسه */
export interface CustodySettlementLine {
  id?: number;
  voucherId?: number;
  voucherNumber?: string;
  vdate?: string;
  amount: number;
  /** الحساب المحاسبي للبند في الدليل الموحد (Task 105) */
  accountId?: number | null;
  /** اسم الحساب عند التسجيل */
  accountSnapshot?: string | null;
  customerId?: number | null;
  customerName?: string;
  contractId?: number | null;
  contractNumber?: string;
  description?: string;
  cancelled?: boolean;
}

export interface CustodySettlementDetailResponse {
  item: CustodySettlementItem;
  lines: CustodySettlementLine[];
}

/** GET /api/custody/overview — بطاقات علوية ولوحة العهد المعلقة */
export interface CustodyOverviewItem {
  accountId: number;
  name: string;
  balance: number;
  lastHandover?: string | null;
  lastSettlement?: string | null;
  settlementsCount: number;
}

export interface CustodyOverviewResponse {
  items: CustodyOverviewItem[];
  /** Task 105 — custodyOverview يعيد accounts — يُقبل أي من المفتاحين */
  accounts?: CustodyOverviewItem[];
}

// ==================== الفواتير (Task 107 — بنود + حالة سداد + قيد آلي) ====================

export type InvoiceStatus = "unpaid" | "partial" | "paid" | "void";

/** صف قائمة الفواتير — المسدد والمتبقي والحالة مشتقة من سندات القبض (مصدر واحد) */
export interface InvoiceRow {
  id: number;
  invoiceNo: number;
  invoiceNumber: string;
  /** Authenticated invoice-list response: eligible for the isolated local R3A trial. */
  r3aTrialPreview?: boolean;
  customerId: number;
  customerName: string;
  contractId: number | null;
  contractHistoryReadOnly?: boolean;
  contractNumber: string | null;
  contractName: string | null;
  invoiceDate: string;
  dueDate: string;
  description: string;
  subtotal: number;
  discountTotal: number;
  total: number;
  paidAmount: number;
  remaining: number;
  /** (جولة 4 — P1-7) المحتجز المعلق = retentionAmount − المفرج عنه */
  pendingRetention?: number;
  /** (جولة 4 — P1-7) المتبقي المستحق الآن = total − المسدد − المحتجز المعلق */
  remainingNow?: number;
  /** المرحلة (أ) — المحتجزات والدفعة المقدمة (docs/retention-subipc-advance-design.md §1/§2) */
  retentionRate?: number;
  retentionAmount?: number;
  retentionReleased?: boolean;
  advanceRecovered?: number;
  netDue?: number;
  status: InvoiceStatus;
  /** ز2 — ولاية الاعتماد (docs/boq-state-timeline-design.md §3): مسودة | مقدم | معتمد */
  state?: string;
  submitBy?: string;
  submitAt?: string;
  approveBy?: string;
  approveAt?: string;
  legacy: boolean;
  entryId: number | null;
  entryNo: number | null;
  notes: string;
  createdAt?: string;
}

export interface InvoicesResponse {
  invoices: InvoiceRow[];
}

/** بند فاتورة (تفاصيل/إصدار) */
export interface InvoiceItemRow {
  description: string;
  quantity: number;
  unitPrice: number;
  discountPct: number;
  lineTotal: number;
}

/** سند سداد مرتبط بفاتورة */
export interface InvoicePaymentRow {
  id: number;
  voucherId: number;
  voucherNumber: string;
  vdate: string;
  method: string;
  amount: number;
  cancelled: boolean;
}

export interface InvoiceDetailResponse {
  invoice: InvoiceRow & {
    customerPhone?: string;
    customerCode?: string;
    voidReason?: string;
  };
  items: (InvoiceItemRow & { id: number })[];
  payments: InvoicePaymentRow[];
  entry: { id: number; entryNo: number; status: string; entryDate: string } | null;
  financials: { current: number; invoiced: number; remaining: number } | null;
}

// ==================== البوابة المالية ====================

/**
 * تصنيف عملية البوابة — القاعدة 9: المطابقة الآلية بالهاتف/الاسم/الرابط ضد سندات القبض فقط؛
 * mine = شركتنا (مطابق) / other = الشركة الأخرى / unmarked = غير مصنّف.
 */
export type GatewayOpStatus = "mine" | "other" | "unmarked";

export const GATEWAY_STATUS_LABEL: Record<string, string> = {
  mine: "لنا",
  other: "شركة أخرى",
  unmarked: "غير مصنّفة",
};

/** شارة الحالة: لنا أخضر / أخرى برتقالي / غير مصنّفة رمادي */
export const GATEWAY_STATUS_BADGE: Record<string, string> = {
  mine: "bg-status-info-bg text-status-info",
  other: "bg-status-warn-bg text-status-warn",
  unmarked: "bg-status-done-bg text-status-done",
};

/** حالة يوم التصفية: done مطابق / pending معلق / late متأخر / diff فرق */
export const CLEARING_STATUS_BADGE: Record<string, string> = {
  done: "bg-status-done-bg text-status-done",
  pending: "bg-status-info-bg text-status-info",
  late: "bg-status-danger-bg text-status-danger",
  diff: "bg-status-warn-bg text-status-warn",
};

/** إعدادات بوابة دفع — العمولة ثابتة لكل عملية (تُخصم من مستحق الشركة الأخرى) */
export interface GatewayProfile {
  id: number;
  name: string;
  bankAccount: string;
  /** طرق دفع مفصولة بفوترة تُطابَق على vouchers.method */
  methods: string;
  /** T+N — أيام التأجيل للتحصيل الفعلي */
  lagDays: number;
  /** عمولة ثابتة لكل عملية */
  feeFixed: number;
  tolerance: number;
  /** أيام التأخير المسموحة قبل «متأخرة التسديد» */
  lateDays: number;
  isActive: boolean;
  methodsList?: string[];
}

export interface GatewayProfilesResponse {
  profiles: GatewayProfile[];
}

/** صف عملية بوابة — GET /api/gateway/ops (مفتاح ops) */
export interface GatewayOpRow {
  id: number;
  gateway: string;
  opDate: string;
  phone: string;
  amount: number;
  ref?: string;
  status: GatewayOpStatus | string;
  statusLabel?: string;
  receiptNo?: string | null;
  customer?: string | null;
  batch?: string;
  classifiedManual?: boolean;
  distributed: boolean;
  distributedAt?: string | null;
  /** 1 محوَّلة / 0 معلقة / 2 ملغاة / −1 فاشلة / null مجهول */
  gwPaid?: number | null;
  gwPaidDate?: string;
  /** تاريخ الاستحقاق الفعلي T+N */
  effectiveDate?: string;
  fee?: number;
  net?: number;
  paidAllocated?: number;
  remainingNet?: number;
  paidTransferId?: number;
  /** مقفلة = موزعة أو لها تخصيص تسديد — لا تصنيف ولا توزيع بعدها */
  locked?: boolean;
}

export interface GatewayOpsResponse {
  ops: GatewayOpRow[];
  totals?: { count: number; amount: number; net: number };
}

/** نتيجة معالجة ملف التسديد — POST /api/gateway/settlement-file (تثبيت تراكمي + مطابقة آلية) */
export interface GatewaySettlementFileResult {
  received?: number;
  inserted: number;
  updated?: number;
  ignoredLocked?: number;
  matched: number;
  summary?: {
    mine: { count: number; amount: number };
    other: { count: number; amount: number };
    unmarked: { count: number; amount: number };
    total: { count: number; amount: number };
  };
  checklist?: string[];
  skipped?: number;
  skipReasons?: string[];
}

/** سطر بنك — إيداع من كشف حساب */
export interface GatewayBankLine {
  id: number;
  cdate: string;
  amount: number;
  descr?: string;
  bankAccount?: string;
  batch?: string;
}

export interface GatewayBankLinesResponse {
  lines: GatewayBankLine[];
  totals?: { count: number; amount: number };
}

/** يوم تصفية لكل (بوابة، يوم) — التصفية اليومية ثلاثية sys×gw×bank (القاعدة 9) */
export interface GatewayClearingRow {
  gateway: string;
  day: string;
  /** سيستم: سندات القبض بطرق البوابة */
  sys: number;
  /** البوابة: الموزَّعة لنا/للأخرى */
  g_mine: number;
  g_other: number;
  n_mine: number;
  n_other: number;
  /** الفرق: متوقع − بنك فعلي */
  gap: number;
  /** متوقع للبنك بعد العمولة */
  expect: number;
  settle_date: string;
  bank_amount: number;
  bank_date: string;
  bank_descr: string;
  my_share: number;
  other_share: number;
  status: "done" | "pending" | "late" | "diff" | string;
  statusLabel: string;
}

export interface GatewayDailyClearingResponse {
  rows: GatewayClearingRow[];
  totals?: Record<string, number>;
  from?: string;
  to?: string;
}

/** GET /api/gateway/summary — بطاقات KPI العلوية (late = أيام تصفية متأخرة آخر 60 يومًا) */
export interface GatewaySummaryResponse {
  total: { count: number; amount: number };
  collected: { count: number; amount: number };
  pendingT1: { count: number; amount: number };
  collectedToday: { count: number; amount: number };
  late: GatewayClearingRow[];
  lateLabel?: string;
}

// ==================== الشركة الأخرى ====================

/**
 * تسديد الشركة الأخرى لا ينشئ أي سند (القاعدة 9) — توزيع على صافي العمليات
 * (gross − fee) جزئيًا عبر transfer_op_allocs.
 */
export interface OtherDueItem {
  opId: number;
  gateway?: string;
  opDate: string;
  phone: string;
  customer?: string;
  ref?: string;
  gross: number;
  fee: number;
  net: number;
  paidAllocated: number;
  remaining: number;
}

export interface OtherDueItemsResponse {
  items: OtherDueItem[];
  totals?: { count: number; gross: number; fees: number; net: number; paid: number; remaining: number };
}

export interface OtherTransferItem {
  id: number;
  tdate: string;
  amount: number;
  method?: string;
  ref?: string;
  notes?: string;
  /** المخصص من التحويل على عمليات */
  alloc?: number;
  /** غير المخصص «دفعة على الحساب» */
  unalloc?: number;
  nOps?: number;
  dates?: string[];
  /** open على الحساب | partial جزئي | full مخصص كامل */
  status?: "open" | "full" | "partial" | string;
  allocs?: { opId: number; amount: number; opDate: string; customer: string; phone: string; gateway: string }[];
}

export interface OtherTransfersResponse {
  transfers: OtherTransferItem[];
  totals?: { count: number; amount: number; alloc: number; unalloc: number };
}

/** GET /api/other-company/balance — الرصيد = الافتتاحي + المستحق الصافي − المسدد (سالب = فروقات عمولة لصالحنا) */
export interface OtherBalanceResponse {
  opening?: { amount: number; note?: string; updatedAt?: string };
  dues: number;
  paid: number;
  remaining: number;
  side?: { duesTotal?: number; grossDue?: number; feesTotal?: number } & Record<string, unknown>;
}

/** GET/PUT /api/other-company/opening — رصيد افتتاحي (سالب مرفوض) */
export interface OtherOpeningResponse {
  opening: number;
}

/** ماذا غطى التسديد — GET /api/other-company/transfers/[id]/coverage */
export interface OtherTransferCoverageResponse {
  transfer?: OtherTransferItem;
  ops?: { id: number; opDate: string; gateway?: string; customer?: string; phone?: string; gross: number; net: number; alloc: number }[];
  groups?: { date: string; n: number; gross: number; net: number; paid: number }[];
  totals?: Record<string, unknown>;
}

/** سطر دفتر الشركة الأخرى — مستحق (plus) أو تسديد (minus) برصيد تراكمي */
export interface OtherLedgerRow {
  date: string;
  kind: "due" | "pay" | string;
  text?: string;
  gateway?: string;
  plus: number;
  minus: number;
  tid?: number;
  balance?: number;
}

export interface OtherLedgerResponse {
  opening?: { amount: number; note?: string };
  /** رصيد أول الفترة (شامل الافتتاحي) */
  prior?: number;
  lines: OtherLedgerRow[];
  totalPlus?: number;
  totalMinus?: number;
  end?: number;
}

export interface OtherDailySettlementRow {
  day: string;
  n?: number;
  gross?: number;
  fees?: number;
  /** المستحق الصافي لليوم */
  net: number;
  paid: number;
  remaining?: number;
  /** paid | partial | unpaid */
  status?: string;
  cumulative_due?: number;
  cumulative_paid?: number;
  /** الفرق التراكمي (يُحسب بالخلفي) */
  cumulative_diff?: number;
}

export interface OtherDailySettlementResponse {
  days: OtherDailySettlementRow[];
  totals?: { n?: number; gross?: number; fees?: number; net?: number; paid?: number; remaining?: number };
  transfersTotal?: number;
}

/** GET /api/other-company/running-statement — كشف يومي بالرصيد الجاري (G1) */
export interface OtherRunningStatementResponse {
  opening: number;
  prior: number;
  days: { day: string; in: number; out: number; balance: number }[];
  totalIn: number;
  totalOut: number;
  end: number;
  transfers: { id: number; tdate: string; amount: number; ref?: string | null; method?: string | null }[];
}

// ==================== المهام (المرحلة 7) ====================

export const TASK_TYPES = ["تذكير", "موعد"] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const REMIND_OPTIONS = [
  { value: 0, label: "بدون تذكير" },
  { value: 15, label: "قبل 15 دقيقة" },
  { value: 30, label: "قبل 30 دقيقة" },
  { value: 60, label: "قبل ساعة" },
  { value: 120, label: "قبل ساعتين" },
  { value: 1440, label: "قبل يوم" },
] as const;

export interface TaskItem {
  id: number;
  title: string;
  details: string;
  dueAt: string; // YYYY-MM-DD HH:mm
  remindMinutes: number;
  taskType: string; // تذكير | موعد
  status: string; // مفتوحة | منجزة
  doneAt?: string | null;
  notifiedBefore?: boolean;
  notifiedAfter?: boolean;
  customerId?: number | null;
  customerName?: string | null;
  contractId?: number | null;
  contractNumber?: string | null;
  source?: string; // يدوية | جدول الزيارات
}

export interface TasksResponse {
  /** الخلفي يرسل tasks — items احتياط وفق العقد المتوقع */
  tasks: TaskItem[];
  items?: TaskItem[];
}

/** GET /api/tasks/notifications — عناصر استحق التذكير قبل/بعد الموعد */
export interface TaskNotificationsResponse {
  before: TaskItem[];
  after: TaskItem[];
}

// ==================== الزيارات (المرحلة 7) ====================

export interface VisitStaffMember {
  id: number;
  name: string;
  phone?: string;
  active: boolean;
  sort?: number;
  /** عدد زيارات اليوم (الخلفي يرسلها بأسماء مختلفة) */
  todayVisits?: number;
  dayCount?: number;
}

export interface VisitsStaffResponse {
  staff?: VisitStaffMember[];
  items?: VisitStaffMember[];
}

/** خلية شبكة الجدولة — null عند الفراغ (شكل مرن: المفاتيح strings، والمعرف قد يأتي visitId) */
export interface VisitCell {
  id?: number;
  visitId?: number;
  customerId?: number | null;
  customerName?: string | null;
  customerCode?: string;
  // د1 — ربط الزيارات: زيارة لموقع عقد
  contractId?: number | null;
  contractNumber?: string;
  contractName?: string;
  note?: string;
  taskId?: number | null;
  taskTitle?: string;
  taskStatus?: string;
  createdBy?: string;
}

export interface VisitGridRow {
  hourSlot: string; // "08:00"
  cells: Record<string, VisitCell | null>;
}

/** صف أملس احتياطي إن أرسل الخلفي قائمة زيارات بدل شبكة */
export interface VisitFlatRow {
  id?: number;
  visitId?: number;
  hourSlot: string;
  staffId: number;
  customerId?: number | null;
  customerName?: string | null;
  // د1 — ربط الزيارات
  contractId?: number | null;
  contractNumber?: string;
  contractName?: string;
  note?: string;
  taskId?: number | null;
}

export interface VisitsDayResponse {
  date: string;
  config?: { startHour: number; endHour: number; slotMinutes: number };
  staff?: VisitStaffMember[];
  hours?: string[];
  /** شبكة صفوف جاهزة [{hourSlot, cells:{staffId: cell|null}}] */
  grid?: VisitGridRow[];
  /** أو خريطة {hourSlot: {staffId: cell}} */
  cells?: Record<string, Record<string, VisitCell | null>>;
  /** أو قائمة زيارات مسطّحة */
  visits?: VisitFlatRow[];
  items?: VisitFlatRow[];
  total?: number;
  /** إن أرسل الخلفي تنبيه تعارض/ملاحظة على مستوى اليوم */
  warning?: string;
}

// ==================== التعليقات (المرحلة 7) ====================

export const COMMENT_KINDS = ["عام", "مالية", "بلدية", "قانونية", "تنفيذ", "مستندات", "اتصال"] as const;
export const COMMENT_PRIORITIES = ["عادي", "مهم", "عاجل"] as const;
export const COMMENT_STATUSES = ["مفتوح", "تم", "مؤجل", "ملغى"] as const;

export const COMMENT_PRIORITY_BADGE: Record<string, string> = {
  "عاجل": "bg-status-danger-bg text-status-danger",
  "مهم": "bg-status-warn-bg text-status-warn",
  "عادي": "bg-status-done-bg text-status-done",
};

export const COMMENT_STATUS_BADGE: Record<string, string> = {
  "مفتوح": "bg-status-info-bg text-status-info",
  "تم": "bg-status-done-bg text-status-done",
  "مؤجل": "bg-status-warn-bg text-status-warn",
  "ملغى": "bg-status-done-bg text-status-done",
};

export interface CommentItem {
  id: number;
  customerId: number;
  customerName?: string | null;
  contractId?: number | null;
  contractNumber?: string | null;
  body: string;
  author: string;
  createdBy?: string; // username للتدقيق (يحدد صاحب التعليق)
  createdAt: string;
  pinned: boolean;
  editedAt?: string | null;
  editor?: string | null;
  kind: string;
  priority: string;
  status: string;
  tags: string; // مفصولة بفواصل
  followupDate: string; // YYYY-MM-DD أو ""
  isDeleted?: boolean;
  deletedAt?: string | null;
  deleteReason?: string | null;
  source?: string;
}

export interface CommentsResponse {
  /** الخلفي يرسل comments — items احتياط وفق العقد المتوقع */
  comments: CommentItem[];
  items?: CommentItem[];
  count?: number;
  summary?: { total?: number; open?: number; urgent?: number; due?: number };
}

// ==================== الحوكمة: التدقيق والنسخ وإدارة البيانات (المهمة 15) ====================

export interface AuditItem {
  id: number;
  ts: string;
  username: string;
  action: string;
  entityType: string;
  entityId: number;
  entityName: string;
  oldStatus: string;
  newStatus: string;
  reason: string;
}

export interface AuditResponse {
  items: AuditItem[];
  total: number;
}

export type BackupKind = "db" | "full" | "safety";

export interface BackupItem {
  fileName: string;
  kind: BackupKind;
  username: string;
  sizeKB: number;
  createdAt: string;
  exists: boolean;
}

export interface BackupsResponse {
  items: BackupItem[];
}

export interface BackupCreateResponse {
  created: boolean;
  fileName: string;
  message?: string;
}

export interface BackupRestoreResponse {
  restored: boolean;
  safetyFile: string;
  message: string;
}

export interface PurgeTreeItem {
  key: string;
  label: string;
  count: number;
}

export interface PurgePreviewResponse {
  preview: boolean;
  kind: "contract" | "customer";
  id: number;
  label: string;
  tree: PurgeTreeItem[];
  total: number;
}

export interface PurgeExecuteResponse {
  purged: boolean;
  auditId: number;
  label: string;
  counts: Record<string, number>;
  filesRemoved?: number;
  message: string;
}

export interface PurgeAuditItem {
  id: number;
  purgedAt: string;
  purgedBy: string;
  entity: string;
  entityId: number;
  label: string;
  reason: string;
  snapshotSize: number;
}

export interface PurgeAuditResponse {
  items: PurgeAuditItem[];
  total: number;
}

export interface FullResetResponse {
  reset: boolean;
  deleted: Record<string, number>;
  total: number;
  message: string;
}

export const BACKUP_KIND_LABEL: Record<BackupKind, string> = {
  db: "قاعدة البيانات",
  full: "كاملة",
  safety: "أمان",
};

export const PURGE_KIND_LABEL: Record<string, string> = {
  contract: "عقد",
  customer: "عميل",
  full_reset: "إعادة ضبط",
};

// ==================== أدوات مشتركة ====================

/** استخراج رسالة عربية من خطأ API/شبكة */
export function errMessage(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  return "حدث خطأ غير متوقع";
}
