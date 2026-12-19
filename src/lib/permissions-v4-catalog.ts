import type { BundleLevel, BundleModule } from "./permissions-v4-bundles";
import type { EntityDefinition, Grant, Operation, PolicyCatalog, Scope } from "./permissions-v4-policy";

const company = ["company"] as const;
const owned = ["own", "company"] as const;
function entity(module: BundleModule, label: string, operations: readonly Operation[], fields?: EntityDefinition["fields"], byOperation: EntityDefinition["operations"] = {}): EntityDefinition {
  return { module, label, operations: { ...Object.fromEntries(operations.map(op => [op, company])), ...byOperation }, fields };
}

/** Candidate vocabulary for the read-only planner, not a declaration of route enforcement. */
export const V4_CATALOG: PolicyCatalog = {
  customers: entity("accounting", "العملاء الأساسيون", ["read", "create", "update", "delete"]),
  serviceInvoices: entity("accounting", "فواتير الخدمات", ["read", "create", "update", "cancel", "print"]),
  vouchers: entity("accounting", "سندات الخزينة", ["read", "create", "update", "cancel", "print"]),
  financialStatements: entity("accounting", "الدفاتر والقوائم المالية", ["read", "export", "print"]),
  journal: entity("accounting", "القيود اليومية", ["read", "create", "update", "post", "reverse", "export"]),
  financialPeriods: entity("accounting", "الفترات المالية", ["read", "close"]),
  bankRecon: entity("accounting", "التسوية البنكية", ["read", "create", "update"], { bankAccount: "بيانات الحساب البنكي" }),
  contracts: entity("contracting", "عقود المقاولات", ["read", "create", "update", "cancel", "export", "print"], { cost: "التكلفة", profit: "الربحية" }),
  claims: entity("contracting", "المطالبات", ["read", "create", "update", "approve", "cancel", "export", "print"]),
  boq: entity("contracting", "جداول الكميات", ["read", "create", "update", "export", "print"], { cost: "التكلفة" }),
  subcontractors: entity("contracting", "مقاولو الباطن وكشوفهم", ["read", "create", "update", "export", "print"], { cost: "التكلفة" }),
  subCertificates: entity("contracting", "شهادات الباطن", ["read", "create", "update", "approve", "cancel", "print"]),
  projects: entity("contracting", "المشاريع ومراحل التنفيذ", ["read", "create", "update"]),
  consultProjects: entity("consulting", "مشاريع الاستشارات", ["read", "create", "update"]),
  consultAssignments: entity("consulting", "الإسنادات الهندسية", ["read", "create", "update"]),
  consultHours: entity("consulting", "الساعات الهندسية", ["read", "create", "update"]),
  employees: entity("hr", "ملفات الموظفين", ["read", "create", "update"], { pay: "الأجر", bankAccount: "الحساب البنكي" }),
  attendance: entity("hr", "الحضور", ["read", "create", "update", "export"]),
  leaves: entity("hr", "الإجازات", ["read", "create", "update", "approve"]),
  payroll: entity("hr", "مسير الرواتب", ["read", "create", "update", "approve", "export"], { pay: "الراتب", bankAccount: "الحساب البنكي" }),
  stockItems: entity("warehouses", "الأصناف والأرصدة", ["read", "create", "update", "export"], { cost: "التكلفة" }),
  stockDocs: entity("warehouses", "الأذون المخزنية والجرد", ["read", "create", "update", "approve", "cancel", "print"], { cost: "التكلفة" }),
  warehouseSetup: entity("warehouses", "المستودعات", ["read", "create", "update"]),
  salesQuotes: entity("sales", "عروض أسعار المبيعات", ["read", "create", "update", "cancel", "print"], { cost: "التكلفة" }),
  pos: entity("sales", "نقطة البيع", ["read", "create", "cancel", "print"]),
  maintenanceContracts: entity("maintenance", "عقود الصيانة", ["read", "create", "update"], { cost: "التكلفة" }),
  workOrders: entity("maintenance", "أوامر العمل", ["read", "create", "update", "cancel"], { cost: "التكلفة" }),
  preventivePlans: entity("maintenance", "خطط الصيانة الوقائية", ["read", "create", "update"]),
  opportunities: entity("crm", "فرص البيع", ["read", "create", "update", "delete"], { expectedAmount: "المبلغ المتوقع" }, { read: owned, update: owned }),
  suppliers: entity("purchase", "الموردون", ["read", "create", "update"], { bankAccount: "الحساب البنكي" }),
  purchaseRequests: entity("purchase", "طلبات الشراء والمفاضلة", ["read", "create", "update", "approve", "cancel"]),
  purchaseOrders: entity("purchase", "أوامر الشراء", ["read", "create", "update", "approve", "cancel", "print"], { cost: "التكلفة" }),
};

