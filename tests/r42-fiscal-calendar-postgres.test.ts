import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ACCOUNT_FALLBACK_CODES } from "@/lib/settings-store-core";

// Set R42_TEST_DATABASE_URL to a fresh, disposable loopback DB initialized from
// the current Prisma schema; run this file with --conditions=react-server.
const fixture = process.env.R42_TEST_DATABASE_URL;
const url = fixture ? new URL(fixture) : null;
if (url && (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || !/^\/r42_fiscal_calendar_test[A-Za-z0-9_]*$/.test(url.pathname) || url.search)) {
  throw new Error("R42_TEST_DATABASE_URL must point to a disposable loopback r42_fiscal_calendar_test PostgreSQL DB");
}

const suite = fixture ? describe : describe.skip;
suite("Fiscal calendar: real posting and closing against existing year/period tables", () => {
  let db: typeof import("@/lib/db");
  let journal: typeof import("@/lib/journal-server");
  let fiscal: typeof import("@/lib/fiscal-close-server");
  let a: ReturnType<typeof db.forCompany>;
  let b: ReturnType<typeof db.forCompany>;
  let cash: number;
  let revenue: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = fixture!;
    process.env.DIRECT_URL = fixture!;
    db = await import("@/lib/db");
    journal = await import("@/lib/journal-server");
    fiscal = await import("@/lib/fiscal-close-server");
    const one = await db.sysDb.company.create({ data: { name: "R42 fixture A" } });
    const two = await db.sysDb.company.create({ data: { name: "R42 fixture B" } });
    a = db.forCompany(one.id);
    b = db.forCompany(two.id);
    cash = (await a.account.create({ data: { code: "1111", name: "Cash", type: "asset" } })).id;
    revenue = (await a.account.create({ data: { code: "4101", name: "Revenue", type: "revenue", nature: "credit" } })).id;
    await a.account.create({ data: { code: ACCOUNT_FALLBACK_CODES.retainedEarnings, name: "Retained earnings", type: "equity", nature: "credit" } });
    // Assert that the accounting core has no new dependency on optional settings tables.
    await db.sysDb.$executeRaw`DROP TABLE IF EXISTS public.settings_audit`;
    await db.sysDb.$executeRaw`DROP TABLE IF EXISTS public.company_settings`;
  });

  afterAll(async () => { await db?.sysDb.$disconnect(); });

  function post(entryDate: string, amount: number) {
    return a.$transaction((tx) => journal.postJournalEntry(tx, {
      entryDate, description: "Fiscal fixture",
      lines: [{ accountId: cash, debit: amount, credit: 0 }, { accountId: revenue, debit: 0, credit: amount }],
    }, "fixture"));
  }

  test("boundary entries remain in their own years, and closing and reopening preserve their balances", async () => {
    await post("2025-12-31", 11.125);
    await post("2026-01-01", 7.250);
    const years = await a.fiscalYear.findMany({ orderBy: { year: "asc" }, include: { periods: { orderBy: { periodDate: "asc" } } } });
    expect(years.map((y) => [y.year, y.periods.length, y.periods[0].periodDate, y.periods.at(-1)?.periodDate])).toEqual([
      [2025, 12, "2025-01", "2025-12"], [2026, 12, "2026-01", "2026-12"],
    ]);
    expect(await b.fiscalYear.count()).toBe(0);
    expect((await fiscal.computeYearPnl(a, 2025)).net).toBe(11.125);
    expect((await fiscal.computeYearPnl(a, 2026)).net).toBe(7.250);
    const december = years[0].periods.at(-1)!;
    await a.$transaction((tx) => fiscal.toggleFiscalPeriod(tx, december.id, "close", "fixture", "fixture"));
    await expect(post("2025-12-31", 1)).rejects.toThrow();

    const closed = await a.$transaction((tx) => fiscal.closeFiscalYearTx(tx, 2025, "fixture", "closing", ACCOUNT_FALLBACK_CODES));
    expect(closed.net).toBe(11.125);
    expect(await a.journalEntry.findFirst({ where: { sourceType: "closing" } })).toMatchObject({ entryDate: "2025-12-31", status: "posted" });
    expect(await a.fiscalPeriod.count({ where: { fiscalYearId: years[0].id, status: "closed" } })).toBe(12);
    const opening = await fiscal.buildOpeningTrialBalance(2026, a);
    expect(opening).toMatchObject({ asOf: "2025-12-31", priorYearClosed: true });
    expect(opening.result.rows.find((row) => row.accountId === cash)).toMatchObject({ debit: 11.125, credit: 0 });
    expect((await fiscal.computeYearPnl(a, 2026)).net).toBe(7.250);
    await expect(post("2025-12-31", 1)).rejects.toThrow();

    expect(await a.$transaction((tx) => fiscal.reopenFiscalYearTx(tx, 2025, "fixture", "reopening"))).toEqual({ year: 2025, cancelledEntry: true });
    expect((await fiscal.buildOpeningTrialBalance(2026, a)).priorYearClosed).toBe(false);
    expect((await fiscal.computeYearPnl(a, 2025)).net).toBe(11.125);
    expect((await fiscal.computeYearPnl(a, 2026)).net).toBe(7.250);
    expect(await b.journalEntry.count()).toBe(0);
  });

  test("mistyped statement dates return 400 consistently on all five authenticated routes", async () => {
    const { NextRequest } = await import("next/server");
    const { issueToken } = await import("@/lib/auth");
    const company = await db.sysDb.company.create({ data: { name: "R42 HTTP fixture" } });
    const manager = await db.sysDb.user.create({ data: { companyId: company.id, role: "admin", username: "r42_http_fixture", passwordHash: "fixture", salt: "fixture" } });
    const headers = { Authorization: `Bearer ${issueToken(manager.id, company.id)}`, "Content-Type": "application/json" };
    const handlers = await Promise.all([
      import("@/app/api/reports/financial-statements/route"),
      import("@/app/api/reports/financial-statements/pdf/route"),
      import("@/app/api/xbrl/preview/route"),
      import("@/app/api/xbrl/completeness/route"),
    ]);
    const generic = await import("@/app/api/reports/export/route");
    for (const asOf of ["2026-13-01", "2026-00-01", "0000-12-31"]) {
      const outside = "http://127.0.0.1";
      for (const [i, path] of ["/api/reports/financial-statements", "/api/reports/financial-statements/pdf", "/api/xbrl/preview", "/api/xbrl/completeness"].entries()) {
        const res = await handlers[i].GET(new NextRequest(`${outside}${path}?kind=bs&asOf=${asOf}`, { headers }));
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: "تاريخ القوائم (حتى) مطلوب بصيغة YYYY-MM-DD." });
      }
      const res = await generic.POST(new NextRequest(`${outside}/api/reports/export?format=csv`, {
        method: "POST", headers,
        body: JSON.stringify({ report: "financial-statements", params: { kind: "bs", asOf } }),
      }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "تاريخ القوائم (حتى) مطلوب بصيغة YYYY-MM-DD." });
    }
  });
});
