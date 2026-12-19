import "server-only";
import type { SessionUser } from "./auth";
import { sysDb } from "./db";
import { V4_CATALOG } from "./permissions-v4-catalog";
import { moduleStates } from "./permissions-v4-bundles";
import { authorizeOperation } from "./permissions-v4-policy";
import { roleDraftSchema } from "./permissions-v4-role-drafts";
import { CRM_PILOT_ROLE, crmPilotEnvironment } from "./permissions-v4-pilot-config";

export type CrmPilot = { where: { companyId: number; createdBy?: number }; amount: boolean; allowed: boolean };

export function crmPilotReadMetadata({ where, amount }: CrmPilot) {
  return { readOnly: true, scope: where.createdBy === undefined ? "company" : "own", amountVisible: amount } as const;
}

/** Use the same small projection for list and detail; never fetch free text or related records. */
export function crmPilotOpportunitySelect(amount: boolean) {
  return { id: true, opportunityNumber: true, name: true, stage: true, expectedCloseDate: true, source: true, createdAt: true, expectedAmount: amount } as const;
}

/** No enrollment from an inbound request. Only the disposable fixture can bind a dummy user to a specific version. */
export async function loadLocalCrmPilot(actor: SessionUser): Promise<CrmPilot | undefined> {
  if (actor.role !== CRM_PILOT_ROLE) return undefined;
  const blocked: CrmPilot = { where: { companyId: actor.companyId, createdBy: actor.id }, amount: false, allowed: false };
  if (!crmPilotEnvironment(process.env) || actor.companyId <= 0 || actor.homeCompanyId !== actor.companyId) return blocked;
  const enrollment = await sysDb.permissionPilotCrmAccount.findFirst({ where: {
    companyId: actor.companyId, userId: actor.id,
    user: { active: true, companyId: actor.companyId, role: CRM_PILOT_ROLE, tokenVersion: actor.tokenVersion }, company: { isActive: true },
  }, select: {
    roleId: true, revision: true, version: { select: { name: true, grants: true } },
    company: { select: { modules: { select: { code: true, status: true } } } },
  } });
  if (!enrollment) return blocked;
  const parsed = roleDraftSchema.safeParse(enrollment.version);
  if (!parsed.success) return blocked;
  const policy = { companyId: actor.companyId, active: true, modules: moduleStates(enrollment.company.modules) };
  const member = { id: actor.id, companyId: actor.companyId, active: true };
  const sources = [{ id: `${enrollment.roleId}:${enrollment.revision}`, label: enrollment.version.name, inherited: false, grants: parsed.data.grants }];
  const requirement = { catalog: V4_CATALOG, policy, member, entity: "opportunities", operation: "read" as const, sources };
  const companyRecord = { companyId: actor.companyId };
  const ownRecord = { ...companyRecord, ownerId: actor.id };
  const all = authorizeOperation({ ...requirement, record: companyRecord }).allowed;
  if (!all && !authorizeOperation({ ...requirement, record: ownRecord }).allowed) return blocked;
  // Never fetch a sensitive column if its grant doesn't cover the full read result.
  const amount = authorizeOperation({ ...requirement, record: all ? companyRecord : ownRecord, fields: ["expectedAmount"] }).allowed;
  return { where: all ? companyRecord : { ...companyRecord, createdBy: actor.id }, amount, allowed: true };
}
