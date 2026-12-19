import { NextRequest, NextResponse } from "next/server";
import { authGuard, jsonError } from "@/lib/api-utils";
import { sysDb } from "@/lib/db";
import { legacyConfiguredGrants, moduleStates } from "@/lib/permissions-v4-bundles";

/** Read-only comparison. No draft, assignment, or effective ACL is persisted. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (process.env.NEXT_PUBLIC_PERMISSIONS_V4_PREVIEW !== "1") return jsonError("الشاشة غير متاحة", 404);
  const guard = await authGuard(req);
  if ("response" in guard) return guard.response;
  const actor = guard.user;
  if (actor.role !== "admin" || actor.companyId <= 0 || actor.homeCompanyId !== actor.companyId) {
    return jsonError("المراجعة متاحة لمدير الشركة داخل شركته فقط", 403);
  }
  const { id } = await params;
  const userId = Number(id);
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(userId) || userId <= 0 || userId > 2147483647) {
    return jsonError("معرّف المستخدم غير صالح", 400);
  }
  // Explicit membership predicates because User is a global governance model in db.ts.
  const company = await sysDb.company.findFirst({
    where: { id: actor.companyId, isActive: true, users: { some: { id: actor.id, role: "admin", active: true } } },
    select: {
      id: true, name: true,
      modules: { select: { code: true, status: true } },
      users: {
        where: { id: userId, role: { not: "developer" } },
        select: { id: true, username: true, role: true, active: true, permissions: { select: { permKey: true, allowed: true } } },
      },
    },
  });
  const target = company?.users[0];
  if (!company || !target) return jsonError("المستخدم غير موجود في شركتك", 404);
  const { permissions, ...user } = target;
  return NextResponse.json({ company: { id: company.id, name: company.name }, user, states: moduleStates(company.modules), legacy: legacyConfiguredGrants(user.role, permissions) }, { headers: { "Cache-Control": "private, no-store" } });
}
