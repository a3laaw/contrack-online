import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authGuard } from "@/lib/api-utils";
import type { SessionUser } from "@/lib/auth";
import { sysDb } from "@/lib/db";
import { lockCompanyWrite } from "@/lib/company-write-lock";
import { canOpenPermissionsPreview } from "@/lib/permissions-v4-bundles";
import { CRM_MEMBERSHIP_ACTIONS, crmMembershipState, crmMembershipTransition } from "@/lib/permissions-v4-crm-memberships";
import type { CrmMembershipPreview, CrmMembershipSelection, CrmMembershipState } from "@/lib/permissions-v4-crm-memberships";
import { CRM_PILOT_ROLE, crmPilotEnvironment } from "@/lib/permissions-v4-pilot-config";
import { rolePreviewTokenStatus } from "@/lib/permissions-v4-role-drafts";

const headers = { "Cache-Control": "private, no-store" };
const ttl = 300;
const maxInt = 2147483647;
const bodyLimit = 4096;
const selectionSchema = z.strictObject({ targetId: z.number().int().min(1).max(maxInt), expectedVersion: z.number().int().min(0).max(maxInt - 1), action: z.enum(CRM_MEMBERSHIP_ACTIONS) });
const commitSchema = z.strictObject({ selection: selectionSchema, previewToken: z.string().min(1).max(120) });
const isolation = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable } as const;
const shared = globalThis as typeof globalThis & { __v4CrmMembershipSecret?: Buffer };
const secret = shared.__v4CrmMembershipSecret ??= randomBytes(32);

class LifecycleError extends Error { constructor(public status: number, message: string, public code?: string) { super(message); } }
const respond = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });
function respondError(error: unknown) {
  if (error instanceof LifecycleError) return respond({ error: error.message, code: error.code }, error.status);
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2025", "P2034"].includes(error.code)) return respond({ error: "تغيّر حساب الاختبار أثناء الحفظ. حدّث القائمة وأنشئ معاينة جديدة.", code: "MEMBERSHIP_CHANGED" }, 409);
  console.error("permissions v4 membership lifecycle failed", error instanceof Error ? error.name : "unknown");
  return respond({ error: "تعذّر تحديث حساب الاختبار" }, 500);
}

async function getActor(req: NextRequest) {
  if (!crmPilotEnvironment(process.env)) return { response: respond({ error: "إدارة حسابات الاختبار المحلية غير متاحة" }, 404) } as const;
  const guard = await authGuard(req);
  if ("response" in guard) return guard;
  if (!canOpenPermissionsPreview(guard.user)) return { response: respond({ error: "إدارة حسابات الاختبار لمدير الشركة داخل شركته فقط" }, 403) } as const;
  return { user: guard.user } as const;
}

async function companyFor(tx: Prisma.TransactionClient, actor: SessionUser) {
  const company = await tx.company.findFirst({
    where: { id: actor.companyId, isActive: true, users: { some: { id: actor.id, role: "admin", tokenVersion: actor.tokenVersion, active: true } } },
    select: { id: true, name: true, modules: { where: { code: "crm" }, select: { status: true, updatedAt: true } } },
  });
  if (!company) throw new LifecycleError(403, "تغيّر سياق الشركة أو صلاحية المدير");
  return { company: { id: company.id, name: company.name }, crmOn: company.modules[0]?.status === "active", moduleVersion: company.modules[0]?.updatedAt.toISOString() ?? null };
}

function scopedAccounts(companyId: number) { return { companyId, role: CRM_PILOT_ROLE }; }
function accountSelect(companyId: number) {
  return { id: true, username: true, active: true, tokenVersion: true, permissionCrmPilotAccounts: {
    where: { companyId }, take: 1, select: { roleId: true, revision: true, version: { select: { name: true } } },
  } } as const;
}

async function inspect(tx: Prisma.TransactionClient, actor: SessionUser, selection: CrmMembershipSelection) {
  const info = await companyFor(tx, actor);
  const target = await tx.user.findFirst({ where: { ...scopedAccounts(info.company.id), id: selection.targetId }, select: accountSelect(info.company.id) });
  if (!target) throw new LifecycleError(404, "حساب الاختبار غير موجود في شركتك");
  if (target.tokenVersion !== selection.expectedVersion) throw new LifecycleError(409, "تغيّر الحساب منذ فتح المراجعة. حدّث القائمة وأنشئ معاينة جديدة.", "MEMBERSHIP_CHANGED");
  const enrollment = target.permissionCrmPilotAccounts[0];
  if (!enrollment) throw new LifecycleError(409, "لا يوجد تعيين قائم لهذا الحساب. لا يمكن إنشاء تعيين هنا.", "MEMBERSHIP_NOT_ASSIGNED");
  const before: CrmMembershipState = target.active ? "active" : "suspended";
  const after = crmMembershipTransition(before, selection.action, info.crmOn);
  if (!after) throw new LifecycleError(409, "هذا الإجراء لا يناسب حالة الحساب أو الموديول الحالية.", "MEMBERSHIP_TRANSITION_UNAVAILABLE");
  const binding = { roleId: enrollment.roleId, name: enrollment.version.name, revision: enrollment.revision };
  const fingerprint = [actor.id, actor.tokenVersion, info.company.id, target.id, target.tokenVersion, before, after, selection.action, binding, info.moduleVersion];
  return { ...info, before, after, target, binding, fingerprint };
}

