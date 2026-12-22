export type PermissionSource = "explicit" | "default" | "bypass";
export type PermissionArea = "accounting" | "crm" | "contracting" | "legacy";
export interface PermissionSourcesSnapshot {
  companyId: number;
  user: { id: number; username: string; fullName: string; role: string; active: boolean };
  activity: { accounting: boolean; crm: boolean; contracting: "active" | "archive" | "inactive" };
  entries: { key: string; label: string; area: PermissionArea; allowed: boolean; source: PermissionSource; stored?: boolean }[];
}
