import { NextRequest, NextResponse } from "next/server";
import { authGuard } from "@/lib/api-utils";
import { isSuperRole, PERMISSIONS, permsForUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { CORE_MODULE_CODE } from "@/lib/modules-catalog";
import { hasContractingArchive } from "@/lib/modules-server";
import { CONTRACTING_PERM_KEYS } from "@/lib/permissions-catalog";
import type { PermissionArea, PermissionSourcesSnapshot } from "@/lib/permission-sources";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const accountingScreens = new Set([
  "screen_chart_of_accounts", "screen_journal_entries", "screen_ledger", "screen_fiscal_close",
  "screen_financial_statements", "screen_bank_recon", "report_journal",
]);
function area(key: string): PermissionArea {
  if (accountingScreens.has(key)) return "accounting";
  if (key === "screen_opportunities") return "crm";
  if (CONTRACTING_PERM_KEYS.has(key)) return "contracting";
  return "legacy";
}
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await authGuard(req);
  if ("response" in guard) {
    guard.response.headers.set("Cache-Control", headers["Cache-Control"]);
    return guard.response;
  }
  const actor = guard.user;
  const companyId = actor.companyId;
  if (actor.role !== "admin" || companyId <= 0 || actor.homeCompanyId !== companyId) {
    return fail("متاح لمدير الشركة من داخل شركته فقط.", 403);
  }
  const expectedCompanyId = req.headers.get("X-Expected-Company-Id");
  if (expectedCompanyId !== null && expectedCompanyId !== String(companyId)) {
    return fail("تغيّرت الشركة المحددة. افتح العرض من جديد.", 409);
  }
  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!/^[1-9]\d*$/.test(rawId) || !Number.isSafeInteger(id) || id > 2147483647) return fail("معرف غير صالح.", 400);

  // User and UserPermission are not scoped by the generic DB proxy. The two
  // memberships, role and source rows are checked in the same read snapshot.
  const snapshot = await db.$transaction(async (tx) => {
    const currentActor = await tx.user.findFirst({
      where: { id: actor.id, companyId, active: true, role: "admin", tokenVersion: actor.tokenVersion, company: { isActive: true } },
      select: { id: true },
    });
    if (!currentActor) return { kind: "forbidden" } as const;
    const user = await tx.user.findFirst({
      where: { id, companyId, role: { not: "developer" } },
      select: { id: true, username: true, fullName: true, role: true, active: true },
    });
    if (!user) return { kind: "missing" } as const;
    const resolved = await permsForUser(user.id, user.role, tx);
    const rows = await tx.userPermission.findMany({ where: { userId: user.id }, select: { permKey: true, allowed: true } });
    const stored = new Map(rows.map((row) => [row.permKey, row.allowed]));
    const entries: PermissionSourcesSnapshot["entries"] = PERMISSIONS.map(({ key, label }) => ({
      key, label, area: area(key), allowed: resolved[key],
      source: isSuperRole(user.role) ? "bypass" : stored.has(key) ? "explicit" : "default",
      ...(stored.has(key) ? { stored: stored.get(key) } : {}),
    }));
    return { kind: "ok", user, entries } as const;
  }, { isolationLevel: "RepeatableRead" });
  if (snapshot.kind === "forbidden") return fail("متاح لمدير الشركة من داخل شركته فقط.", 403);
  if (snapshot.kind === "missing") return fail("المستخدم غير متاح في هذه الشركة.", 404);
  const activity: PermissionSourcesSnapshot["activity"] = {
    accounting: actor.modules?.includes(CORE_MODULE_CODE) === true,
    crm: actor.modules?.includes("crm") === true,
    contracting: actor.modules?.includes("contracting") ? "active"
      : await hasContractingArchive(companyId, actor.modules) ? "archive" : "inactive",
  };
  return NextResponse.json({ companyId, user: snapshot.user, activity, entries: snapshot.entries } satisfies PermissionSourcesSnapshot, { headers });
}
