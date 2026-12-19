import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authGuard, jsonError } from "@/lib/api-utils";
import type { SessionUser } from "@/lib/auth";
import { sysDb } from "@/lib/db";
import { lockCompanyWrite } from "@/lib/company-write-lock";
import { canOpenPermissionsPreview, moduleStates } from "@/lib/permissions-v4-bundles";
import { diffGrants, grantId } from "@/lib/permissions-v4-policy";
import { normalizeRoleName, roleDraftSchema, rolePilotEnvironment, rolePreviewTokenStatus, validateRoleDraft } from "@/lib/permissions-v4-role-drafts";
import type { RoleDraft } from "@/lib/permissions-v4-role-drafts";

const headers = { "Cache-Control": "private, no-store" };
const reply = (data: Record<string, unknown>) => NextResponse.json(data, { headers });
const shared = globalThis as typeof globalThis & { __v4PilotSecret?: Buffer };
const secret = shared.__v4PilotSecret ??= randomBytes(32);
const checkedPreviewSeconds = 5 * 60;
const maxBodyBytes = 48 * 1024;
class PilotError extends Error { constructor(public status: number, message: string, public code?: string) { super(message); } }

async function actorFor(req: NextRequest) {
  if (!rolePilotEnvironment(process.env)) return { response: jsonError("تجربة الأدوار غير متاحة", 404) } as const;
  const result = await authGuard(req);
  if ("response" in result) return result;
  if (!canOpenPermissionsPreview(result.user)) return { response: jsonError("تجربة الأدوار لمدير الشركة داخل شركته فقط", 403) } as const;
  return { user: result.user } as const;
}

async function companyFor(tx: Prisma.TransactionClient, actor: SessionUser) {
  const company = await tx.company.findFirst({
    where: { id: actor.companyId, isActive: true, users: { some: { id: actor.id, active: true, role: "admin", tokenVersion: actor.tokenVersion } } },
    select: { id: true, modules: { select: { code: true, status: true, updatedAt: true } } },
  });
  if (!company) throw new PilotError(403, "تغيّر سياق الشركة أو صلاحية المدير");
  return company;
}

async function inspect(tx: Prisma.TransactionClient, actor: SessionUser, draft: RoleDraft) {
  const company = await companyFor(tx, actor);
  const name = draft.name;
  const nameKey = normalizeRoleName(name);
  const states = moduleStates(company.modules);
  const grants = validateRoleDraft(draft, states);
  if (!grants) throw new PilotError(400, "بعض المنح غير متاحة في سياق الشركة أو لا تدعم هذا النطاق", "ROLE_GRANTS_UNAVAILABLE");
  const current = draft.roleId ? await tx.permissionPilotRole.findUnique({
    where: { companyId_id: { companyId: company.id, id: draft.roleId } },
  }) : null;
  if (draft.roleId && !current) throw new PilotError(404, "الدور التجريبي غير موجود في شركتك");
  if (current && draft.expectedRevision !== current.revision) throw new PilotError(409, "تغيّر إصدار الدور منذ فتح المسودة. لم تتغير مسودتك. قارنها بالإصدار الأحدث قبل بدء تعديل جديد.", "ROLE_REVISION_CHANGED");
  if (current && await tx.permissionPilotCrmAccount.count({ where: { companyId: company.id, roleId: current.id } })) {
    throw new PilotError(409, "الدور مرتبط بحساب الاختبار. لا يُعدل قبل مراجعة أثر التعيين.");
  }
  const collision = await tx.permissionPilotRole.findUnique({ where: { companyId_nameKey: { companyId: company.id, nameKey } }, select: { id: true } });
  if (collision && collision.id !== current?.id) throw new PilotError(409, "اسم الدور مستخدم في هذه الشركة");
  const old = current ? await tx.permissionPilotVersion.findUniqueOrThrow({ where: { companyId_roleId_revision: { companyId: company.id, roleId: current.id, revision: current.revision } } }) : null;
  const previous = old ? roleDraftSchema.parse({ name: old.name, grants: old.grants }).grants : [];
  const change = diffGrants(previous, grants);
  if (current && current.name === name && !change.added.length && !change.removed.length) throw new PilotError(400, "لا توجد تغييرات لمراجعتها");
  const moduleSnapshot = company.modules.map(item => ({ code: item.code, status: item.status, version: item.updatedAt.toISOString() })).sort((a, b) => a.code.localeCompare(b.code));
  const fingerprint = [actor.id, actor.tokenVersion, company.id, current?.id ?? null, current?.revision ?? 0, name, grants.map(grantId), moduleSnapshot];
  return { current, name, nameKey, grants, change, fingerprint, moduleSnapshot };
}

function digest(fingerprint: unknown, expires: number) {
  return createHmac("sha256", secret).update(JSON.stringify([expires, fingerprint])).digest("hex");
}

