import { NextRequest, NextResponse } from "next/server";
import { authGuard, jsonError } from "@/lib/api-utils";
import { sysDb } from "@/lib/db";
import { BUNDLE_LEVELS, BUNDLE_MODULES, legacyConfiguredGrants, moduleStates, type BundleSelections } from "@/lib/permissions-v4-bundles";
import { computePermissionsComparison } from "@/lib/permissions-v4-compare";
import { rolePilotEnvironment } from "@/lib/permissions-v4-role-drafts";
import { crmPilotEnvironment } from "@/lib/permissions-v4-pilot-config";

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
  const company = await sysDb.$transaction(tx => tx.company.findFirst({
    where: { id: actor.companyId, isActive: true, users: { some: { id: actor.id, role: "admin", active: true } } },
    select: {
      id: true, name: true,
      modules: { select: { code: true, status: true, updatedAt: true } },
      users: {
        where: { id: userId, role: { not: "developer" } },
        select: { id: true, username: true, role: true, active: true, permissions: { select: { permKey: true, allowed: true } } },
      },
    },
  }), { isolationLevel: "RepeatableRead" });
  const target = company?.users[0];
  if (!company || !target) return jsonError("المستخدم غير موجود في شركتك", 404);
  const { permissions, ...user } = target;
  const states = moduleStates(company.modules);
  const legacy = legacyConfiguredGrants(user.role, permissions);
  const groupParams = req.nextUrl.searchParams.getAll("group");
  const draft: BundleSelections = {};
  if (groupParams.length > BUNDLE_MODULES.length) return jsonError("عدد المجموعات غير صالح", 400);
  for (const value of groupParams) {
    const [rawCode, rawLevel, ...rest] = value.split(":");
    const code = BUNDLE_MODULES.find(item => item === rawCode);
    const level = BUNDLE_LEVELS.find(item => item === rawLevel);
    if (!code || !level || rest.length || draft[code] !== undefined) return jsonError("اختيار المجموعة غير صالح", 400);
    draft[code] = level;
  }
  if (groupParams.length && user.role === "admin") return jsonError("الدور المحمي لا يُنقل إلى المجموعات التشغيلية", 403);
  const moduleVersions = Object.fromEntries(company.modules.map(item => [item.code, item.updatedAt.toISOString()]));
  const comparison = groupParams.length ? computePermissionsComparison({ active: user.active, role: user.role, states, legacy, draft, moduleVersions }) : undefined;
  return NextResponse.json({ company: { id: company.id, name: company.name }, user, states, legacy, comparison, localRolePilot: rolePilotEnvironment(process.env), localCrmMemberships: crmPilotEnvironment(process.env) }, { headers: { "Cache-Control": "private, no-store" } });
}
