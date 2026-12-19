import "server-only";
import { resolveInvoiceTrialScope } from "./invoice-trial";

/** Keep opt-in configuration private and use the same scope in both authenticated routes. */
export function getInvoiceTrialScope(sessionCompanyId: number) {
  return resolveInvoiceTrialScope(sessionCompanyId, {
    nodeEnv: process.env.NODE_ENV,
    vercel: process.env.VERCEL,
    vercelEnv: process.env.VERCEL_ENV,
    companyId: process.env.R3A_TRIAL_COMPANY_ID,
    invoiceId: process.env.R3A_TRIAL_INVOICE_ID,
    databaseUrl: process.env.DATABASE_URL,
  });
}
