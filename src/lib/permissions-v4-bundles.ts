import { MODULE_CATALOG } from "./modules-catalog";
import { isSuperRole, PERMISSIONS, roleDefaultAllowed } from "./permissions-catalog";

export const BUNDLE_MODULES = ["accounting", "contracting", "consulting", "hr", "warehouses", "sales", "maintenance", "crm", "purchase"] as const;
export type BundleModule = typeof BUNDLE_MODULES[number];
export type ModuleState = "core" | "active" | "archive" | "inactive";
export type BundleSelections = Partial<Record<BundleModule, BundleLevel>>;
export const BUNDLE_LEVELS = ["none", "reader", "operator", "manager"] as const;
export type BundleLevel = typeof BUNDLE_LEVELS[number];

export const MODULE_LABELS = Object.fromEntries(MODULE_CATALOG.map(({ code, name }) => [code, name])) as Record<BundleModule, string>;
export const MODULE_STATE_LABELS: Record<ModuleState, string> = {
  core: "الأساس", active: "مفعّل", archive: "متوقف · أرشيف فقط", inactive: "غير مفعّل",
};
export const LEVEL_LABELS: Record<BundleModule, readonly [string, string, string, string]> = {
  accounting: ["بلا وصول", "مراجع مالي", "محاسب", "محاسب رئيسي"],
  contracting: ["بلا وصول", "قارئ مقاولات", "مستخدم مقاولات", "مدير مقاولات"],
  consulting: ["بلا وصول", "قارئ استشارات", "مستخدم استشارات", "مدير استشارات"],
  hr: ["بلا وصول", "قارئ موارد بشرية", "مستخدم موارد بشرية", "مدير موارد بشرية"],
  warehouses: ["بلا وصول", "قارئ مخازن", "أمين مخزن", "مدير مخازن"],
  sales: ["بلا وصول", "قارئ مبيعات", "مستخدم مبيعات", "مدير مبيعات"],
  maintenance: ["بلا وصول", "قارئ صيانة", "مستخدم صيانة", "مدير صيانة"],
  crm: ["بلا وصول", "قارئ فرص", "مستخدم فرص", "مدير فرص"],
  purchase: ["بلا وصول", "قارئ شراء", "مستخدم شراء", "مدير شراء"],
};

export function moduleStates(rows: readonly { code: string; status: string }[]): Record<BundleModule, ModuleState> {
  const byCode = new Map(rows.map(row => [row.code, row.status]));
  const result = {} as Record<BundleModule, ModuleState>;
  for (const code of BUNDLE_MODULES) {
    const status = byCode.get(code);
    result[code] = code === "accounting" ? "core"
      : status === "active" ? "active"
        : code === "contracting" && status === "disabled" ? "archive" : "inactive";
  }
  return result;
}

export function selectableLevels(state: ModuleState): readonly BundleLevel[] {
  return state === "inactive" ? ["none"] : state === "archive" ? ["none", "reader"] : BUNDLE_LEVELS;
}

export type LegacyGrant = { key: string; label: string; allowed: boolean; source: "protected" | "override" | "default"; explicit: boolean | null };
export type LegacyOverride = { permKey: string; allowed: boolean };

// Mirrors current known-key evaluation. Unknown stored keys stay visible as unresolved;
// neither permission labels nor a screen-level grant prove server coverage of an operation.
export function legacyConfiguredGrants(role: string, overrides: readonly LegacyOverride[]): LegacyGrant[] {
  const explicit = new Map(overrides.map(row => [row.permKey, row.allowed]));
  const known = new Set(PERMISSIONS.map(p => p.key));
  const protectedRole = isSuperRole(role);
  return [...PERMISSIONS, ...overrides.filter(row => !known.has(row.permKey)).map(row => ({ key: row.permKey, label: row.permKey }))]
    .map(({ key, label }) => {
      const value = explicit.get(key);
      const source = protectedRole ? "protected" : value == null ? "default" : "override";
      return { key, label, allowed: protectedRole || (value ?? roleDefaultAllowed(role, key)), source, explicit: value ?? null };
    });
}

// Ownership for presentation only. Shared or coarse legacy keys never become new grants.
const legacyByModule: Record<BundleModule, readonly string[]> = {
  accounting: ["screen_customers", "screen_vouchers", "screen_receipts", "screen_payments", "screen_custody", "screen_invoices", "screen_gateway", "screen_clearing", "screen_statement", "screen_chart_of_accounts", "screen_journal_entries", "screen_ledger", "screen_fiscal_close", "screen_financial_statements", "screen_bank_recon", "screen_zakat_xbrl", "report_customers_balances", "report_vouchers", "report_expenses", "report_cashflow", "report_journal", "report_gateway_summary", "action_add_voucher", "action_edit_voucher", "action_cancel_voucher", "action_edit_voucher_desc", "action_print_statement"],
  contracting: ["screen_contracts", "screen_subcontractors", "screen_tasks", "screen_visits", "screen_archive", "screen_followup", "screen_claims", "screen_projects", "report_stage_dues", "report_supervision_delays", "report_subcontractors", "report_contracts", "report_execution", "action_add_contract", "action_edit_contract", "action_cancel_contract", "action_add_payment", "action_edit_payment", "action_addendum_approve", "action_claim_manage", "action_stage_advance", "action_add_subcontractor", "action_supervision_waive", "action_change_status"],
  consulting: ["screen_consulting"], hr: ["screen_hr"], warehouses: ["screen_warehouses"], sales: ["screen_sales"],
  maintenance: ["screen_maintenance"], crm: ["screen_opportunities", "report_prospects"], purchase: ["screen_purchase"],
};
const legacyOwners = new Map(Object.entries(legacyByModule).flatMap(([module, keys]) => keys.map(key => [key, module as BundleModule] as const)));
export function legacyModuleFor(key: string): BundleModule | undefined { return legacyOwners.get(key); }

const NAV_TO_BUNDLE: Readonly<Record<string, BundleModule>> = {
  accounting: "accounting", clients: "accounting", qc: "contracting", projects: "contracting", subs: "contracting",
  consulting: "consulting", hr: "hr", warehouses: "warehouses", sales: "sales", maintenance: "maintenance",
  opportunities: "crm", purchase: "purchase",
};
export function permissionsModuleForNav(navModule: string | undefined): BundleModule | undefined {
  return navModule && Object.hasOwn(NAV_TO_BUNDLE, navModule) ? NAV_TO_BUNDLE[navModule] : undefined;
}

export function canOpenPermissionsPreview(user: { role?: string; companyId?: number | null; homeCompanyId?: number | null }): boolean {
  return user.role === "admin" && typeof user.companyId === "number" && user.companyId > 0 && user.companyId === user.homeCompanyId;
}
