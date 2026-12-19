import { describe, expect, test } from "bun:test";
import { confirmInitialAssignment, previewInitialAssignment, type InitialAssignmentSnapshot } from "../src/lib/permissions-v4-assignment-preview";
import { moduleStates } from "../src/lib/permissions-v4-bundles";
import { V4_CATALOG } from "../src/lib/permissions-v4-catalog";
import type { Grant } from "../src/lib/permissions-v4-policy";

const now = 1_800_000_000;
const key = Buffer.alloc(32, 7);
const own: Grant = { entity: "opportunities", operation: "read", scope: "own" };
const all: Grant = { ...own, scope: "company" };
const baseline: InitialAssignmentSnapshot = {
  catalog: V4_CATALOG,
  company: { companyId: 5, active: true, modules: moduleStates([{ code: "crm", status: "active" }]) },
  actor: { id: 11, companyId: 5, active: true, sessionVersion: 1 },
  target: { id: 22, companyId: 5, active: true, sessionVersion: 3 },
  role: { id: "role-1", name: "Fixture role", revision: 2, companyId: 5, module: "crm", grants: [own] },
  delegation: { id: "policy-1", revision: 4, actorId: 11, companyId: 5, module: "crm", active: true, ceiling: [all] },
  legacy: { revision: "mapped-1", verified: true, denials: [] },
  module: "crm",
  moduleRevision: "module-4",
  catalogRevision: "catalog-1",
  priorAssignment: null,
};
const plan = (snapshot: InitialAssignmentSnapshot = baseline) => {
  const preview = previewInitialAssignment(snapshot, key, now);
  if (!preview.allowed) throw new Error(`unexpected blocked preview: ${preview.reason}`);
  return preview;
};
const confirm = (snapshot: InitialAssignmentSnapshot, token = plan().token) => confirmInitialAssignment(snapshot, token, key, now + 15);

describe("signed initial assignment preview", () => {
  test("requires the same server snapshot and purpose; declines an invalid or expired signature", () => {
    const { token, expiresAt } = plan();
    expect(confirm(baseline, token)).toBe("valid");
    expect(confirmInitialAssignment(baseline, token, Buffer.alloc(32, 8), now + 15)).toBe("changed");
    expect(confirmInitialAssignment(baseline, token, key, expiresAt)).toBe("expired");
    expect(confirm(baseline, "unverified")).toBe("changed");
  });

  test("a prior binding or revocation cannot pass as an initial assignment or a repeat confirm", () => {
    for (const state of ["active", "suspended", "revoked"] as const) {
      const old = { ...baseline, priorAssignment: { id: "binding", revision: 1, state } };
      expect(previewInitialAssignment(old, key, now)).toEqual({ allowed: false, reason: "prior-assignment" });
      expect(confirm(old)).toBe("changed");
    }
  });

  test("a different delegation revision or ceiling requires a fresh preview even if it still permits the grant", () => {
    const delegation = baseline.delegation!;
    const newer = { ...baseline, delegation: { ...delegation, revision: delegation.revision + 1 } };
    const changedCeiling = { ...baseline, delegation: { ...delegation, ceiling: [own] } };
    for (const changed of [newer, changedCeiling]) {
      expect(confirm(changed)).toBe("changed");
      expect(confirm(changed, plan(changed).token)).toBe("valid");
    }
    expect(confirm({ ...baseline, delegation: { ...delegation, active: false } })).toBe("changed");
  });

  test("role revision, membership session, module revision, catalog and legacy mapping are bound separately", () => {
    expect(confirm({ ...baseline, role: { ...baseline.role, revision: 3 } })).toBe("changed");
    expect(confirm({ ...baseline, role: { ...baseline.role, name: "Renamed fixture role" } })).toBe("changed");
    expect(confirm({ ...baseline, target: { ...baseline.target, sessionVersion: 4 } })).toBe("changed");
    expect(confirm({ ...baseline, actor: { ...baseline.actor, sessionVersion: 2 } })).toBe("changed");
    expect(confirm({ ...baseline, moduleRevision: "module-5" })).toBe("changed");
    expect(confirm({ ...baseline, catalogRevision: "catalog-2" })).toBe("changed");
    expect(previewInitialAssignment({ ...baseline, catalogRevision: "" }, key, now)).toEqual({ allowed: false, reason: "unverified-snapshot" });
    expect(confirm({ ...baseline, legacy: { ...baseline.legacy, revision: "mapped-2" } })).toBe("changed");
  });

  test("after Contracting is re-reviewed, an earlier preview cannot activate its old write grants", () => {
    const write: Grant = { entity: "contracts", operation: "update", scope: "company", archiveReview: 2 };
    const snapshot: InitialAssignmentSnapshot = {
      ...baseline,
      module: "contracting",
      company: { ...baseline.company, modules: moduleStates([{ code: "contracting", status: "active" }]), contractingReview: 2 },
      role: { ...baseline.role, module: "contracting", grants: [write] },
      delegation: { ...baseline.delegation!, module: "contracting", ceiling: [write] },
    };
    const preview = plan(snapshot);
    const reactivated = { ...snapshot, company: { ...snapshot.company, contractingReview: 3 } };
    expect(confirm(reactivated, preview.token)).toBe("changed");
    const latestWrite = { ...write, archiveReview: 3 };
    const reviewed: InitialAssignmentSnapshot = { ...reactivated, role: { ...snapshot.role, grants: [latestWrite] }, delegation: { ...snapshot.delegation!, ceiling: [latestWrite] } };
    expect(confirm(reviewed, preview.token)).toBe("changed");
    expect(confirm(reviewed, plan(reviewed).token)).toBe("valid");
  });
});
