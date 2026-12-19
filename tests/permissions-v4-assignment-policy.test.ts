import { describe, expect, test } from "bun:test";
import { checkDelegatedRoleGrants } from "../src/lib/permissions-v4-assignment-policy";
import { moduleStates } from "../src/lib/permissions-v4-bundles";
import { V4_CATALOG } from "../src/lib/permissions-v4-catalog";
import type { Grant } from "../src/lib/permissions-v4-policy";

type AssignmentInput = Parameters<typeof checkDelegatedRoleGrants>[0];
const own: Grant = { entity: "opportunities", operation: "read", scope: "own" };
const all: Grant = { ...own, scope: "company" };
const ownAmount: Grant = { ...own, field: "expectedAmount" };
const allAmount: Grant = { ...all, field: "expectedAmount" };
const baseline: AssignmentInput = {
  company: { companyId: 8, active: true, modules: moduleStates([{ code: "crm", status: "active" }]) },
  catalog: V4_CATALOG,
  actor: { id: 10, companyId: 8, active: true },
  target: { id: 12, companyId: 8, active: true },
  module: "crm",
  delegation: { actorId: 10, companyId: 8, module: "crm", active: true, ceiling: [all, ownAmount] },
  legacy: { verified: true, denials: [] },
  grants: [own],
};
const check = (override: Partial<AssignmentInput>) => checkDelegatedRoleGrants({ ...baseline, ...override });
const editDelegation = (overrides: Partial<NonNullable<AssignmentInput["delegation"]>>) => ({ ...baseline.delegation!, ...overrides });
type AssignmentFailure = Extract<ReturnType<typeof checkDelegatedRoleGrants>, { allowed: false }>;
const reject = (grant: Grant, reason: NonNullable<AssignmentFailure["blocked"]>[number]["reason"]): AssignmentFailure =>
  ({ allowed: false, reason: "grant", blocked: [{ grant, reason }] });

describe("v4 explicit assignment delegation", () => {
  test("requires an active same-company actor and a different active target", () => {
    expect(check({ target: baseline.actor })).toEqual({ allowed: false, reason: "self" });
    expect(check({ target: { ...baseline.target, companyId: 9 } })).toEqual({ allowed: false, reason: "company" });
    expect(check({ actor: { ...baseline.actor, active: false } })).toEqual({ allowed: false, reason: "company" });
    expect(check({ target: { ...baseline.target, active: false } })).toEqual({ allowed: false, reason: "company" });
    expect(check({ company: { ...baseline.company, active: false } })).toEqual({ allowed: false, reason: "company" });
  });

  test("company or module role labels cannot substitute for explicit scoped delegation", () => {
    for (const delegation of [undefined, editDelegation({ active: false }), editDelegation({ actorId: 1 }), editDelegation({ companyId: 9 }), editDelegation({ module: "accounting" })]) {
      expect(check({ delegation })).toEqual({ allowed: false, reason: "delegation" });
    }
    const crossModule: Grant = { entity: "customers", operation: "read", scope: "company" };
    expect(check({ grants: [own, crossModule], delegation: editDelegation({ ceiling: [all, crossModule] }) })).toEqual(reject(crossModule, "wrong-module"));
    expect(check({ grants: [] })).toEqual({ allowed: false, reason: "empty" });
  });

  test("never widens own scope or infers unsupported relationships", () => {
    expect(check({ grants: [own] })).toEqual({ allowed: true });
    expect(check({ grants: [all], delegation: editDelegation({ ceiling: [own] }) })).toEqual(reject(all, "outside-ceiling"));
    const assigned: Grant = { ...own, scope: "assigned" };
    const assignedCatalog = { ...V4_CATALOG, opportunities: { ...V4_CATALOG.opportunities, operations: { read: ["assigned", "company"] as const } } };
    expect(check({ catalog: assignedCatalog, grants: [assigned], delegation: editDelegation({ ceiling: [all, assigned] }) })).toEqual(reject(assigned, "scope"));
    const ungrantedWrite: Grant = { ...all, operation: "update" };
    expect(check({ grants: [ungrantedWrite] })).toEqual(reject(ungrantedWrite, "outside-ceiling"));
  });

  test("sensitive fields need both an operation grant and a matching field ceiling", () => {
    expect(check({ grants: [own, ownAmount] })).toEqual({ allowed: true });
    expect(check({ grants: [ownAmount] })).toEqual(reject(ownAmount, "unsupported"));
    expect(check({ grants: [all, allAmount] })).toEqual(reject(allAmount, "outside-ceiling"));
    expect(check({ grants: [own, ownAmount], delegation: editDelegation({ ceiling: [all] }) })).toEqual(reject(ownAmount, "outside-ceiling"));
  });

  test("unverified compatibility or a verified legacy deny never becomes a new grant", () => {
    expect(check({ legacy: { verified: false } })).toEqual({ allowed: false, reason: "legacy-unverified" });
    expect(check({ legacy: { verified: true, denials: [{ entity: own.entity, operation: own.operation }] } })).toEqual(reject(own, "legacy-deny"));
    expect(check({ grants: [own, ownAmount], legacy: { verified: true, denials: [ownAmount] } })).toEqual(reject(ownAmount, "legacy-deny"));
  });

  test("never activates a disabled module or silently revives Contracting writes", () => {
    expect(check({ company: { ...baseline.company, modules: moduleStates([{ code: "crm", status: "disabled" }]) } })).toEqual({ allowed: false, reason: "inactive" });
    const view: Grant = { entity: "contracts", operation: "read", scope: "company" };
    const write: Grant = { ...view, operation: "update", archiveReview: 3 };
    const unreviewed: Grant = { ...write, archiveReview: 2 };
    const delegation = editDelegation({ module: "contracting", ceiling: [view, write, unreviewed] });
    const archive = { ...baseline.company, modules: moduleStates([{ code: "contracting", status: "disabled" }]), contractingReview: 3 };
    const active = { ...archive, modules: moduleStates([{ code: "contracting", status: "active" }]) };
    expect(check({ module: "contracting", company: archive, delegation, grants: [view] })).toEqual({ allowed: true });
    expect(check({ module: "contracting", company: archive, delegation, grants: [write] })).toEqual(reject(write, "module-state"));
    expect(check({ module: "contracting", company: active, delegation, grants: [unreviewed] })).toEqual(reject(unreviewed, "archive-generation"));
    expect(check({ module: "contracting", company: active, delegation, grants: [write] })).toEqual({ allowed: true });
  });
});
