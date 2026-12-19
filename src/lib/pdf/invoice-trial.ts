/** The invoice-list print action can opt one synthetic record into R3A. */
export const R3A_TRIAL_INVOICE_NUMBER = "EX-001";

export function invoicePrintHref(id: number, invoiceNumber: string): string {
  const path = `/api/invoices/${id}/pdf`;
  return invoiceNumber === R3A_TRIAL_INVOICE_NUMBER ? `${path}?r3a=preview` : path;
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

export function selectInvoiceTrial(
  query: URLSearchParams,
  invoice: { companyId: number; invoiceNumber: string; legacy: boolean },
  sessionCompanyId: number,
  env: { nodeEnv?: string; vercel?: string; vercelEnv?: string; companyId?: string; databaseUrl?: string },
) {
  const target = Number(env.companyId);
  if (env.nodeEnv !== "development" || env.vercel || env.vercelEnv
    || !isLocalTrialDatabase(env.databaseUrl)
    || !Number.isSafeInteger(target) || target <= 0
    || target !== sessionCompanyId || target !== invoice.companyId
    || invoice.legacy || invoice.invoiceNumber !== R3A_TRIAL_INVOICE_NUMBER) return null;
  const mode = query.get("r3a");
  if (mode !== "preview" && mode !== "pdf") return null;
  return { mode, lang: query.get("lang") === "en" ? "en" : "ar" } as const;
}
