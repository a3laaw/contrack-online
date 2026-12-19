import { describe, expect, test } from "bun:test";
import { BUNDLE_LEVELS, BUNDLE_MODULES, canOpenPermissionsPreview, legacyConfiguredGrants, moduleStates, permissionsModuleForNav, selectableLevels } from "../src/lib/permissions-v4-bundles";
import { bundleGrants, V4_CATALOG } from "../src/lib/permissions-v4-catalog";
import { authorizeOperation, diffGrants, operationEditImpact, unionGrants, validPolicyGrant } from "../src/lib/permissions-v4-policy";
import { computePermissionsComparison } from "../src/lib/permissions-v4-compare";
import { roleDraftSchema, rolePilotEnvironment, rolePreviewTokenStatus, validateRoleDraft } from "../src/lib/permissions-v4-role-drafts";
import { CRM_PILOT_READ_KEY, CRM_PILOT_ROLE, crmPilotEnvironment } from "../src/lib/permissions-v4-pilot-config";
import { roleDefaultAllowed } from "../src/lib/permissions-catalog";
import { crmMembershipState, crmMembershipTransition } from "../src/lib/permissions-v4-crm-memberships";
import type { CompanyPolicy, Grant, Member, PolicyCatalog, Source } from "../src/lib/permissions-v4-policy";

const catalog: PolicyCatalog = { ...V4_CATALOG, workOrders: { module: "maintenance", label: "work orders", operations: { read: ["company", "assigned"], update: ["assigned"], export: ["company", "assigned"] }, fields: { cost: "cost" } } };
const member: Member = { id: 7, active: true, companyId: 12 };
const policy: CompanyPolicy = { active: true, companyId: 12, modules: moduleStates([{ code: "maintenance", status: "active" }, { code: "contracting", status: "active" }]), contractingReview: 2 };
const role = (grants: Grant[], id = "group", inherited = false): Source => ({ id, label: id, inherited, grants });
const read: Grant = { entity: "workOrders", operation: "read", scope: "company" };
const update: Grant = { entity: "workOrders", operation: "update", scope: "assigned" };
const exportOrder: Grant = { entity: "workOrders", operation: "export", scope: "company" };
const readCost: Grant = { ...read, field: "cost" };
const record = { companyId: 12, assignedUserIds: [7] };
function check(overrides: Partial<Parameters<typeof authorizeOperation>[0]> = {}) {
  return authorizeOperation({ catalog, member, policy, record, entity: "workOrders", operation: "read", sources: [role([read, update])], ...overrides });
}

