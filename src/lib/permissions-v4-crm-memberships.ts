export const CRM_MEMBERSHIP_ACTIONS = ["suspend", "reactivate", "revoke"] as const;
export type CrmMembershipAction = typeof CRM_MEMBERSHIP_ACTIONS[number];
export type CrmMembershipState = "active" | "suspended" | "revoked" | "unbound";
export const CRM_STATE_LABELS: Record<CrmMembershipState, string> = {
  active: "نشط", suspended: "موقوف", revoked: "مسحوب", unbound: "لم يُعيّن",
};
export const CRM_ACTION_LABELS: Record<CrmMembershipAction, string> = {
  suspend: "إيقاف مؤقت", reactivate: "إعادة تفعيل", revoke: "سحب التعيين",
};

export function crmMembershipState(active: boolean, hasEnrollment: boolean, revoked: boolean): CrmMembershipState {
  return hasEnrollment ? active ? "active" : "suspended" : revoked ? "revoked" : "unbound";
}

export function crmMembershipTransition(before: CrmMembershipState, action: CrmMembershipAction, crmOn: boolean): CrmMembershipState | undefined {
  if (before === "active" && action === "suspend") return "suspended";
  if (before === "suspended" && action === "reactivate" && crmOn) return "active";
  if ((before === "active" || before === "suspended") && action === "revoke") return "revoked";
  return undefined;
}

export type CrmMembership = {
  id: number; username: string; state: CrmMembershipState; version: number;
  binding: { roleId: string; name: string; revision: number } | null;
};
export type CrmMembershipAudit = {
  id: string; actorName: string; targetName: string; action: CrmMembershipAction;
  previous: CrmMembershipState; next: CrmMembershipState; roleRevision: number; createdAt: string;
};
export type CrmMembershipScreen = {
  company: { id: number; name: string }; crmOn: boolean; members: CrmMembership[]; audit: CrmMembershipAudit[];
};
export type CrmMembershipSelection = { targetId: number; expectedVersion: number; action: CrmMembershipAction };
export type CrmMembershipPreview = {
  company: { id: number; name: string }; target: { id: number; username: string }; before: CrmMembershipState; after: CrmMembershipState;
  action: CrmMembershipAction; token: string; expiresAt: string; binding: { name: string; revision: number };
};
