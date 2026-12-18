import "server-only";
import type { SessionUser } from "@/lib/auth";
import { jsonError } from "@/lib/api-utils";
import { enabledModuleCodes, hasContractingArchive } from "@/lib/modules-server";
import { allowsContractingOperation, type ContractingOperation } from "@/lib/contracting-operation";

/** Add this after the existing permission and company-scope check, before any operation. */
export async function contractingOperationGuard(user: SessionUser, operation: ContractingOperation) {
  const active = user.modules?.includes("contracting") === true
    || (user.companyId === 0 && user.role === "developer");
  const archived = !active && operation === "history"
    && await hasContractingArchive(user.companyId, user.modules);
  if (allowsContractingOperation(active ? "active" : archived ? "archived" : "never", operation)) return null;
  return jsonError(operation === "history"
    ? "لا يوجد سجل مقاولات متاح لهذه الشركة."
    : "المقاولات غير مفعّلة لهذه الشركة. السجل السابق متاح للقراءة فقط حسب الصلاحية.", 403);
}

/** A verified public operating link does not give the company's activity entitlement. */
export async function allowsContractingLinkOperation(companyId: number): Promise<boolean> {
  if (companyId <= 0) return false;
  const enabled = await enabledModuleCodes(companyId);
  return allowsContractingOperation(enabled?.includes("contracting") ? "active" : "never", "operate");
}
