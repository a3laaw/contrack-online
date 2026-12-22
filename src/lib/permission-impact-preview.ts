import { isSuperRole, roleDefaultAllowed } from "@/lib/permissions-catalog";
import type { PermissionSource, PermissionSourcesSnapshot } from "@/lib/permission-sources";

type Entry = PermissionSourcesSnapshot["entries"][number];
export type PermissionWhatIfChange = { key: string; explicit: boolean | null };
type Outcome = { allowed: boolean; source: PermissionSource; stored?: boolean };
export type PermissionWhatIfRow = Pick<Entry, "key" | "label" | "area"> & {
  current: Outcome;
  simulated: Outcome;
  effect: "gained" | "lost" | "source-only" | "unchanged";
};

/** Simulate legacy per-user overrides only. No requests, persistence, or access decisions. */
export function previewPermissionImpact(
  snapshot: PermissionSourcesSnapshot,
  scope: { companyId: number; userId: number },
  changes: readonly PermissionWhatIfChange[],
) {
  if (scope.companyId <= 0 || snapshot.companyId !== scope.companyId || snapshot.user.id !== scope.userId) {
    throw new Error("Permission snapshot context changed.");
  }
  const valid = new Set(snapshot.entries.map(({ key }) => key));
  const staged = new Map<string, boolean | null>();
  for (const change of changes) {
    if (!valid.has(change.key) || staged.has(change.key) || (change.explicit !== null && typeof change.explicit !== "boolean")) {
      throw new Error("Invalid staged permission change.");
    }
    staged.set(change.key, change.explicit);
  }
  const rows: PermissionWhatIfRow[] = snapshot.entries.map(({ key, label, area, allowed, source, stored }) => {
    const current: Outcome = { allowed, source, ...(stored === undefined ? {} : { stored }) };
    const explicit = staged.get(key);
    if (explicit === undefined) return { key, label, area, current, simulated: { ...current }, effect: "unchanged" };
    const simulated: Outcome = isSuperRole(snapshot.user.role)
      ? { allowed: true, source: "bypass", ...(explicit === null ? {} : { stored: explicit }) }
      : explicit === null
        ? { allowed: roleDefaultAllowed(snapshot.user.role, key), source: "default" }
        : { allowed: explicit, source: "explicit", stored: explicit };
    const effect = current.allowed !== simulated.allowed ? (simulated.allowed ? "gained" : "lost")
      : current.source !== simulated.source || current.stored !== simulated.stored ? "source-only" : "unchanged";
    return { key, label, area, current, simulated, effect };
  });
  return { companyId: snapshot.companyId, user: { ...snapshot.user }, activity: { ...snapshot.activity }, rows };
}