describe("v4 permission planner", () => {
  test("nine independent modules and candidate levels only use known explicit grants", () => {
    expect(BUNDLE_MODULES).toHaveLength(9);
    for (const code of BUNDLE_MODULES) for (const level of BUNDLE_LEVELS) {
      const list = bundleGrants(code, level);
      if (level === "none") expect(list).toHaveLength(0);
      for (const grant of list) {
        expect(validPolicyGrant(V4_CATALOG, grant)).toBe(true);
        expect(V4_CATALOG[grant.entity].module).toBe(code);
        expect(grant.field).toBeUndefined();
        expect(["approve", "post", "reverse", "close", "export"]).not.toContain(grant.operation);
      }
    }
  });
  test("core always available, contracting archived only on disabled row, no other archive", () => {
    const states = moduleStates([{ code: "contracting", status: "disabled" }, { code: "hr", status: "disabled" }, { code: "maintenance", status: "active" }]);
    expect(states.accounting).toBe("core"); expect(states.contracting).toBe("archive"); expect(states.hr).toBe("inactive"); expect(states.maintenance).toBe("active");
    expect(moduleStates([]).contracting).toBe("inactive");
    expect(selectableLevels(states.contracting)).toEqual(["none", "reader"]);
    expect(selectableLevels(states.hr)).toEqual(["none"]);
  });
  test("module shortcuts resolve to the same nine central filters and never authorize administration", () => {
    const apps = ["accounting", "qc", "consulting", "hr", "warehouses", "sales", "maintenance", "opportunities", "purchase"];
    expect(apps.map(permissionsModuleForNav)).toEqual([...BUNDLE_MODULES]);
    expect(permissionsModuleForNav("projects")).toBe("contracting");
    expect(permissionsModuleForNav("subs")).toBe("contracting");
    expect(permissionsModuleForNav("settings")).toBeUndefined();
    expect(permissionsModuleForNav("toString")).toBeUndefined();
    expect(canOpenPermissionsPreview({ role: "admin", companyId: 2, homeCompanyId: 2 })).toBe(true);
    expect(canOpenPermissionsPreview({ role: "admin", companyId: 3, homeCompanyId: 2 })).toBe(false);
    expect(canOpenPermissionsPreview({ role: "developer", companyId: 2, homeCompanyId: 2 })).toBe(false);
    expect(canOpenPermissionsPreview({ role: "secretary", companyId: 2, homeCompanyId: 2 })).toBe(false);
  });
  test("server comparison distinguishes subset, expansion over an explicit legacy deny, and unknown mappings", () => {
    const states = moduleStates([{ code: "crm", status: "active" }, { code: "contracting", status: "disabled" }]);
    const compare = (overrides: { permKey: string; allowed: boolean }[]) => computePermissionsComparison({
      active: true, role: "secretary", states, legacy: legacyConfiguredGrants("secretary", overrides), draft: { crm: "reader", contracting: "reader" }, moduleVersions: { crm: "2026-12-19T07:12:13.000Z" },
    });
    const first = compare([]);
    expect(first.activation).toBe("blocked");
    const crm = first.modules.find(row => row.code === "crm");
    expect(crm?.moduleVersion).toBe("2026-12-19T07:12:13.000Z");
    expect(crm?.delta.find(item => item.operation === "read")).toMatchObject({ before: ["company"], after: ["own"], outcome: "reduced" });
    expect(first.modules.find(row => row.code === "contracting")?.delta.every(item => item.outcome === "unresolved")).toBe(true);
    const denied = compare([{ permKey: "screen_opportunities", allowed: false }]).modules.find(row => row.code === "crm");
    expect(denied?.delta.find(item => item.operation === "read")).toMatchObject({ before: [], after: ["own"], outcome: "expanded", explicitDeny: true, source: "override" });
    expect(denied?.explicitlyDenied.map(item => item.key)).toContain("screen_opportunities");
  });
  test("Contracting archive comparison preserves verified legacy history and never treats a draft write as reapproved", () => {
    const legacy = legacyConfiguredGrants("secretary", [{ permKey: "screen_contracts", allowed: true }, { permKey: "action_edit_contract", allowed: true }]);
    const make = (state: "active" | "disabled" | "never", configured = legacy) => computePermissionsComparison({
      active: true, role: "secretary", states: moduleStates(state === "never" ? [] : [{ code: "contracting", status: state }]),
      legacy: configured, draft: { contracting: state === "active" ? "operator" : state === "disabled" ? "reader" : "none" }, moduleVersions: { contracting: "2026-12-19T08:01:00.000Z" },
    });
    const operation = (result: ReturnType<typeof make>, op: string) => result.modules[0].delta.find(row => row.entity === "contracts" && row.operation === op);
    const archived = make("disabled");
    expect(archived.activation).toBe("blocked");
    expect(archived.modules[0].unresolvedSurfaces).toHaveLength(4);
    expect(operation(archived, "read")).toMatchObject({ before: ["company"], after: ["company"], outcome: "unresolved" });
    expect(operation(archived, "export")).toMatchObject({ before: ["company"], after: [], outcome: "unresolved" });
    expect(operation(archived, "update")).toMatchObject({ before: [], after: [], beforeBlock: "module" });
    expect(operation(make("never"), "read")).toMatchObject({ before: [], after: [], beforeBlock: "module" });
    expect(operation(make("active"), "update")).toMatchObject({ before: ["company"], after: [], outcome: "unresolved", grantGenerations: [{ scope: "company", generation: null }] });
    const denied = legacyConfiguredGrants("secretary", [{ permKey: "screen_contracts", allowed: false }]);
    expect(operation(make("disabled", denied), "read")).toMatchObject({ before: [], beforeBlock: "legacy-deny", outcome: "unresolved" });
  });
  test("maintenance comparison never counts mixed outputs and linked effects as a verified module grant", () => {
    const states = moduleStates([{ code: "maintenance", status: "active" }, { code: "contracting", status: "disabled" }]);
    const make = (level: "manager" | "none", allowed = true) => computePermissionsComparison({
      active: true, role: "secretary", states, legacy: legacyConfiguredGrants("secretary", [{ permKey: "screen_maintenance", allowed }]), draft: { maintenance: level }, moduleVersions: {},
    });
    const requested = make("manager");
    const maintenance = requested.modules[0];
    expect(requested.activation).toBe("blocked");
    expect(maintenance.unresolvedSurfaces).toHaveLength(4);
    expect(maintenance.delta.find(row => row.entity === "workOrders" && row.operation === "read")).toMatchObject({ before: ["company"], outcome: "unresolved", detail: expect.stringContaining("/orders/[id]") });
    expect(maintenance.delta.find(row => row.entity === "preventivePlans" && row.operation === "read")).toMatchObject({ before: ["company"], outcome: "unresolved", detail: expect.stringContaining("/maintenance/plans") });
    expect(maintenance.delta.some(row => row.operation === "cancel" || row.operation === "post")).toBe(false);
    expect(make("none").modules[0].delta.find(row => row.entity === "maintenanceContracts" && row.operation === "read")?.outcome).toBe("unresolved");
    expect(make("manager", false).modules[0].explicitlyDenied.map(row => row.key)).toContain("screen_maintenance");
  });
  test("Sales leaves shared quotations unresolved and distinguishes POS reads from side effects", () => {
    const result = computePermissionsComparison({
      active: true, role: "secretary", states: moduleStates([{ code: "sales", status: "active" }]),
      legacy: legacyConfiguredGrants("secretary", [{ permKey: "screen_sales", allowed: true }, { permKey: "screen_customers", allowed: true }]),
      draft: { sales: "operator" }, moduleVersions: {},
    });
    const sales = result.modules[0];
    expect(result.activation).toBe("blocked");
    expect(sales.unresolvedSurfaces).toHaveLength(4);
    expect(sales.delta.find(r => r.entity === "pos" && r.operation === "read")).toMatchObject({ key: "screen_sales", before: ["company"], outcome: "unresolved" });
    expect(sales.delta.find(r => r.entity === "pos" && r.operation === "create")).toMatchObject({ key: "screen_sales", before: ["company"], outcome: "unresolved" });
    expect(sales.delta.filter(r => r.entity === "salesQuotes").every(r => !r.key && r.before.length === 0 && r.outcome === "unresolved")).toBe(true);
    expect(sales.delta.some(r => r.operation === "post" || r.operation === "print" || r.operation === "cancel")).toBe(false);
  });
  test("Consulting records and aggregates do not establish a login's assigned scope", () => {
    const compare = (level: "reader" | "operator" | "manager") => computePermissionsComparison({
      active: true, role: "secretary", states: moduleStates([{ code: "consulting", status: "active" }]),
      legacy: legacyConfiguredGrants("secretary", [{ permKey: "screen_consulting", allowed: true }]),
      draft: { consulting: level }, moduleVersions: {},
    });
    const result = compare("reader");
    expect(result.activation).toBe("blocked");
    expect(result.modules[0].unresolvedSurfaces).toHaveLength(4);
    expect(result.modules[0].delta.find(r => r.entity === "consultHours" && r.operation === "read")).toMatchObject({ before: ["company"], after: [], outcome: "unresolved" });
    expect(compare("operator").modules[0].delta.every(r => r.after.length === 0)).toBe(true);
    expect(compare("manager").modules[0].delta.every(r => r.outcome === "unresolved")).toBe(true);
    expect(result.modules[0].delta.some(r => r.operation === "approve" || r.operation === "export" || r.operation === "print")).toBe(false);
  });
  test("Warehouse comparison leaves membership, transfer counterpart, costs and posting unresolved", () => {
    const compare = (level: "reader" | "operator" | "manager") => computePermissionsComparison({
      active: true, role: "secretary", states: moduleStates([{ code: "warehouses", status: "active" }]),
      legacy: legacyConfiguredGrants("secretary", [{ permKey: "screen_warehouses", allowed: true }, { permKey: "screen_contracts", allowed: false }]),
      draft: { warehouses: level }, moduleVersions: {},
    });
    const result = compare("reader");
    const warehouses = result.modules[0];
    expect(result.activation).toBe("blocked");
    expect(warehouses.unresolvedSurfaces).toHaveLength(4);
    expect(warehouses.delta.find(r => r.entity === "stockDocs" && r.operation === "read")).toMatchObject({ before: ["company"], after: [], outcome: "unresolved" });
    expect(warehouses.delta.find(r => r.entity === "stockDocs" && r.operation === "create")).toMatchObject({ after: [], outcome: "unresolved" });
    expect(compare("operator").modules[0].delta.every(r => r.after.length === 0)).toBe(true);
    expect(compare("manager").modules[0].delta.every(r => r.outcome === "unresolved")).toBe(true);
    expect(warehouses.delta.some(r => r.key === "screen_contracts" || r.operation === "post" || r.operation === "cancel" || r.operation === "print")).toBe(false);
  });
  test("Purchase comparison separates mixed prices and independent output and receipt operations", () => {
    const compare = (status: string, allowed: boolean) => computePermissionsComparison({
      active: true, role: "secretary", states: moduleStates([{ code: "purchase", status }]),
      legacy: legacyConfiguredGrants("secretary", [{ permKey: "screen_purchase", allowed }, { permKey: "screen_vouchers", allowed: true }]),
      draft: { purchase: "operator" }, moduleVersions: {},
    });
    const active = compare("active", true);
    const purchase = active.modules[0];
    expect(active.activation).toBe("blocked");
    expect(purchase.unresolvedSurfaces).toHaveLength(4);
    expect(purchase.delta.find(r => r.entity === "purchaseRequests" && r.operation === "approve")).toMatchObject({ before: ["company"], after: [], outcome: "unresolved" });
    expect(purchase.delta.find(r => r.entity === "purchaseOrders" && r.operation === "cancel")).toMatchObject({ before: ["company"], after: [], outcome: "unresolved" });
    expect(purchase.delta.some(r => r.key === "screen_vouchers" || r.operation === "print" || r.operation === "post" || r.operation === "reverse")).toBe(false);
    expect(compare("active", false).modules[0].explicitlyDenied.map(r => r.key)).toContain("screen_purchase");
    const inactive = compare("disabled", true).modules[0];
    expect(inactive.state).toBe("inactive");
    expect(inactive.delta.every(r => r.beforeBlock === "module" && r.before.length === 0 && r.after.length === 0)).toBe(true);
  });
  test("core Accounting compatibility never equates read, posting, field or file authority", () => {
    const comparison = computePermissionsComparison({
      active: true, role: "secretary", states: moduleStates([]),
      legacy: legacyConfiguredGrants("secretary", [
        { permKey: "screen_journal_entries", allowed: true }, { permKey: "screen_bank_recon", allowed: true },
        { permKey: "screen_fiscal_close", allowed: true }, { permKey: "screen_financial_statements", allowed: true },
        { permKey: "action_print_statement", allowed: false },
      ]),
      draft: { accounting: "manager" }, moduleVersions: {},
    });
    const accounting = comparison.modules[0];
    expect(comparison.activation).toBe("blocked");
    expect(accounting.state).toBe("core");
    expect(accounting.unresolvedSurfaces).toHaveLength(6);
    const row = (entity: string, operation: string) => accounting.delta.find(item => item.entity === entity && item.operation === operation);
    expect(row("journal", "create")).toMatchObject({ key: "screen_journal_entries", before: ["company"], outcome: "unresolved" });
    expect(row("journal", "post")).toBeUndefined();
    expect(row("financialStatements", "read")).toMatchObject({ key: "screen_financial_statements", before: ["company"], outcome: "unresolved" });
    expect(row("financialStatements", "print")).toBeUndefined();
    expect(row("bankRecon", "read")).toMatchObject({ key: "screen_bank_recon", before: ["company"], outcome: "unresolved" });
    expect(row("financialPeriods", "read")).toMatchObject({ key: "screen_fiscal_close", before: ["company"], outcome: "unresolved" });
    expect(row("financialPeriods", "close")).toBeUndefined();
    expect(accounting.explicitlyDenied.map(rule => rule.key)).toContain("action_print_statement");
  });
  test("HR comparison reports coarse legacy gates without equating reports, payroll authority or shared custody", () => {
    const compare = (allowed: boolean) => computePermissionsComparison({
      active: true, role: "secretary", states: moduleStates([{ code: "hr", status: "active" }]),
      legacy: legacyConfiguredGrants("secretary", [{ permKey: "screen_hr", allowed }, { permKey: "screen_custody", allowed: true }]),
      draft: { hr: "operator" }, moduleVersions: {},
    });
    const response = compare(true);
    const hr = response.modules[0];
    expect(response.activation).toBe("blocked");
    expect(hr.unresolvedSurfaces).toHaveLength(5);
    expect(hr.delta.find(row => row.entity === "employees" && row.operation === "read")).toMatchObject({ key: "screen_hr", outcome: "unresolved", before: ["company"], detail: expect.stringContaining("/api/hr/team") });
    expect(hr.delta.find(row => row.entity === "leaves" && row.operation === "approve")).toMatchObject({ before: ["company"], after: [], outcome: "unresolved" });
    expect(hr.delta.find(row => row.entity === "payroll" && row.operation === "read")).toMatchObject({ before: ["company"], after: [], outcome: "unresolved" });
    expect(hr.delta.some(row => row.entity === "payroll" && (row.operation === "approve" || row.operation === "post" || row.operation === "export"))).toBe(false);
    expect(hr.delta.some(row => row.key === "screen_custody")).toBe(false);
    expect(compare(false).modules[0].explicitlyDenied.map(row => row.key)).toContain("screen_hr");
  });
  test("local pilot rejects external, production, and development non-pilot databases", () => {
    const valid = { NODE_ENV: "development", NEXT_PUBLIC_PERMISSIONS_V4_PREVIEW: "1", PERMISSIONS_V4_LOCAL_ROLE_PILOT: "1", DATABASE_URL: "postgresql://contrack@127.0.0.1:5433/contrack_permissions_pilot", DIRECT_URL: "postgresql://contrack@127.0.0.1:5433/contrack_permissions_pilot" };
    expect(rolePilotEnvironment(valid)).toBe(true);
    expect(rolePilotEnvironment({ ...valid, NODE_ENV: "production" })).toBe(false);
    expect(rolePilotEnvironment({ ...valid, DIRECT_URL: "postgresql://contrack@database.example/contrack_permissions_pilot" })).toBe(false);
    expect(rolePilotEnvironment({ ...valid, DATABASE_URL: "postgresql://contrack@127.0.0.1:5433/contrack" })).toBe(false);
    expect(rolePilotEnvironment({ ...valid, DATABASE_URL: `${valid.DATABASE_URL}?host=db.example` })).toBe(false);
    expect(crmPilotEnvironment(valid)).toBe(false);
    expect(crmPilotEnvironment({ ...valid, PERMISSIONS_V4_LOCAL_CRM_PILOT: "1" })).toBe(true);
    expect(crmPilotEnvironment({ ...valid, NODE_ENV: "production", PERMISSIONS_V4_LOCAL_CRM_PILOT: "1" })).toBe(false);
    expect(roleDefaultAllowed(CRM_PILOT_ROLE, CRM_PILOT_READ_KEY)).toBe(true);
    expect(roleDefaultAllowed(CRM_PILOT_ROLE, "report_prospects")).toBe(false);
    expect(roleDefaultAllowed(CRM_PILOT_ROLE, "screen_unknown")).toBe(false);
  });
  test("CRM membership transitions never enroll or restore revoked accounts", () => {
    expect(crmMembershipState(true, true, false)).toBe("active");
    expect(crmMembershipState(false, true, false)).toBe("suspended");
    expect(crmMembershipState(true, false, false)).toBe("unbound");
    expect(crmMembershipState(false, false, true)).toBe("revoked");
    expect(crmMembershipTransition("active", "suspend", false)).toBe("suspended");
    expect(crmMembershipTransition("suspended", "reactivate", true)).toBe("active");
    expect(crmMembershipTransition("suspended", "reactivate", false)).toBeUndefined();
    expect(crmMembershipTransition("active", "revoke", false)).toBe("revoked");
    expect(crmMembershipTransition("suspended", "revoke", false)).toBe("revoked");
    expect(crmMembershipTransition("revoked", "reactivate", true)).toBeUndefined();
    expect(crmMembershipTransition("unbound", "reactivate", true)).toBeUndefined();
  });
  test("an authentic expired preview is distinct from a context change or invalid token", () => {
    const now = 1797660600;
    const signed = (expires: number) => `${expires}.${"a".repeat(64)}`;
    expect(rolePreviewTokenStatus(signed(now - 1), now, 300, () => true)).toBe("expired");
    expect(rolePreviewTokenStatus(signed(now + 1), now, 300, () => true)).toBe("valid");
    expect(rolePreviewTokenStatus(signed(now - 1), now, 300, () => false)).toBe("changed");
    expect(rolePreviewTokenStatus(signed(now + 301), now, 300, () => true)).toBe("changed");
    expect(rolePreviewTokenStatus(`${now + 1}.invalid`, now, 300, () => true)).toBe("changed");
  });
  test("role drafts reject protected permissions, archive writes and unaccompanied field access", () => {
    const states = moduleStates([{ code: "contracting", status: "disabled" }]);
    expect(roleDraftSchema.safeParse({ name: "new role", grants: [{ entity: "company", operation: "grantAdmin", scope: "company", denied: true }] }).success).toBe(false);
    expect(validateRoleDraft({ name: "مدير الصلاحيات", grants: [] }, states)).toBeNull();
    expect(validateRoleDraft({ name: "new role", grants: [{ entity: "contracts", operation: "update", scope: "company" }] }, states)).toBeNull();
    expect(validateRoleDraft({ name: "new role", grants: [{ entity: "bankRecon", operation: "read", scope: "company", field: "bankAccount" }] }, states)).toBeNull();
  });
  test("legacy explicit denials, protected roles and unknown stored overrides remain visible", () => {
    const data = [{ permKey: "screen_contracts", allowed: false }, { permKey: "old_unknown_key", allowed: true }];
    const lookup = (role: string, key: string) => legacyConfiguredGrants(role, data).find(grant => grant.key === key);
    expect(lookup("secretary", "screen_contracts")).toMatchObject({ allowed: false, explicit: false, source: "override" });
    expect(lookup("secretary", "old_unknown_key")).toMatchObject({ explicit: true, source: "override" });
    expect(lookup("admin", "screen_contracts")).toMatchObject({ allowed: true, explicit: false, source: "protected" });
    expect(lookup("auditor", "action_add_voucher")).toMatchObject({ allowed: false, explicit: null });
  });
});

