import "server-only";
import type { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/auth";
import { contractHistoryWriteGuard, contractingInactiveForCompany } from "@/lib/api-utils";

/** Source of ownership is the persisted, same-company work order, never the request or invoice wording. */
export function needsMaintenanceInvoiceOwner(user: SessionUser): boolean {
  return contractingInactiveForCompany(user) && user.modules?.includes("maintenance") === true;
}

export async function invoiceHistoryWriteGuard(
  client: Pick<Prisma.TransactionClient, "workOrder">,
  user: SessionUser,
  invoice: { id: number; contractId: number | null },
) {
  if (!needsMaintenanceInvoiceOwner(user) || invoice.contractId == null) {
    return contractHistoryWriteGuard(user, invoice.contractId);
  }
  const workOrder = await client.workOrder.findFirst({
    where: { companyId: user.companyId, invoiceId: invoice.id, contractId: invoice.contractId },
    select: { id: true },
  });
  return contractHistoryWriteGuard(user, invoice.contractId, workOrder != null);
}
