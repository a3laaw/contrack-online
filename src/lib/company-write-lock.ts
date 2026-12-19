import "server-only";
import type { Prisma } from "@prisma/client";

/** Rules-changing writers acquire the tenant row first. Use READ COMMITTED for
 * a writer that must read the latest module/membership state after waiting. */
export async function lockCompanyWrite(tx: Prisma.TransactionClient, companyId: number) {
  const [company] = await tx.$queryRaw<Array<{ id: number; active: boolean }>>`
    SELECT id, is_active AS active FROM companies WHERE id = ${companyId} FOR UPDATE
  `;
  return company;
}