function signature(expires: number, fingerprint: unknown) {
  return createHmac("sha256", secret).update(JSON.stringify([expires, fingerprint])).digest("hex");
}

async function boundedJson(req: NextRequest): Promise<unknown> {
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new LifecycleError(415, "نوع المحتوى غير صالح");
  const reader = req.body?.getReader();
  if (!reader) throw new LifecycleError(400, "بيانات المراجعة مطلوبة");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > bodyLimit) { await reader.cancel(); throw new LifecycleError(413, "بيانات المراجعة أكبر من الحد المسموح"); }
    chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new LifecycleError(400, "بيانات المراجعة غير صالحة"); }
}

export async function GET(req: NextRequest) {
  const guard = await getActor(req);
  if ("response" in guard) return guard.response;
  try {
    const screen = await sysDb.$transaction(async tx => {
      const { company, crmOn } = await companyFor(tx, guard.user);
      const users = await tx.user.findMany({ where: scopedAccounts(company.id), select: accountSelect(company.id), orderBy: { id: "asc" }, take: 100 });
      const audit = await tx.permissionPilotMembershipAudit.findMany({ where: { companyId: company.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50 });
      const revoked = new Set((await tx.permissionPilotMembershipAudit.findMany({ where: { companyId: company.id, action: "revoke", targetId: { in: users.map(user => user.id) } }, distinct: ["targetId"], select: { targetId: true } })).map(event => event.targetId));
      const members = users.map(user => {
        const binding = user.permissionCrmPilotAccounts[0];
        return { id: user.id, username: user.username, state: crmMembershipState(user.active, Boolean(binding), revoked.has(user.id)), version: user.tokenVersion,
          binding: binding ? { roleId: binding.roleId, name: binding.version.name, revision: binding.revision } : null };
      });
      return { company, crmOn, members, audit };
    }, isolation);
    return respond(screen);
  } catch (error) { return respondError(error); }
}

/** Read-only, signed preview; clients cannot add or edit a role binding. */
export async function POST(req: NextRequest) {
  const guard = await getActor(req);
  if ("response" in guard) return guard.response;
  try {
    const parsed = selectionSchema.safeParse(await boundedJson(req));
    if (!parsed.success) throw new LifecycleError(400, "الإجراء أو الحساب غير صالح");
    const state = await sysDb.$transaction(tx => inspect(tx, guard.user, parsed.data), isolation);
    const expires = Math.floor(Date.now() / 1000) + ttl;
    const preview: CrmMembershipPreview = { company: state.company, target: { id: state.target.id, username: state.target.username }, before: state.before, after: state.after, action: parsed.data.action,
      token: `${expires}.${signature(expires, state.fingerprint)}`, expiresAt: new Date(expires * 1000).toISOString(), binding: { name: state.binding.name, revision: state.binding.revision } };
    return respond(preview);
  } catch (error) { return respondError(error); }
}

export async function PUT(req: NextRequest) {
  const guard = await getActor(req);
  if ("response" in guard) return guard.response;
  try {
    const parsed = commitSchema.safeParse(await boundedJson(req));
    if (!parsed.success) throw new LifecycleError(400, "يلزم تأكيد المعاينة الحالية");
    const { selection, previewToken } = parsed.data;
    const result = await sysDb.$transaction(async tx => {
      // Same company lock as changes to administrative user accounts. The whole
      // lifecycle write, persistent binding change and audit commit together.
      const company = await lockCompanyWrite(tx, guard.user.companyId);
      if (!company?.active) throw new LifecycleError(403, "الشركة غير متاحة");
      const snapshot = await inspect(tx, guard.user, selection);
      const validity = rolePreviewTokenStatus(previewToken, Math.floor(Date.now() / 1000), ttl, (expires, provided) =>
        timingSafeEqual(Buffer.from(provided, "hex"), Buffer.from(signature(expires, snapshot.fingerprint), "hex")));
      if (validity !== "valid") throw new LifecycleError(409, validity === "expired" ? "انتهت صلاحية المعاينة. أنشئ معاينة جديدة." : "تغيّرت بيانات المراجعة. أنشئ معاينة جديدة.", validity === "expired" ? "PREVIEW_EXPIRED" : "PREVIEW_CONTEXT_CHANGED");
      const companyId = snapshot.company.id;
      if (selection.action === "revoke") {
        await tx.permissionPilotCrmAccount.delete({ where: { companyId_userId: { companyId, userId: snapshot.target.id } } });
      }
      await tx.user.update({ where: { id: snapshot.target.id, role: CRM_PILOT_ROLE, companyId, tokenVersion: selection.expectedVersion }, data: { active: snapshot.after === "active", tokenVersion: { increment: 1 } } });
      const event = await tx.permissionPilotMembershipAudit.create({ data: {
        companyId, targetId: snapshot.target.id, targetName: snapshot.target.username, actorId: guard.user.id, actorName: guard.user.username,
        action: selection.action, previous: snapshot.before, next: snapshot.after, roleId: snapshot.binding.roleId, roleRevision: snapshot.binding.revision,
      } });
      return { targetId: snapshot.target.id, state: snapshot.after, auditId: event.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    return respond(result);
  } catch (error) { return respondError(error); }
}
