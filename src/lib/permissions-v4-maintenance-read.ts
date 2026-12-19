import "server-only";
import type { Prisma } from "@prisma/client";
import { V4_CATALOG } from "./permissions-v4-catalog";
import { authorizeOperation, type CompanyPolicy, type Decision, type Grant, type Member, type Source } from "./permissions-v4-policy";

const baseOrderFields = { id: true, docNumber: true, title: true, status: true, scheduledDate: true } as const satisfies Prisma.WorkOrderSelect;
type BaseOrder = Prisma.WorkOrderGetPayload<{ select: typeof baseOrderFields }>;
type Request = { mode: "list" } | { mode: "detail"; id: number };
type ReadPolicy = {
  company: CompanyPolicy;
  member: Member;
  sources: readonly Source[];
  legacy: { verified: true; denials: readonly Pick<Grant, "entity" | "operation" | "field">[] } | { verified: false };
};
type Result = { kind: "denied"; reason: Decision["reason"] | "legacy-unverified" } | { kind: "invalid-id" }
  | { kind: "not-found" } | { kind: "list"; orders: BaseOrder[] } | { kind: "detail"; order: BaseOrder };

/**
 * Starter read projection, not wired to a route. The caller must obtain current member,
 * verified legacy restrictions and role sources from the server, not from a request body.
 * Only company scope is supported here. No linked record, free-form description, note,
 * staff/contact value or monetary column is read. Until separately mapped and granted,
 * invoices, materials, customer details and aggregates are not part of this output.
 */
export async function readMaintenanceWorkOrders(
  client: Pick<Prisma.TransactionClient, "workOrder">,
  { company, member, sources, legacy }: ReadPolicy,
  request: Request,
): Promise<Result> {
  const companyId = company.companyId;
  if (!Number.isSafeInteger(companyId) || companyId <= 0 || !Number.isSafeInteger(member.id) || member.id <= 0) return { kind: "denied", reason: "company" };
  if (!legacy.verified) return { kind: "denied", reason: "legacy-unverified" };
  const access = authorizeOperation({ catalog: V4_CATALOG, policy: company, member, record: { companyId },
    entity: "workOrders", operation: "read", sources, compatibilityDenials: legacy.denials });
  if (!access.allowed) return { kind: "denied", reason: access.reason };

  if (request.mode === "detail") {
    if (!Number.isSafeInteger(request.id) || request.id <= 0 || request.id > 2147483647) return { kind: "invalid-id" };
    const order = await client.workOrder.findFirst({ where: { id: request.id, companyId }, select: baseOrderFields });
    return order ? { kind: "detail", order } : { kind: "not-found" };
  }
  const orders = await client.workOrder.findMany({ where: { companyId }, select: baseOrderFields, orderBy: { id: "desc" }, take: 200 });
  return { kind: "list", orders };
}