function checkPreviewToken(token: string, fingerprint: unknown) {
  const status = rolePreviewTokenStatus(token, Math.floor(Date.now() / 1000), checkedPreviewSeconds, (expires, signature) =>
    timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(digest(fingerprint, expires), "hex")));
  if (status === "changed") throw new PilotError(409, "المعاينة لا تطابق البيانات أو حالة الموديولات الحالية. راجع الأثر من جديد.", "PREVIEW_CONTEXT_CHANGED");
  if (status === "expired") throw new PilotError(409, "انتهت صلاحية المعاينة. أنشئ معاينة جديدة قبل التأكيد.", "PREVIEW_EXPIRED");
}

function responseFor(error: unknown) {
  if (error instanceof PilotError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers });
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
    return NextResponse.json({ error: "تعارض الحفظ. راجع بيانات الدور وحالة الموديولات ثم أنشئ معاينة جديدة.", code: "ROLE_WRITE_CONFLICT" }, { status: 409, headers });
  }
  console.error("permissions v4 role pilot failed", error instanceof Error ? error.name : "unknown");
  return jsonError("تعذّرت تجربة الأدوار", 500);
}

async function bodyWithinLimit(req: NextRequest): Promise<unknown> {
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new PilotError(415, "نوع المحتوى غير صالح");
  const reader = req.body?.getReader();
  if (!reader) throw new PilotError(400, "بيانات الدور مطلوبة");
  const buffers: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > maxBodyBytes) { await reader.cancel(); throw new PilotError(413, "بيانات الدور أكبر من الحد المسموح"); }
    buffers.push(value);
  }
  try { return JSON.parse(Buffer.concat(buffers).toString("utf8")); }
  catch { throw new PilotError(400, "بيانات الدور غير صالحة"); }
}

const isolation = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable } as const;

export async function GET(req: NextRequest) {
  const guard = await actorFor(req);
  if ("response" in guard) return guard.response;
  try {
    const roles = await sysDb.$transaction(async tx => {
      const company = await companyFor(tx, guard.user);
      return tx.permissionPilotRole.findMany({
        where: { companyId: company.id }, take: 100, orderBy: [{ nameKey: "asc" }, { id: "asc" }],
        select: { id: true, name: true, revision: true, versions: { take: 1, orderBy: { revision: "desc" }, select: { grants: true } } },
      });
    }, isolation);
    return reply({ roles: roles.map(({ versions, ...role }) => ({ ...role, grants: versions[0].grants })) });
  } catch (error) { return responseFor(error); }
}

/** Generate a server-approved preview; the next request must be confirmed against the same state. */
export async function POST(req: NextRequest) {
  const guard = await actorFor(req);
  if ("response" in guard) return guard.response;
  try {
    const draft = roleDraftSchema.safeParse(await bodyWithinLimit(req));
    if (!draft.success) return jsonError("بيانات الدور غير صالحة", 400);
    const state = await sysDb.$transaction(tx => inspect(tx, guard.user, draft.data), isolation);
    const expires = Math.floor(Date.now() / 1000) + checkedPreviewSeconds;
    return reply({ token: `${expires}.${digest(state.fingerprint, expires)}`, change: state.change, affectedUsers: [], name: state.name, previousRevision: state.current?.revision ?? 0, nextRevision: (state.current?.revision ?? 0) + 1, moduleSnapshot: state.moduleSnapshot, expiresAt: new Date(expires * 1000).toISOString() });
  } catch (error) { return responseFor(error); }
}

/** A local test role definition only. No company user is assigned or affected. */
export async function PUT(req: NextRequest) {
  const guard = await actorFor(req);
  if ("response" in guard) return guard.response;
  try {
    const body = z.strictObject({ draft: roleDraftSchema, previewToken: z.string().min(1).max(120) }).safeParse(await bodyWithinLimit(req));
    if (!body.success) return jsonError("راجع التغييرات قبل التأكيد", 409);
    const { draft, previewToken } = body.data;
    const result = await sysDb.$transaction(async tx => {
      const company = await lockCompanyWrite(tx, guard.user.companyId);
      if (!company?.active) throw new PilotError(403, "الشركة غير متاحة");
      const state = await inspect(tx, guard.user, draft);
      checkPreviewToken(previewToken, state.fingerprint);
      const companyId = guard.user.companyId;
      if (!state.current && await tx.permissionPilotRole.count({ where: { companyId } }) >= 100) throw new PilotError(409, "وصلت الشركة إلى حد الأدوار التجريبية");
      const row = state.current ? await tx.permissionPilotRole.update({
        where: { companyId_id: { companyId, id: state.current.id }, revision: state.current.revision },
        data: { name: state.name, nameKey: state.nameKey, revision: { increment: 1 } },
      }) : await tx.permissionPilotRole.create({ data: { companyId, name: state.name, nameKey: state.nameKey } });
      await tx.permissionPilotVersion.create({ data: {
        companyId, roleId: row.id, revision: row.revision, name: row.name,
        grants: state.grants.map(grant => ({ ...grant })),
        change: { added: state.change.added.map(grant => ({ ...grant })), removed: state.change.removed.map(grant => ({ ...grant })), previousName: state.current?.name ?? null, moduleSnapshot: state.moduleSnapshot },
        actorId: guard.user.id, actorName: guard.user.username,
      } });
      return { id: row.id, name: row.name, revision: row.revision };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    return reply({ role: result, affectedUsers: [] });
  } catch (error) { return responseFor(error); }
}
