import type { BundleModule } from "./permissions-v4-bundles";
import { validPolicyGrant, type CompanyPolicy, type Grant, type Member, type Operation, type PolicyCatalog, type Scope } from "./permissions-v4-policy";

/** A separate, verified delegation record, never inferred from title or operational grants. */
export type AssignmentDelegation = Readonly<{
  actorId: number;
  companyId: number;
  module: BundleModule;
  active: boolean;
  ceiling: readonly Grant[];
}>;

type Restriction = Readonly<Pick<Grant, "entity" | "operation" | "field">>;
type BlockedGrant = { grant: Grant; reason: "unsupported" | "wrong-module" | "scope" | "module-state" | "archive-generation" | "legacy-deny" | "outside-ceiling" };
type Outcome = { allowed: true } | {
  allowed: false;
  reason: "company" | "self" | "delegation" | "inactive" | "empty" | "legacy-unverified" | "grant";
  blocked?: readonly BlockedGrant[];
};

const archiveOperations = new Set<Operation>(["read", "export", "print"]);
const readyScopes = new Set<Scope>(["company", "own"]);
const covers = (ceiling: Scope, requested: Scope) => ceiling === requested || (ceiling === "company" && requested === "own");
const validId = (id: number) => Number.isSafeInteger(id) && id > 0;

/**
 * Pure check for a proposed initial assignment of one role in one module. Not assignment
 * authority by itself. A future caller must load all inputs server-side, recheck under
 * the company lock at confirmation, and write the binding/session/audit atomically.
 * Replacement, revocation, and unresolved branch/project/assignee relations are not handled here.
 */
export function checkDelegatedRoleGrants(input: {
  catalog: PolicyCatalog;
  company: CompanyPolicy;
  actor: Member;
  target: Member;
  module: BundleModule;
  delegation?: AssignmentDelegation;
  legacy: { verified: true; denials: readonly Restriction[] } | { verified: false };
  grants: readonly Grant[];
}): Outcome {
  const { catalog, company, actor, target, module, delegation, grants, legacy } = input;
  if (!company.active || !validId(company.companyId) || !actor.active || !target.active || !validId(actor.id) || !validId(target.id)
      || actor.companyId !== company.companyId || target.companyId !== company.companyId) return { allowed: false, reason: "company" };
  if (actor.id === target.id) return { allowed: false, reason: "self" };
  if (!delegation?.active || delegation.actorId !== actor.id || delegation.companyId !== company.companyId || delegation.module !== module) return { allowed: false, reason: "delegation" };
  const moduleState = company.modules[module];
  if (moduleState !== "core" && moduleState !== "active" && !(module === "contracting" && moduleState === "archive")) return { allowed: false, reason: "inactive" };
  if (!legacy.verified) return { allowed: false, reason: "legacy-unverified" };
  if (!grants.length) return { allowed: false, reason: "empty" };

  const inModule = delegation.ceiling.filter(grant => validPolicyGrant(catalog, grant) && catalog[grant.entity].module === module && readyScopes.has(grant.scope));
  const blocked: BlockedGrant[] = [];
  for (const grant of grants) {
    if (!validPolicyGrant(catalog, grant)) { blocked.push({ grant, reason: "unsupported" }); continue; }
    if (catalog[grant.entity].module !== module) { blocked.push({ grant, reason: "wrong-module" }); continue; }
    if (!readyScopes.has(grant.scope)) { blocked.push({ grant, reason: "scope" }); continue; }
    const contractingWrite = module === "contracting" && !archiveOperations.has(grant.operation);
    if (moduleState === "archive" && contractingWrite) { blocked.push({ grant, reason: "module-state" }); continue; }
    if (contractingWrite ? company.contractingReview == null || grant.archiveReview !== company.contractingReview : grant.archiveReview !== undefined) {
      blocked.push({ grant, reason: "archive-generation" }); continue;
    }
    if (grant.field !== undefined && !grants.some(base => base.entity === grant.entity && base.operation === grant.operation && base.field === undefined
      && base.archiveReview === grant.archiveReview && covers(base.scope, grant.scope))) {
      blocked.push({ grant, reason: "unsupported" }); continue;
    }
    if (legacy.denials.some(denial => denial.entity === grant.entity && denial.operation === grant.operation && (denial.field === undefined || denial.field === grant.field))) {
      blocked.push({ grant, reason: "legacy-deny" }); continue;
    }
    if (!inModule.some(ceiling => ceiling.entity === grant.entity && ceiling.operation === grant.operation && ceiling.field === grant.field
      && ceiling.archiveReview === grant.archiveReview && covers(ceiling.scope, grant.scope))) blocked.push({ grant, reason: "outside-ceiling" });
  }
  return blocked.length ? { allowed: false, reason: "grant", blocked } : { allowed: true };
}
