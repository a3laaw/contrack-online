/** The invoice-list print action trusts only the server-derived eligibility flag. */
export const R3A_TRIAL_INVOICE_NUMBER = "EX-001";

export function invoicePrintHref(id: number, r3aTrialPreview?: boolean): string {
  const path = `/api/invoices/${id}/pdf`;
  return r3aTrialPreview === true ? `${path}?r3a=preview` : path;
}

export function isLocalTrialDatabase(databaseUrl?: string): boolean {
  if (!databaseUrl) return false;
  try {
    const url = new URL(databaseUrl);
    return (url.protocol === "postgresql:" || url.protocol === "postgres:")
      && url.hostname === "127.0.0.1" && url.pathname === "/contrack_r3a_trial"
      && url.search === "" && url.hash === "";
  } catch {
    return false;
  }
}

type InvoiceTrialScope = { companyId: number; invoiceId: number } | null;
type TrialInvoice = { id: number; companyId: number; invoiceNumber: string; legacy: boolean };
type TrialEnvironment = {
  nodeEnv?: string; vercel?: string; vercelEnv?: string; companyId?: string; invoiceId?: string; databaseUrl?: string;
};

export function resolveInvoiceTrialScope(sessionCompanyId: number, env: TrialEnvironment): InvoiceTrialScope {
  const companyId = Number(env.companyId);
  const invoiceId = Number(env.invoiceId);
  if (env.nodeEnv !== "development" || env.vercel || env.vercelEnv
    || !isLocalTrialDatabase(env.databaseUrl)
    || !Number.isSafeInteger(companyId) || companyId <= 0 || companyId !== sessionCompanyId
    || !Number.isSafeInteger(invoiceId) || invoiceId <= 0) return null;
  return { companyId, invoiceId };
}

export function isInvoiceTrialEligible(invoice: TrialInvoice, scope: InvoiceTrialScope): boolean {
  return scope !== null && invoice.id === scope.invoiceId && invoice.companyId === scope.companyId
    && !invoice.legacy && invoice.invoiceNumber === R3A_TRIAL_INVOICE_NUMBER;
}

export function selectInvoiceTrial(query: URLSearchParams, invoice: TrialInvoice, scope: InvoiceTrialScope) {
  if (!isInvoiceTrialEligible(invoice, scope)) return null;
  const mode = query.get("r3a");
  if (mode !== "preview" && mode !== "pdf") return null;
  return { mode, lang: query.get("lang") === "en" ? "en" : "ar" } as const;
}
