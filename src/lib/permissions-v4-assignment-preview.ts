import { createHmac, timingSafeEqual } from "node:crypto";
import { checkDelegatedRoleGrants, type AssignmentDelegation } from "./permissions-v4-assignment-policy";
import type { BundleModule } from "./permissions-v4-bundles";
import { grantId, type Grant } from "./permissions-v4-policy";
import { rolePreviewTokenStatus } from "./permissions-v4-role-drafts";

const assignmentPreviewSeconds = 5 * 60;
const assignmentContext = "permissions-v4/initial-assignment/1";

type PolicyInput = Parameters<typeof checkDelegatedRoleGrants>[0];
export type InitialAssignmentSnapshot = Omit<PolicyInput, "actor" | "target" | "grants" | "delegation" | "legacy"> & {
  actor: PolicyInput["actor"] & { sessionVersion: number };
  target: PolicyInput["target"] & { sessionVersion: number };
  delegation?: AssignmentDelegation & { id: string; revision: number };
  role: { id: string; revision: number; name: string; companyId: number; module: BundleModule; grants: readonly Grant[] };
  legacy: PolicyInput["legacy"] & { revision: string };
  moduleRevision: string;
  catalogRevision: string;
  /** Null only after checking that the target has neither a binding nor a prior revocation for this module. */
  priorAssignment: { id: string; revision: number; state: "active" | "suspended" | "revoked" } | null;
};

type Decision = ReturnType<typeof checkDelegatedRoleGrants>;
type PreviewFailure = Extract<Decision, { allowed: false }> | { allowed: false; reason: "prior-assignment" | "unverified-snapshot" };
type Preview = { allowed: true; token: string; expiresAt: number } | PreviewFailure;
const validVersion = (version: number, minimum: number) => Number.isSafeInteger(version) && version >= minimum;

function inspect(snapshot: InitialAssignmentSnapshot): { allowed: true; fingerprint: readonly unknown[] } | PreviewFailure {
  const { actor, target, role, company, module, delegation, legacy, moduleRevision, catalogRevision, priorAssignment } = snapshot;
  if (priorAssignment !== null) return { allowed: false, reason: "prior-assignment" };
  if (!role.id.trim() || !role.name.trim() || role.companyId !== company.companyId || role.module !== module
    || !validVersion(role.revision, 1) || !validVersion(actor.sessionVersion, 0) || !validVersion(target.sessionVersion, 0)
    || !moduleRevision.trim() || !catalogRevision.trim() || !legacy.revision.trim() || (delegation && (!delegation.id.trim() || !validVersion(delegation.revision, 1)))) {
    return { allowed: false, reason: "unverified-snapshot" };
  }
  const policy = checkDelegatedRoleGrants({ ...snapshot, grants: role.grants });
  if (!policy.allowed) return policy;
  if (!delegation || !legacy.verified) return { allowed: false, reason: "unverified-snapshot" };
  return {
    allowed: true,
    fingerprint: [assignmentContext, catalogRevision, company.companyId, [actor.id, actor.sessionVersion], [target.id, target.sessionVersion],
      module, company.modules[module], moduleRevision, module === "contracting" ? company.contractingReview ?? null : null,
      null, [role.id, role.revision, role.name, role.grants.map(grantId).sort()],
      [delegation.id, delegation.revision, delegation.ceiling.map(grantId).sort()],
      [legacy.revision, legacy.denials.map(denial => JSON.stringify([denial.entity, denial.operation, denial.field ?? null])).sort()]],
  };
}

function digest(key: Uint8Array, fingerprint: readonly unknown[], expiresAt: number): string {
  if (key.byteLength < 32) throw new Error("Assignment preview key must contain at least 32 bytes");
  return createHmac("sha256", key).update(JSON.stringify([expiresAt, fingerprint])).digest("hex");
}

/** Server-only preparation. Uses server-resolved snapshots and a server-held key. Writes nothing. */
export function previewInitialAssignment(snapshot: InitialAssignmentSnapshot, key: Uint8Array, now: number): Preview {
  const plan = inspect(snapshot);
  if (!plan.allowed) return plan;
  const expiresAt = now + assignmentPreviewSeconds;
  return { allowed: true, expiresAt, token: `${expiresAt}.${digest(key, plan.fingerprint, expiresAt)}` };
}

/** A future caller must load a fresh snapshot under the company lock immediately before commit. */
export function confirmInitialAssignment(snapshot: InitialAssignmentSnapshot, token: string, key: Uint8Array, now: number): "valid" | "expired" | "changed" {
  const current = inspect(snapshot);
  if (!current.allowed) return "changed";
  return rolePreviewTokenStatus(token, now, assignmentPreviewSeconds, (expiresAt, signature) =>
    timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(digest(key, current.fingerprint, expiresAt), "hex")));
}
