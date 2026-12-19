import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import { sysDb } from "@/lib/db";
import { lockCompanyWrite } from "@/lib/company-write-lock";
import { hashPassword, type SessionUser } from "@/lib/auth";
import { adminGuard, audit, jsonError, ok } from "@/lib/api-utils";
import { CRM_PILOT_ROLE } from "@/lib/permissions-v4-pilot-config";

type P = { params: Promise<{ id: string }> };
class CompanyUserError extends Error { constructor(public status: number, message: string) { super(message); } }
function adminResult(error: unknown) {
  if (error instanceof CompanyUserError) return jsonError(error.message, error.status);
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return jsonError("تعارض تعديل المستخدم. أعد المحاولة بعد تحديث القائمة.", 409);
  throw error;
}
function userId(value: string): number | undefined {
  const id = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(id) || id <= 0 || id > 2147483647) return undefined;
  return id;
}

async function companyUserTransaction<T>(actor: SessionUser, id: number, run: (tx: Prisma.TransactionClient, target: { id: number; username: string; role: string; active: boolean }) => Promise<T>): Promise<T> {
  if (actor.companyId <= 0) throw new CompanyUserError(403, "اختر شركة قبل تعديل المستخدمين");
  return sysDb.$transaction(async tx => {
    // A lock shared by all admin-account mutations in this route. Read actor, target
    // and remaining active admins only after obtaining it, then audit before commit.
    const company = await lockCompanyWrite(tx, actor.companyId);
    if (!company?.active) throw new CompanyUserError(403, "الشركة غير متاحة");
    const authorized = await tx.user.findFirst({ where: {
      id: actor.id, role: actor.role, active: true, tokenVersion: actor.tokenVersion,
      ...(actor.role === "developer" ? { companyId: null } : { companyId: actor.companyId, role: "admin" }),
    }, select: { id: true } });
    if (!authorized) throw new CompanyUserError(403, "لم تعد تملك صلاحية إدارة المستخدمين في هذه الشركة");
    const target = await tx.user.findFirst({ where: { id, companyId: actor.companyId, role: { notIn: ["developer", CRM_PILOT_ROLE] } }, select: { id: true, username: true, role: true, active: true } });
    if (!target) throw new CompanyUserError(404, "المستخدم غير موجود في شركتك");
    return run(tx, target);
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

async function preserveLastAdmin(tx: Prisma.TransactionClient, companyId: number, target: { id: number; role: string; active: boolean }) {
  if (target.role !== "admin" || !target.active) return;
  const other = await tx.user.findFirst({ where: { companyId, id: { not: target.id }, role: "admin", active: true }, select: { id: true } });
  if (!other) throw new CompanyUserError(409, "لا يمكن سحب صلاحية آخر مدير نشط في الشركة");
}

export async function PATCH(req: NextRequest, { params }: P) {
  const guard = await adminGuard(req);
  if ("response" in guard) return guard.response;
  const id = userId((await params).id);
  if (id === undefined) return jsonError("معرف غير صالح");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || Array.isArray(body) || typeof body !== "object") return jsonError("بيانات المستخدم غير صالحة");
  const data: Prisma.UserUpdateInput = {};
  if (body.password !== undefined && body.password !== "") {
    if (typeof body.password !== "string" || body.password.length < 6) return jsonError("كلمة المرور يجب أن تكون 6 أحرف على الأقل");
    const { hash, salt } = hashPassword(body.password);
    data.passwordHash = hash; data.salt = salt;
  }
  if (body.fullName !== undefined) data.fullName = String(body.fullName);
  if (body.jobTitle !== undefined) data.jobTitle = String(body.jobTitle);
  if (body.role !== undefined) {
    if (body.role !== "admin" && body.role !== "secretary") return jsonError("الدور غير صحيح (admin أو secretary)");
    data.role = body.role;
  }
  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") return jsonError("حالة الحساب غير صالحة");
    data.active = body.active;
  }
  try {
    const user = await companyUserTransaction(guard.user, id, async (tx, target) => {
      if (data.active === false && id === guard.user.id) throw new CompanyUserError(400, "لا يمكنك إيقاف حسابك الحالي");
      if (data.role === "secretary" || data.active === false) await preserveLastAdmin(tx, guard.user.companyId, target);
      const updated = await tx.user.update({ where: { id, companyId: guard.user.companyId }, data, select: { id: true, username: true, role: true, fullName: true, jobTitle: true, active: true } });
      await audit(tx, { username: guard.user.username, action: "تعديل", entityType: "user", entityId: id, entityName: target.username, oldStatus: `${target.role}:${target.active}`, newStatus: `${updated.role}:${updated.active}` });
      return updated;
    });
    return ok({ user });
  } catch (error) { return adminResult(error); }
}

export async function DELETE(req: NextRequest, { params }: P) {
  const guard = await adminGuard(req);
  if ("response" in guard) return guard.response;
  const id = userId((await params).id);
  if (id === undefined) return jsonError("معرف غير صالح");
  try {
    await companyUserTransaction(guard.user, id, async (tx, target) => {
      if (target.id === guard.user.id) throw new CompanyUserError(400, "لا يمكنك حذف حسابك الحالي");
      await preserveLastAdmin(tx, guard.user.companyId, target);
      await tx.user.delete({ where: { id, companyId: guard.user.companyId } });
      await audit(tx, { username: guard.user.username, action: "حذف", entityType: "user", entityId: id, entityName: target.username });
    });
    return ok({ message: "تم حذف المستخدم" });
  } catch (error) { return adminResult(error); }
}
