import { z } from "zod";
import { V4_CATALOG } from "./permissions-v4-catalog";
import type { BundleModule, ModuleState } from "./permissions-v4-bundles";
import { grantId, OPERATIONS, SCOPES, validPolicyGrant } from "./permissions-v4-policy";
import type { Grant } from "./permissions-v4-policy";

const grantSchema = z.strictObject({ entity: z.string().max(60), operation: z.enum(OPERATIONS), scope: z.enum(SCOPES), field: z.string().max(60).optional() });
export const roleDraftSchema = z.strictObject({
  roleId: z.string().uuid().optional(),
  expectedRevision: z.number().int().min(1).max(2147483647).optional(),
  name: z.string().trim().min(1).max(80).refine(value => !/[\p{Cc}\p{Cf}]/u.test(value)),
  grants: z.array(grantSchema).max(300),
}).refine(draft => Boolean(draft.roleId) === (draft.expectedRevision !== undefined), { message: "يلزم إصدار البداية عند تعديل دور موجود" });
export type RoleDraft = z.infer<typeof roleDraftSchema>;

export function normalizeRoleName(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}
const protectedNames = new Set(["admin", "developer", "role administrator", "مدير النظام", "مدير الصلاحيات", "المطور"]);
const archiveSafe = new Set(["read", "print", "export"]);

export function validateRoleDraft(draft: RoleDraft, states: Readonly<Record<BundleModule, ModuleState>>): Grant[] | null {
  if (protectedNames.has(normalizeRoleName(draft.name))) return null;
  const result = new Map<string, Grant>();
  for (const grant of draft.grants) {
    if (!validPolicyGrant(V4_CATALOG, grant)) return null;
    const code = V4_CATALOG[grant.entity].module;
    const state = states[code];
    if (state !== "core" && state !== "active" && !(code === "contracting" && state === "archive" && archiveSafe.has(grant.operation))) return null;
    if (result.has(grantId(grant))) return null;
    result.set(grantId(grant), grant);
  }
  for (const grant of result.values()) {
    if (grant.field === undefined) continue;
    // A field alone is not usable. A more expansive field scope would hide an accidental
    // broad grant if somebody later adds a broader base operation, so reject it here.
    const same = { entity: grant.entity, operation: grant.operation, scope: grant.scope };
    if (!result.has(grantId(same)) && !result.has(grantId({ ...same, scope: "company" }))) return null;
  }
  return [...result.entries()].sort(([left], [right]) => left.localeCompare(right, "en")).map(([, grant]) => grant);
}

export function rolePilotEnvironment(env: Readonly<Record<string, string | undefined>>): boolean {
  if (env.NODE_ENV !== "development" || env.NEXT_PUBLIC_PERMISSIONS_V4_PREVIEW !== "1" || env.PERMISSIONS_V4_LOCAL_ROLE_PILOT !== "1") return false;
  const local = (value?: string) => {
    if (!value) return false;
    try {
      const url = new URL(value);
      return (url.protocol === "postgresql:" || url.protocol === "postgres:") && url.hostname === "127.0.0.1" && url.pathname === "/contrack_permissions_pilot" && !url.search;
    } catch { return false; }
  };
  return local(env.DATABASE_URL) && local(env.DIRECT_URL);
}
