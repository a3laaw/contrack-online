import "server-only";
import type { SessionUser } from "./auth";
import { sysDb } from "./db";
import { V4_CATALOG } from "./permissions-v4-catalog";
import { moduleStates } from "./permissions-v4-bundles";
import { authorizeOperation } from "./permissions-v4-policy";
import { roleDraftSchema, rolePilotEnvironment } from "./permissions-v4-role-drafts";

export type CrmPilot = { where: { companyId: number; createdBy?: number }; amount: boolean; allowed: boolean };

/** No enrollment from an inbound request. Only the disposable fixture can bind a dummy user to a specific version. */
export async function loadLocalCrmPilot(actor: SessionUser): Promise<CrmPilot | undefined> {
  if (process.env.PERMISSIONS_V4_LOCAL_CRM_PILOT !== "1" || !rolePilotEnvironment(process.env) || actor.role === "admin" || actor.role === "developer" || actor.companyId <= 0 || actor.homeCompanyId !== actor.companyId) return undefined;
  const enrollment = await sysDb.permissionPilotCrmAccount.findFirst({ where: {
    companyId: actor.companyId, userId: actor.id,
    user: { active: true, companyId: actor.companyId }, company: { isActive: true },
  }, select: {
    roleId: true, revision: true, version: { select: { name: true, grants: true } },
    company: { select: { modules: { select: { code: true, status: true } } } },
  } });
  if (!enrollment) return undefined;
  const blocked: CrmPilot = { where: { companyId: actor.companyId, createdBy: actor.id }, amount: false, allowed: false };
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
