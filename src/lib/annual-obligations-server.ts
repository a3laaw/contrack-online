import "server-only";
import { Prisma } from "@prisma/client";
import { forCompany } from "@/lib/db";
import {
  ANNUAL_OBLIGATIONS_KEY, blankObligationReviews, parseSavedObligations, sameObligationReviews,
  type ObligationResponse, type ObligationReviews, type ObligationSnapshot,
} from "./annual-obligations-core";

const unavailable = "إعداد الالتزامات السنوية غير متاح حاليًا. لم تُحفظ أي تغييرات.";
const conflict = "تغيّرت هذه الإعدادات في جلسة أخرى. راجع القيم الحالية قبل إعادة الحفظ.";

function storeError(message: string, status: number) {
  return Object.assign(new Error(message), { status });
}

function storageMissing(error: unknown) {
  const code = (error as { code?: string })?.code;
  return code === "P2021" || code === "P2022";
}

type Store = Pick<Prisma.TransactionClient, "companySetting" | "settingsAudit">;
async function readSnapshot(tx: Store): Promise<{ raw: Prisma.JsonValue; snapshot: ObligationSnapshot }> {
  // Check the complete audit schema before exposing an editable screen.
  await tx.settingsAudit.findFirst({ where: { key: ANNUAL_OBLIGATIONS_KEY }, select: { id: true, companyId: true, key: true, before: true, after: true, by: true, at: true } });
  const row = await tx.companySetting.findFirst({ where: { key: ANNUAL_OBLIGATIONS_KEY }, select: { value: true } });
  if (!row) return { raw: null, snapshot: { version: 0, reviews: blankObligationReviews() } };
  const snapshot = parseSavedObligations(row.value);
  if (!snapshot) throw storeError(unavailable, 503);
  return { raw: row.value, snapshot };
}

export async function readAnnualObligations(companyId: number): Promise<ObligationResponse> {
  try {
    const { snapshot } = await readSnapshot(forCompany(companyId));
    return { companyId, available: true, snapshot };
  } catch (error) {
    if (storageMissing(error) || (error as { status?: number })?.status === 503) return { companyId, available: false, snapshot: null };
    throw error;
  }
}

export async function saveAnnualObligations(companyId: number, by: string, expectedVersion: number, reviews: ObligationReviews): Promise<ObligationResponse> {
  try {
    return await forCompany(companyId).$transaction(async (tx) => {
      const { raw, snapshot } = await readSnapshot(tx);
      if (snapshot.version !== expectedVersion) throw storeError(conflict, 409);
      if (sameObligationReviews(snapshot.reviews, reviews)) return { companyId, available: true, snapshot };
      const next = { version: snapshot.version + 1, reviews };
      const value: Prisma.InputJsonValue = next;
      if (raw !== null) {
        await tx.companySetting.updateMany({ where: { key: ANNUAL_OBLIGATIONS_KEY }, data: { value, updatedBy: by } });
      } else {
        await tx.companySetting.create({ data: { key: ANNUAL_OBLIGATIONS_KEY, value, updatedBy: by } });
      }
      await tx.settingsAudit.create({ data: { key: ANNUAL_OBLIGATIONS_KEY, before: raw === null ? Prisma.DbNull : raw as Prisma.InputJsonValue, after: value, by } });
      return { companyId, available: true, snapshot: next };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (storageMissing(error)) throw storeError(unavailable, 503);
    const code = (error as { code?: string })?.code;
    if (code === "P2034" || code === "P2002") throw storeError(conflict, 409);
    throw error;
  }
}