describe("v4 deny-by-default policy", () => {
  test("the account, record and active company all need to match", () => {
    expect(check().allowed).toBe(true);
    expect(check({ record: { companyId: 13, assignedUserIds: [7] } }).reason).toBe("company");
    expect(check({ member: { ...member, companyId: 13 } }).reason).toBe("company");
    expect(check({ member: { ...member, active: false } }).reason).toBe("company");
    expect(check({ policy: { ...policy, active: false } }).reason).toBe("company");
  });
  test("keep assigned update separate from company-wide read; missing scopes deny", () => {
    expect(check({ operation: "update" }).allowed).toBe(true);
    expect(check({ operation: "update", record: { companyId: 12 } }).reason).toBe("scope");
    expect(check({ record: { companyId: 12 } }).allowed).toBe(true);
    expect(check({ operation: "post" }).reason).toBe("unsupported");
    expect(check({ operation: "update", sources: [role([{ ...update, scope: "company" }])] }).reason).toBe("ungranted");
  });
  test("fields need independent scoped rights for read, update and export", () => {
    expect(check({ fields: ["cost"] }).reason).toBe("field");
    const sources = [role([read, update, exportOrder]), role([readCost], "finance", true)];
    expect(check({ fields: ["cost"], sources }).sources).toEqual([{ id: "group", label: "group", inherited: false }, { id: "finance", label: "finance", inherited: true }]);
    expect(check({ operation: "update", fields: ["cost"], sources }).reason).toBe("field");
    expect(check({ operation: "export", fields: ["cost"], sources }).reason).toBe("field");
    expect(check({ fields: ["not-a-field"], sources }).reason).toBe("unsupported");
    expect(check({ fields: ["cost"], sources: [role([readCost])] }).reason).toBe("ungranted");
  });
  test("maintenance stays independent; contracting archive never admits writes and only explicit print/export", () => {
    const archive = { ...policy, modules: moduleStates([{ code: "maintenance", status: "active" }, { code: "contracting", status: "disabled" }]) };
    const contractRead: Grant = { entity: "contracts", operation: "read", scope: "company" };
    const contractUpdate: Grant = { ...contractRead, operation: "update", archiveReview: 2 };
    const sources = [role([contractRead, contractUpdate])];
    expect(check({ policy: archive }).allowed).toBe(true);
    expect(check({ policy: archive, entity: "contracts", sources }).allowed).toBe(true);
    expect(check({ policy: archive, entity: "contracts", operation: "update", sources }).reason).toBe("archive");
    expect(check({ policy: archive, entity: "contracts", operation: "print", sources }).reason).toBe("ungranted");
    expect(check({ policy: { ...policy, modules: moduleStates([]) }, entity: "contracts", sources }).reason).toBe("inactive");
    expect(check({ policy: { ...policy, contractingReview: 3 }, entity: "contracts", operation: "update", sources }).reason).toBe("contracting-review");
    expect(check({ policy, entity: "contracts", operation: "update", sources }).allowed).toBe(true);
  });
  test("legacy explicit compatibility denials cannot be overridden by a union source", () => {
    const denyRead = { entity: read.entity, operation: read.operation };
    expect(check({ sources: [role([read]), role([read], "second")], compatibilityDenials: [denyRead] }).reason).toBe("legacy-deny");
    const denyCost = { ...denyRead, field: "cost" };
    expect(check({ sources: [role([read, readCost])], compatibilityDenials: [denyCost], fields: ["cost"] }).reason).toBe("legacy-deny");
    expect(check({ sources: [role([read])], compatibilityDenials: [denyCost] }).allowed).toBe(true);
  });
  test("archive write generations remain distinct in unions and diffs", () => {
    const first: Grant = { entity: "contracts", operation: "update", scope: "company", archiveReview: 2 };
    const second = { ...first, archiveReview: 3 };
    expect(unionGrants([role([first]), role([second], "other")])).toEqual([first, second]);
    expect(diffGrants([first], [second])).toEqual({ added: [second], removed: [first] });
  });
  test("changing an operation never silently expands or transfers a sensitive field scope", () => {
    const narrow: Grant = { ...read, scope: "assigned", field: "cost" };
    const wider = operationEditImpact([{ ...read, scope: "assigned" }, narrow], read.entity, read.operation, "company");
    expect(wider.retained).toEqual([narrow]); expect(wider.removed).toEqual([]);
    expect(wider.next).toContainEqual(narrow);
    const incompatible = operationEditImpact([read, readCost], read.entity, read.operation, "assigned");
    expect(incompatible.retained).toEqual([]); expect(incompatible.removed).toEqual([readCost]);
    const remove = operationEditImpact([read, readCost], read.entity, read.operation, undefined);
    expect(remove.removed).toEqual([readCost]); expect(remove.next).toEqual([]);
  });
  test("removing one source keeps the grant while another source still supplies it", () => {
    const before = unionGrants([role([read, update]), role([read], "inherited", true)]);
    const after = unionGrants([role([read], "inherited", true)]);
    expect(diffGrants(before, after)).toEqual({ added: [], removed: [update] });
  });
});
