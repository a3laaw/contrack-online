import { describe, expect, test } from "bun:test";
import { BUNDLE_LEVELS, BUNDLE_MODULES, canOpenPermissionsPreview, legacyConfiguredGrants, moduleStates, permissionsModuleForNav, selectableLevels } from "../src/lib/permissions-v4-bundles";
import { bundleGrants, V4_CATALOG } from "../src/lib/permissions-v4-catalog";
import { authorizeOperation, diffGrants, unionGrants, validPolicyGrant } from "../src/lib/permissions-v4-policy";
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
    for (const module of BUNDLE_MODULES) for (const level of BUNDLE_LEVELS) {
      const list = bundleGrants(module, level);
      if (level === "none") expect(list).toHaveLength(0);
      for (const grant of list) {
        expect(validPolicyGrant(V4_CATALOG, grant)).toBe(true);
        expect(V4_CATALOG[grant.entity].module).toBe(module);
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
  test("removing one source keeps the grant while another source still supplies it", () => {
    const before = unionGrants([role([read, update]), role([read], "inherited", true)]);
    const after = unionGrants([role([read], "inherited", true)]);
    expect(diffGrants(before, after)).toEqual({ added: [], removed: [update] });
  });
});
