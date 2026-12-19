import "server-only";
import type { Prisma } from "@prisma/client";
import { isWoStatus, WO_STATUSES, type WoStatus } from "./maintenance-constants";
import { V4_CATALOG } from "./permissions-v4-catalog";
import { authorizeOperation, type CompanyPolicy, type Decision, type Grant, type Member, type Source } from "./permissions-v4-policy";

const baseOrderFields = { id: true, docNumber: true, status: true, scheduledDate: true } as const satisfies Prisma.WorkOrderSelect;
type BaseOrder = Prisma.WorkOrderGetPayload<{ select: typeof baseOrderFields }>;
type Request = { mode: "list" } | { mode: "detail"; id: number } | { mode: "counts" };
type ReadPolicy = {
  company: CompanyPolicy;
  member: Member;
  sources: readonly Source[];
  legacy: { verified: true; denials: readonly Pick<Grant, "entity" | "operation" | "field">[] } | { verified: false };
};
type Result = { kind: "denied"; reason: Decision["reason"] | "legacy-unverified" } | { kind: "invalid-id" }
  | { kind: "not-found" } | { kind: "list"; orders: BaseOrder[] } | { kind: "detail"; order: BaseOrder }
  | { kind: "counts"; byStatus: Record<WoStatus, number> };

/**
 * Starter read projection, not wired to a route. The caller must obtain current member,
 * verified legacy restrictions and role sources from the server, not from a request body.
 * Only company scope is supported here. No title, linked record, free-form text,
 * staff/contact value or monetary column is read. The independent counts group only
 * recognized work-order statuses, with no contract, scheduling or invoice totals.
 */
export async function readMaintenanceWorkOrders(
  client: Pick<Prisma.TransactionClient, "workOrder">,
  { company, member, sources, legacy }: ReadPolicy,
  request: Request,
): Promise<Result> {
  const companyId = company.companyId;
  if (!Number.isSafeInteger(companyId) || companyId <= 0 || !Number.isSafeInteger(member.id) || member.id <= 0
    || !company.active || !member.active || member.companyId !== companyId) return { kind: "denied", reason: "company" };
  if (company.modules.maintenance !== "active") return { kind: "denied", reason: "inactive" };
  if (!legacy.verified) return { kind: "denied", reason: "legacy-unverified" };
  const access = authorizeOperation({ catalog: V4_CATALOG, policy: company, member, record: { companyId },
    entity: "workOrders", operation: "read", sources, compatibilityDenials: legacy.denials });
  if (!access.allowed) return { kind: "denied", reason: access.reason };

  const where = { companyId, status: { in: [...WO_STATUSES] } };
  if (request.mode === "counts") {
    const rows = await client.workOrder.groupBy({ where, by: ["status"], _count: { _all: true } });
    const byStatus = Object.fromEntries(WO_STATUSES.map(status => [status, 0])) as Record<WoStatus, number>;
    for (const row of rows) if (isWoStatus(row.status)) byStatus[row.status] = row._count._all;
    return { kind: "counts", byStatus };
  }
  if (request.mode === "detail") {
    if (!Number.isSafeInteger(request.id) || request.id <= 0 || request.id > 2147483647) return { kind: "invalid-id" };
    const order = await client.workOrder.findFirst({ where: { ...where, id: request.id }, select: baseOrderFields });
    return order ? { kind: "detail", order } : { kind: "not-found" };
  }
  const orders = await client.workOrder.findMany({ where, select: baseOrderFields, orderBy: { id: "desc" }, take: 200 });
  return { kind: "list", orders };
}