const g = (entity: string, operation: Operation, scope: Scope = "company"): Grant => ({ entity, operation, scope });
const read = (...entities: string[]) => entities.map(entity => g(entity, "read"));
const draft = (...entities: string[]) => entities.flatMap(entity => [g(entity, "create"), g(entity, "update")]);

// No template receives export or a sensitive field by title. Templates with missing scope
// relationships intentionally omit the affected capability rather than use a broader scope.
const presets: Record<BundleModule, { reader: Grant[]; operator: Grant[]; manager: Grant[] }> = {
  accounting: { reader: read("customers", "serviceInvoices", "vouchers", "financialStatements", "journal"), operator: draft("serviceInvoices", "vouchers", "journal"), manager: read("financialPeriods", "bankRecon") },
  contracting: { reader: read("contracts", "claims", "boq", "subcontractors", "subCertificates", "projects"), operator: draft("contracts", "claims", "boq"), manager: draft("projects", "subcontractors", "subCertificates") },
  consulting: { reader: [], operator: [], manager: [...read("consultProjects", "consultAssignments", "consultHours"), ...draft("consultAssignments")] },
  hr: { reader: read("employees", "attendance", "leaves"), operator: draft("attendance", "leaves"), manager: draft("employees") },
  warehouses: { reader: [], operator: [], manager: [...read("stockItems", "stockDocs", "warehouseSetup"), ...draft("warehouseSetup", "stockDocs")] },
  sales: { reader: read("salesQuotes", "pos"), operator: [...draft("salesQuotes"), g("pos", "create")], manager: [] },
  maintenance: { reader: [], operator: [], manager: [...read("maintenanceContracts", "workOrders", "preventivePlans"), ...draft("maintenanceContracts", "workOrders", "preventivePlans")] },
  crm: { reader: [g("opportunities", "read", "own")], operator: [g("opportunities", "create"), g("opportunities", "update", "own")], manager: [g("opportunities", "read"), g("opportunities", "update")] },
  purchase: { reader: read("suppliers", "purchaseRequests", "purchaseOrders"), operator: draft("purchaseRequests", "purchaseOrders"), manager: draft("suppliers") },
};

export const PLANNER_LIMITATIONS: Partial<Record<BundleModule, string>> = {
  consulting: "نطاق الإسناد إلى حساب المستخدم يحتاج ربطاً موثقاً قبل التجربة.",
  warehouses: "نطاق المستودعات المسموحة يحتاج ربطاً موثقاً قبل التجربة.",
  sales: "التمييز بين مصادر عرض السعر ومجال الرؤية يحتاج مراجعة على الخادم.",
  maintenance: "الفني في أمر العمل ليس حساب مستخدم حالياً. لا نفترض تطابقهما ولا نستبدل الإسناد بقراءة كل الأوامر.",
  purchase: "الاستلام والسداد يحتاجان التحقق من العمليات التابعة قبل التفعيل.",
};

export function bundleGrants(module: BundleModule, level: BundleLevel): Grant[] {
  if (level === "none") return [];
  const preset = presets[module];
  return [...preset.reader, ...(level === "reader" ? [] : preset.operator), ...(level === "manager" ? preset.manager : [])];
}
