import "server-only";
import { Prisma } from "@prisma/client";
import { forCompany } from "@/lib/db";
import { blankCompanyIdentifiers, COMPANY_IDENTIFIER_FIELDS, COMPANY_PROFILE_IDENTIFIERS_KEY,
  parseStoredCompanyIdentifiers, type CompanyIdentifiers, type CompanyIdentifiersResponse } from "./company-profile-identifiers-core";

const KEY = COMPANY_PROFILE_IDENTIFIERS_KEY;
const conflict = "اتغيرت أرقام تسجيل الشركة أثناء التعديل. أعد تحميل القيم وراجعها قبل الحفظ.";
const unavailable = "أرقام تسجيل الشركة غير متاحة حاليًا. لم تُحفظ أي تغييرات.";
const failure = (message: string, status: number) => Object.assign(new Error(message), { status });
type Store = Pick<Prisma.TransactionClient, "companySetting" | "settingsAudit">;

async function snapshot(tx: Store) {
  await tx.settingsAudit.findFirst({ where: { key: KEY }, select: { id: true, companyId: true, key: true, before: true, after: true, by: true, at: true } });
  const row = await tx.companySetting.findFirst({ where: { key: KEY }, select: { value: true } });
  if (!row) return { version: 0, identifiers: blankCompanyIdentifiers() };
  const result = parseStoredCompanyIdentifiers(row.value);
  if (!result) throw failure(unavailable, 503);
  return result;
}

function translate(e: unknown): never {
  const code = (e as { code?: string })?.code;
  if (code === "P2021" || code === "P2022") throw failure(unavailable, 503);
  if (code === "P2002" || code === "P2034") throw failure(conflict, 409);
  throw e;
}

export async function readCompanyIdentifiers(companyId: number): Promise<CompanyIdentifiersResponse> {
  try { return { companyId, snapshot: await snapshot(forCompany(companyId)) }; }
  catch (e) { translate(e); }
}

export async function saveCompanyIdentifiers(companyId: number, by: string, expectedVersion: number, identifiers: CompanyIdentifiers): Promise<CompanyIdentifiersResponse> {
  try {
    return await forCompany(companyId).$transaction(async (tx) => {
      const previous = await snapshot(tx);
      if (previous.version !== expectedVersion) throw failure(conflict, 409);
      const changed = COMPANY_IDENTIFIER_FIELDS.filter((key) => previous.identifiers[key] !== identifiers[key]);
      if (!changed.length) return { companyId, snapshot: previous, written: 0 };
      const next = { version: previous.version + 1, identifiers };
      if (previous.version === 0) {
        await tx.companySetting.create({ data: { key: KEY, value: next, updatedBy: by } });
      } else {
        const result = await tx.companySetting.updateMany({ where: { key: KEY }, data: { value: next, updatedBy: by } });
        if (result.count !== 1) throw failure(conflict, 409);
      }
      // Record the actor and changed fields, not extra copies of the private identifiers.
      await tx.settingsAudit.create({ data: { key: KEY, before: { version: previous.version }, after: { version: next.version, changed }, by } });
      return { companyId, snapshot: next, written: changed.length };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (e) { translate(e); }
}
