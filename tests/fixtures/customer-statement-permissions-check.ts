import assert from "node:assert/strict";
import { mock } from "bun:test";
import { fiscalDbMockExports } from "./fiscal-db-mock-exports";
import { NextRequest } from "next/server";

// Isolate Bun module mocks, as in the existing statement route fixture.
// Requests run the real session, role defaults, explicit overrides and route guards.
mock.module("server-only", () => ({}));
const overrides = new Map<string, boolean>();
const financialReads: string[] = [];
let role = "secretary";
const company = { id: 1, name: "Fixture company", isActive: true };
const customer = { id: 1, name: "Fixture customer", customerCode: "FIXTURE", phone: "" };
const contract = { id: 2, contractNumber: "FIXTURE-2", contractDate: "2026-12-12" };
const fileStatement = {
  customer, contract, contracts: [contract], contractsCount: 1,
  rows: [], totals: { debit: 0, credit: 0, remaining: 0, current: 0 },
};
mock.module("@/lib/db", () => ({
  ...fiscalDbMockExports,
  currentCompanyId: async () => company.id,
  sysDb: {
    companyModule: { findMany: async () => [] },
    subscription: { findUnique: async () => null },
  },
  db: {
    user: { findUnique: async () => ({ id: 1, active: true, role, companyId: company.id, tokenVersion: 0 }) },
    company: { findUnique: async () => company },
    userPermission: { findUnique: async ({ where }: { where: { userId_permKey: { permKey: string } } }) => {
      const key = where.userId_permKey.permKey;
      return overrides.has(key) ? { allowed: overrides.get(key) } : null;
    } },
    customer: { findUnique: async () => { financialReads.push("customer"); return customer; } },
    contract: {
      findMany: async () => { financialReads.push("contracts"); return []; },
      findFirst: async () => { financialReads.push("scoped contract"); return contract; },
      findUnique: async () => { financialReads.push("contract"); return { customer: {}, ...contract }; },
    },
  },
}));
mock.module("@/lib/report-server", () => ({
  SERVICE_SECTION_LABEL: "Fixture service",
  buildCustomerServiceJournalMoves: async () => {
    financialReads.push("service ledger");
    return [{ date: "2026-12-12", ref: "SERVICE", desc: "Fixture movement", debit: 121.125, credit: 21.125 }];
  },
  buildCustomerStatement: async () => { financialReads.push("customer statement"); return fileStatement; },
  buildContractStatement: async () => { financialReads.push("contract statement"); return fileStatement; },
}));
mock.module("@/lib/contrack-server", () => ({
  getSettingsRow: async () => ({}),
  loadContractCore: async () => { financialReads.push("contract summary"); return null; },
}));
mock.module("@/lib/pdf/statement-html", () => ({
  buildCustomerStatementHtml: () => "customer statement",
  buildStatementHtml: () => "contract statement",
}));
mock.module("@/lib/pdf/render-pdf", () => ({ renderHtmlToPdf: async () => Buffer.from("fixture-pdf") }));
const { issueToken } = await import("@/lib/session-token");
const { GET: report } = await import("@/app/api/reports/customer-statement/route");
const { GET: readCustomer } = await import("@/app/api/statement/customer/[id]/route");
const { GET: readContract } = await import("@/app/api/statement/contract/[id]/route");
const { GET: bulkPrint } = await import("@/app/api/customer-file/[id]/print/route");
const { GET: customerPdf } = await import("@/app/api/statement/customer/[id]/pdf/route");
const { GET: contractPdf } = await import("@/app/api/statement/contract/[id]/pdf/route");
const byId = (id: string) => ({ params: Promise.resolve({ id }) });
const request = (path: string, signedIn = true) => new NextRequest(`http://localhost${path}`, {
  headers: signedIn ? { authorization: `Bearer ${issueToken(1, company.id)}` } : {},
});
const legacy = (filter = "", signedIn = true) => report(request(`/api/reports/customer-statement?customerId=1${filter}`, signedIn));
const callCustomerPdf = () => customerPdf(request("/api/statement/customer/1/pdf"), byId("1"));
const callFilteredCustomerPdf = () => customerPdf(request("/api/statement/customer/1/pdf?contractId=2"), byId("1"));
const callBulkPrint = () => bulkPrint(request("/api/customer-file/1/print"), byId("1"));
const callContractPdf = () => contractPdf(request("/api/statement/contract/2/pdf"), byId("2"));
const beforeReadDenial = async (call: () => Promise<Response>, status: number) => {
  financialReads.length = 0;
  const response = await call();
  assert.equal(response.status, status);
  assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
  assert.deepEqual(Object.keys(await response.json()), ["error"]);
  assert.deepEqual(financialReads, []);
};

await beforeReadDenial(() => legacy("", false), 401);
for (const key of ["screen_customers", "screen_statement"]) {
  overrides.set(key, false);
  await beforeReadDenial(legacy, 403);
  overrides.delete(key);
}
overrides.set("screen_contracts", false);
await beforeReadDenial(() => legacy("&contractId=2"), 403);
const allowedLegacy = await legacy();
assert.equal(allowedLegacy.status, 200);
assert.equal((await allowedLegacy.json()).totals.balance, 100);
overrides.delete("screen_contracts");
assert.equal((await legacy("&contractId=2")).status, 200);

overrides.set("action_print_statement", false);
await beforeReadDenial(callCustomerPdf, 403);
await beforeReadDenial(callFilteredCustomerPdf, 403);
await beforeReadDenial(callContractPdf, 403);
await beforeReadDenial(callBulkPrint, 403);
assert.equal((await readCustomer(request("/api/statement/customer/1"), byId("1"))).status, 200);
assert.equal((await readContract(request("/api/statement/contract/2"), byId("2"))).status, 200);

for (const [key, pdf] of [["screen_customers", callCustomerPdf], ["screen_contracts", callContractPdf]] as const) {
  overrides.set("action_print_statement", true);
  overrides.set(key, false);
  await beforeReadDenial(pdf, 403);
  overrides.delete(key);
  const allowed = await pdf();
  assert.equal(allowed.status, 200);
  assert.match(allowed.headers.get("content-type") ?? "", /^application\/pdf/);
}
overrides.set("screen_contracts", false);
await beforeReadDenial(callFilteredCustomerPdf, 403);
assert.equal((await callCustomerPdf()).status, 200);
overrides.delete("screen_contracts");
assert.equal((await callFilteredCustomerPdf()).status, 200);
overrides.set("screen_customers", false);
await beforeReadDenial(callBulkPrint, 403);
overrides.delete("screen_customers");
const bulk = await callBulkPrint();
assert.equal(bulk.status, 200);
assert.match(bulk.headers.get("content-type") ?? "", /^text\/html/);
assert.match(await bulk.text(), /Fixture customer/);
role = "admin";
overrides.set("action_print_statement", false);
assert.equal((await callCustomerPdf()).status, 200);
assert.equal((await callContractPdf()).status, 200);
assert.equal((await callBulkPrint()).status, 200);
