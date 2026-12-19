import type { BundleModule, ModuleState } from "./permissions-v4-bundles";

export const OPERATIONS = ["read", "create", "update", "delete", "approve", "post", "reverse", "close", "cancel", "export", "print"] as const;
export const OPERATION_LABELS: Record<Operation, string> = {
  read: "عرض", create: "إنشاء", update: "تعديل", delete: "حذف", approve: "اعتماد", post: "ترحيل",
  reverse: "عكس", close: "إقفال", cancel: "إلغاء", export: "تصدير", print: "طباعة",
};
export type Operation = typeof OPERATIONS[number];
export const SCOPES = ["company", "own", "assigned", "branch", "project"] as const;
export type Scope = typeof SCOPES[number];
export const SCOPE_LABELS: Record<Scope, string> = { company: "داخل الشركة", own: "سجلاتي", assigned: "المسند إليّ", branch: "فرعي", project: "مشاريعي" };
export type Grant = Readonly<{ entity: string; operation: Operation; scope: Scope; field?: string; archiveReview?: number }>;
export type Source = Readonly<{ id: string; label: string; inherited: boolean; grants: readonly Grant[] }>;
export type EntityDefinition = Readonly<{ module: BundleModule; label: string; operations: Partial<Record<Operation, readonly Scope[]>>; fields?: Readonly<Record<string, string>> }>;
export type PolicyCatalog = Readonly<Record<string, EntityDefinition>>;
export type CompanyPolicy = { companyId: number; active: boolean; modules: Readonly<Record<BundleModule, ModuleState>>; contractingReview?: number };
export type Member = { id: number; companyId: number; active: boolean; branchIds?: readonly number[]; projectIds?: readonly number[] };
export type RecordContext = { companyId: number; ownerId?: number; assignedUserIds?: readonly number[]; branchId?: number; projectId?: number };
export type Decision = { allowed: boolean; reason: "company" | "inactive" | "archive" | "contracting-review" | "unsupported" | "legacy-deny" | "ungranted" | "scope" | "field" | "allowed"; sources: Omit<Source, "grants">[] };

const reading = new Set<Operation>(["read", "print", "export"]);

export function validPolicyGrant(catalog: PolicyCatalog, grant: Grant): boolean {
  const entity = Object.hasOwn(catalog, grant.entity) ? catalog[grant.entity] : undefined;
  if (!entity || !OPERATIONS.includes(grant.operation) || !entity.operations[grant.operation]?.includes(grant.scope)) return false;
  return grant.field === undefined || Boolean(entity.fields && Object.hasOwn(entity.fields, grant.field));
}

function withinScope(scope: Scope, member: Member, record: RecordContext): boolean {
  switch (scope) {
    case "company": return true;
    case "own": return record.ownerId === member.id;
    case "assigned": return record.assignedUserIds?.includes(member.id) === true;
    case "branch": return record.branchId != null && member.branchIds?.includes(record.branchId) === true;
    case "project": return record.projectId != null && member.projectIds?.includes(record.projectId) === true;
    default: return false;
  }
}

/** These inputs must be created by the server from current membership and record data, never a body payload. */
export function authorizeOperation(input: {
  catalog: PolicyCatalog; policy: CompanyPolicy; member: Member; record: RecordContext;
  entity: string; operation: Operation; fields?: readonly string[]; sources: readonly Source[];
  /** Compatibility only: restrictions mapped from verified legacy denials, never new role entries. */
  compatibilityDenials?: readonly Pick<Grant, "entity" | "operation" | "field">[];
}): Decision {
  const { catalog, policy, member, record, entity, operation, fields = [], sources, compatibilityDenials = [] } = input;
  const deny = (reason: Decision["reason"]): Decision => ({ allowed: false, reason, sources: [] });
  if (!member.active || !policy.active || policy.companyId <= 0 || member.companyId !== policy.companyId || record.companyId !== policy.companyId) return deny("company");
  const definition = Object.hasOwn(catalog, entity) ? catalog[entity] : undefined;
  if (!definition || !OPERATIONS.includes(operation) || !definition.operations[operation]?.length) return deny("unsupported");
  const state = policy.modules[definition.module];
  if (state === "archive" && definition.module === "contracting" && !reading.has(operation)) return deny("archive");
  if (state !== "core" && state !== "active" && !(state === "archive" && definition.module === "contracting")) return deny("inactive");
  if (fields.some(field => !definition.fields || !Object.hasOwn(definition.fields, field))) return deny("unsupported");
  if (compatibilityDenials.some(denial => denial.entity === entity && denial.operation === operation && (denial.field === undefined || fields.includes(denial.field)))) return deny("legacy-deny");
  const forOperation = sources.flatMap(source => source.grants.filter(grant => grant.entity === entity && grant.operation === operation && validPolicyGrant(catalog, grant)).map(grant => ({ source, grant })));
  const unscopedOperation = forOperation.filter(({ grant }) => grant.field === undefined);
  if (!unscopedOperation.length) return deny("ungranted");
  // A server-managed generation is changed at reactivation. Old writes never revive automatically.
  const fresh = ({ grant }: { grant: Grant }) => definition.module !== "contracting" || reading.has(operation)
    || (policy.contractingReview != null && grant.archiveReview === policy.contractingReview);
  const currentlyValid = unscopedOperation.filter(fresh);
  if (!currentlyValid.length) return deny("contracting-review");
  const inScope = currentlyValid.filter(({ grant }) => withinScope(grant.scope, member, record));
  if (!inScope.length) return deny("scope");
  const fieldSources: typeof forOperation = [];
  for (const field of fields) {
    const matches = forOperation.filter(({ grant }) => grant.field === field && withinScope(grant.scope, member, record) && fresh({ grant }));
    if (!matches.length) return deny("field");
    fieldSources.push(...matches);
  }
  const used = new Map([...inScope, ...fieldSources].map(({ source: { id, label, inherited } }) => [id, { id, label, inherited }]));
  return { allowed: true, reason: "allowed", sources: [...used.values()] };
}

export function grantId({ entity, operation, scope, field, archiveReview }: Grant): string { return JSON.stringify([entity, operation, scope, field ?? null, archiveReview ?? null]); }

export function unionGrants(sources: readonly Source[]): Grant[] {
  return [...new Map(sources.flatMap(({ grants }) => grants.map(grant => [grantId(grant), grant] as const))).values()];
}

export function operationEditImpact(grants: readonly Grant[], entity: string, operation: Operation, scope: Scope | undefined) {
  const matches = (grant: Grant) => grant.entity === entity && grant.operation === operation;
  const touched = grants.filter(grant => matches(grant) && grant.field !== undefined);
  const retained = touched.filter(grant => scope !== undefined && (scope === "company" || grant.scope === scope));
  const removed = touched.filter(grant => !retained.includes(grant));
  return {
    retained,
    removed,
    next: [...grants.filter(grant => !matches(grant)), ...retained, ...(scope === undefined ? [] : [{ entity, operation, scope }])],
  };
}

export function diffGrants(before: readonly Grant[], after: readonly Grant[]) {
  const left = new Map(before.map(grant => [grantId(grant), grant]));
  const right = new Map(after.map(grant => [grantId(grant), grant]));
  return { added: [...right].filter(([id]) => !left.has(id)).map(([, grant]) => grant), removed: [...left].filter(([id]) => !right.has(id)).map(([, grant]) => grant) };
}
