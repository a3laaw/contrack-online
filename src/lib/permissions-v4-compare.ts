import { BUNDLE_MODULES, legacyModuleFor, selectableLevels, type BundleModule, type BundleSelections, type LegacyGrant, type ModuleState } from "./permissions-v4-bundles";
import { bundleGrants, PLANNER_LIMITATIONS, V4_CATALOG } from "./permissions-v4-catalog";
import type { Grant, Operation, Scope } from "./permissions-v4-policy";

type Mapping = { entity: string; operation: Operation; key: string; reach: string; currentScope: Scope };
// Only verified gates are an equivalence candidate. A mapped entry represents the
// listed endpoints' operation/row gate, not every output, aggregate or import route.
const reviewed: readonly Mapping[] = [
  { entity: "customers", operation: "read", key: "screen_customers", reach: "GET /api/customers (قائمة العملاء)", currentScope: "company" },
  { entity: "workOrders", operation: "read", key: "screen_maintenance", reach: "GET /api/maintenance/orders (قائمة أوامر العمل)", currentScope: "company" },
  { entity: "workOrders", operation: "create", key: "screen_maintenance", reach: "POST /api/maintenance/orders (إنشاء تحت شروط المستند)", currentScope: "company" },
  { entity: "workOrders", operation: "update", key: "screen_maintenance", reach: "PATCH /api/maintenance/orders/[id] (أمر مفتوح فقط)", currentScope: "company" },
  { entity: "maintenanceContracts", operation: "read", key: "screen_maintenance", reach: "GET /api/maintenance/contracts (القائمة)", currentScope: "company" },
  { entity: "opportunities", operation: "read", key: "screen_opportunities", reach: "GET /api/opportunities (القائمة)", currentScope: "company" },
  { entity: "opportunities", operation: "create", key: "screen_opportunities", reach: "POST /api/opportunities (إنشاء)", currentScope: "company" },
  { entity: "opportunities", operation: "update", key: "screen_opportunities", reach: "PATCH /api/opportunities/[id] (ضمن شروط المراحل)", currentScope: "company" },
];

export type DeltaOutcome = "same" | "expanded" | "reduced" | "unresolved";
export type RightsDelta = { entity: string; operation: Operation; before: Scope[]; after: Scope[]; outcome: DeltaOutcome; key?: string; source?: LegacyGrant["source"]; explicitDeny?: boolean; grantGenerations?: { scope: Scope; field?: string; generation: number | null }[]; detail: string };
const overlaps = (left: readonly Scope[], right: readonly Scope[]) => left.every(scope => right.includes(scope) || right.includes("company"));
function classify(before: Scope[], after: Scope[], unresolved: boolean): DeltaOutcome {
  if (unresolved) return "unresolved";
  const coveredBefore = overlaps(before, after), coveredAfter = overlaps(after, before);
  return coveredBefore && coveredAfter ? "same" : coveredAfter ? "reduced" : coveredBefore ? "expanded" : "unresolved";
}

export function computePermissionsComparison(input: {
  active: boolean; role: string; states: Record<BundleModule, ModuleState>; legacy: readonly LegacyGrant[]; draft: BundleSelections;
  moduleVersions: Partial<Record<BundleModule, string>>;
}) {
  const byKey = new Map(input.legacy.map(grant => [grant.key, grant]));
  const modules = BUNDLE_MODULES.flatMap(code => {
    const level = input.draft[code];
    const state = input.states[code];
    if (level === undefined) return [];
    const valid = selectableLevels(state).includes(level);
    const candidate = valid ? bundleGrants(code, level) : [];
    const legacyContext = input.legacy.filter(item => legacyModuleFor(item.key) === code && (item.allowed || item.explicit !== null));
    const mapping = reviewed.filter(item => V4_CATALOG[item.entity].module === code);
    const relevant = new Map<string, { entity: string; operation: Operation }>();
    const pair = (entity: string, operation: Operation) => `${entity}:${operation}`;
    for (const item of [...mapping, ...candidate]) relevant.set(pair(item.entity, item.operation), item);
    const proposed = (grant: Grant) => input.active && valid && state !== "inactive"
      && (state !== "archive" || ["read", "print", "export"].includes(grant.operation));
    const delta: RightsDelta[] = [...relevant].map(([id, item]) => {
      const match = mapping.find(entry => pair(entry.entity, entry.operation) === id);
      const current = match ? byKey.get(match.key) : undefined;
      const before: Scope[] = input.active && current?.allowed && (state === "active" || state === "core") && match ? [match.currentScope] : [];
      const requested = candidate.filter(grant => pair(grant.entity, grant.operation) === id);
      const after = requested.filter(proposed).map(grant => grant.scope);
      const needsGeneration = code === "contracting" && !["read", "print", "export"].includes(item.operation);
      const grantGenerations = needsGeneration ? requested.map(grant => ({ scope: grant.scope, field: grant.field, generation: grant.archiveReview ?? null })) : undefined;
      const scopePending = valid && level !== "none" && Boolean(PLANNER_LIMITATIONS[code]);
      const unresolved = !valid || !match || !current || state === "archive" || scopePending || grantGenerations?.some(grant => grant.generation == null) === true;
      const outcome = classify(before, after, unresolved);
      return { entity: item.entity, operation: item.operation, before, after, outcome, key: match?.key, source: current?.source,
        explicitDeny: current?.explicit === false, grantGenerations, detail: match?.reach ?? "لا توجد مطابقة موثقة لمسار الخادم", };
    });
    const explicitlyDenied = legacyContext.filter(item => item.explicit === false);
    const unverified = legacyContext.filter(item => !mapping.some(entry => entry.key === item.key) || item.explicit === false);
    return [{ code, level, state, valid, moduleVersion: input.moduleVersions[code] ?? null, delta, explicitlyDenied, unverified,
      note: PLANNER_LIMITATIONS[code] ?? null }];
  });
  const sharedLegacy = input.legacy.filter(item => !legacyModuleFor(item.key) && (item.allowed || item.explicit !== null));
  return { modules, sharedLegacy, activation: "blocked" as const, active: input.active, scope: "verified route subset only" as const };
}
