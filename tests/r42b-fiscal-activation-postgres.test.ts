import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FISCAL_START_MONTH_KEY as key, LEGACY_ANNUAL_FILING_UNAVAILABLE } from "@/lib/fiscal-calendar";
import { ACCOUNT_FALLBACK_CODES } from "@/lib/settings-store-core";

const fixture = process.env.R42B_TEST_DATABASE_URL;
const url = fixture ? new URL(fixture) : null;
if (url && (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || !/^\/r42_fiscal_calendar_test_custom[A-Za-z0-9_]*$/.test(url.pathname) || url.search)) {
  throw new Error("Use an empty disposable loopback r42_fiscal_calendar_test_custom database");
}

const suite = fixture ? describe : describe.skip;
suite("R4.2B durable activation and first use against PostgreSQL", () => {
  let db: typeof import("@/lib/db");
  let store: typeof import("@/lib/settings-store-server");
  let journal: typeof import("@/lib/journal-server");
  let fiscal: typeof import("@/lib/fiscal-close-server");
  let config: typeof import("@/lib/fiscal-calendar-server");
  let oldId: number;
  let client: ReturnType<typeof db.forCompany>;
  async function create(setupOpen: boolean, name: string) {
    return (await db.sysDb.company.create({ data: { name, fiscalCalendarSetupOpen: setupOpen } })).id;
  }
  async function accounts(id: number) {
    const scoped = db.forCompany(id);
    const cash = await scoped.account.create({ data: { code: "1111", name: "Cash", type: "asset" } });
    const revenue = await scoped.account.create({ data: { code: "4101", name: "Revenue", type: "revenue", nature: "credit" } });
    await scoped.account.create({ data: { code: ACCOUNT_FALLBACK_CODES.retainedEarnings, name: "Retained earnings", type: "equity", nature: "credit" } });
    return [{ accountId: cash.id, debit: 11.125, credit: 0 }, { accountId: revenue.id, debit: 0, credit: 11.125 }];
  }
  function configure(id: number, month: unknown, expected = 1) {
    return store.writeCompanySettings(id, { [key]: month }, "fixture", { [key]: expected });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = fixture!;
    process.env.DIRECT_URL = fixture!;
    db = await import("@/lib/db");
    store = await import("@/lib/settings-store-server");
    journal = await import("@/lib/journal-server");
    fiscal = await import("@/lib/fiscal-close-server");
    config = await import("@/lib/fiscal-calendar-server");
    oldId = (await db.sysDb.company.create({ data: { name: "Existing January" } })).id;
    client = db.forCompany(oldId);
  });
  afterAll(async () => { await db?.sysDb.$disconnect(); });

  test("existing stays January; new companies are separate; seed accounts are setup; one audited change", async () => {
    const id = await create(true, "Unused July");
    await accounts(id);
    expect(await store.readCompanySettingsResolved(oldId)).toMatchObject({ fiscal: { value: 1, editable: false } });
    expect(await store.readCompanySettingsResolved(id)).toMatchObject({ fiscal: { value: 1, editable: true } });
    await expect(configure(oldId, 7)).rejects.toMatchObject({ status: 409 });
    for (const value of [0, 13, 7.5, "7"]) await expect(configure(id, value)).rejects.toMatchObject({ status: 400 });
    expect(await configure(id, 7)).toMatchObject({ written: 1, fiscal: { value: 7, editable: false } });
    expect(await configure(id, 7)).toMatchObject({ written: 0 });
    await expect(configure(id, 1, 7)).rejects.toMatchObject({ status: 409 });
    await expect(configure(id, 8)).rejects.toMatchObject({ status: 409 });
    expect(await db.forCompany(id).settingsAudit.findMany({ where: { key } })).toMatchObject([{ companyId: id, before: 1, after: 7, by: "fixture" }]);
    expect(await db.forCompany(id).companySetting.count({ where: { key } })).toBe(0);
    expect(await client.settingsAudit.count({ where: { key } })).toBe(0);
  });

  test("July owns June/July boundary, 12 periods, June close and July opening", async () => {
    const id = await create(true, "Close July");
    const scoped = db.forCompany(id);
    await configure(id, 7);
    const lines = await accounts(id);
    for (const entryDate of ["2026-06-30", "2026-07-01"]) {
      await scoped.$transaction((tx) => journal.postJournalEntry(tx, { entryDate, description: "Boundary", lines }, "fixture"));
    }
    const years = await scoped.fiscalYear.findMany({ orderBy: { year: "asc" }, include: { periods: { orderBy: { periodDate: "asc" } } } });
    expect(years.map(y => [y.year, y.periods.length, y.periods[0].periodDate, y.periods.at(-1)?.periodDate])).toEqual([
      [2025, 12, "2025-07", "2026-06"], [2026, 12, "2026-07", "2027-06"],
    ]);
    await scoped.$transaction((tx) => fiscal.closeFiscalYearTx(tx, 2025, "fixture", "close June", ACCOUNT_FALLBACK_CODES));
    expect(await scoped.journalEntry.findFirst({ where: { sourceType: "closing" } })).toMatchObject({ entryDate: "2026-06-30", status: "posted" });
    expect(await scoped.fiscalPeriod.count({ where: { fiscalYearId: years[0].id, status: "closed" } })).toBe(12);
    expect(await fiscal.buildOpeningTrialBalance(2026, scoped)).toMatchObject({ asOf: "2026-06-30", priorYearClosed: true });
    expect((await fiscal.computeYearPnl(scoped, 2026)).net).toBe(11.125);
    expect(() => config.requireLegacyAnnualFiling(7)).toThrow(LEGACY_ANNUAL_FILING_UNAVAILABLE);
    expect(() => config.requireLegacyAnnualFiling(1)).not.toThrow();
  });

  test("first operating data closes setup even after deletion, but rollback leaves it open", async () => {
    const id = await create(true, "Operating data");
    const scoped = db.forCompany(id);
    const project = await scoped.project.create({ data: { name: "First project" } });
    await scoped.project.delete({ where: { id: project.id } });
    expect(await scoped.project.count()).toBe(0);
    await expect(configure(id, 7)).rejects.toMatchObject({ status: 409 });
    const rolledId = await create(true, "Rolled back write");
    const rolledClient = db.forCompany(rolledId);
    await expect(rolledClient.$transaction(async (tx) => {
      await tx.project.create({ data: { name: "Roll back" } });
      throw new Error("fixture rollback");
    })).rejects.toThrow("fixture rollback");
    expect(await configure(rolledId, 7)).toMatchObject({ written: 1 });
  });

  test("bare contact cards and manual empty team headers remain setup", async () => {
    const id = await create(true, "Reference cards and empty team");
    const scoped = db.forCompany(id);
    const customer = await scoped.customer.create({ data: { name: "Contact only", customerCode: "FIX-C" } });
    const supplier = await scoped.supplier.create({ data: { name: "Supplier contact", supplierCode: "FIX-S" } });
    const subcontractor = await scoped.subcontractor.create({ data: { name: "Subcontractor contact", subCode: "FIX-B" } });
    const team = await scoped.$transaction(async (tx) => {
      const header = await tx.workTeam.create({ data: { name: "Team template" } });
      await tx.workTeam.update({ where: { id: header.id }, data: { notes: "No members yet" } });
      return header;
    });
    expect([customer, supplier, subcontractor, team].map((row) => row.companyId)).toEqual([id, id, id, id]);
    expect(await scoped.workTeamMember.count({ where: { teamId: team.id } })).toBe(0);
    expect(await configure(id, 7)).toMatchObject({ written: 1 });
  });

  test("first team association freezes setup atomically; removing it does not reopen setup", async () => {
    const id = await create(true, "Membership boundary");
    const scoped = db.forCompany(id);
    const team = await scoped.workTeam.create({ data: { name: "Empty team" } });
    // Isolate the membership event itself: an employee fixture inserted via sysDb
    // bypasses the normal employee-creation guard, which is tested separately.
    const employee = await db.sysDb.employee.create({ data: { companyId: id, name: "Member fixture" } });
    expect(await config.readFiscalCalendarConfig(scoped)).toEqual({ month: 1, setupOpen: true });
    await expect(scoped.$transaction(async (tx) => {
      await tx.workTeamMember.createMany({ data: [{ teamId: team.id, employeeId: employee.id }] });
      throw new Error("membership rollback");
    })).rejects.toThrow("membership rollback");
    expect(await config.readFiscalCalendarConfig(scoped)).toEqual({ month: 1, setupOpen: true });
    await scoped.$transaction((tx) => tx.workTeamMember.createMany({ data: [{ teamId: team.id, employeeId: employee.id }] }));
    await scoped.workTeamMember.deleteMany({ where: { teamId: team.id } });
    await expect(configure(id, 7)).rejects.toMatchObject({ status: 409 });

    const normalId = await create(true, "Employee boundary");
    await db.forCompany(normalId).employee.create({ data: { name: "Employee with salary", salary: 300 } });
    await expect(configure(normalId, 7)).rejects.toMatchObject({ status: 409 });
  });

  test("an opening balance closes eligibility, even if it is later zeroed", async () => {
    const id = await create(true, "Opening balances");
    const scoped = db.forCompany(id);
    const [cash] = await accounts(id);
    const other = await create(true, "Unaffected by opening balance");
    await scoped.account.update({ where: { id: cash.accountId }, data: { openingBalance: 5.125 } });
    await scoped.account.update({ where: { id: cash.accountId }, data: { openingBalance: 0 } });
    await expect(configure(id, 7)).rejects.toMatchObject({ status: 409 });
    expect(await config.readFiscalCalendarConfig(db.forCompany(other))).toEqual({ month: 1, setupOpen: true });
  });

  test("first posting and activation cannot assign one journal to two possible calendars", async () => {
    for (const activationFirst of [false, true]) {
      const id = await create(true, "Concurrent first use");
      const scoped = db.forCompany(id);
      const lines = await accounts(id);
      const post = () => scoped.$transaction((tx) => journal.postJournalEntry(tx, { entryDate: "2026-06-30", description: "Race", lines }, "fixture"));
      const change = () => configure(id, 7);
      const [posted, updated] = activationFirst
        ? await Promise.allSettled([change(), post()]).then(([update, posting]) => [posting, update])
        : await Promise.allSettled([post(), change()]);
      expect(posted.status).toBe("fulfilled");
      const month = updated.status === "fulfilled" ? 7 : 1;
      if (updated.status === "rejected") expect(updated.reason).toMatchObject({ status: 409 });
      expect(await config.readFiscalCalendarConfig(scoped)).toEqual({ month, setupOpen: false });
      expect(await scoped.fiscalYear.findMany({ select: { year: true } })).toEqual([{ year: month === 7 ? 2025 : 2026 }]);
      expect(await scoped.journalEntry.count()).toBe(1);
    }
  });

  test("failed audit rolls back both activation values", async () => {
    const id = await create(true, "Audit rollback");
    await db.sysDb.$executeRaw`ALTER TABLE public.settings_audit ADD CONSTRAINT r42b_fixture_reject_audit CHECK (false) NOT VALID`;
    try {
      await expect(configure(id, 7)).rejects.toThrow();
      expect(await config.readFiscalCalendarConfig(db.forCompany(id))).toEqual({ month: 1, setupOpen: true });
    } finally {
      await db.sysDb.$executeRaw`ALTER TABLE public.settings_audit DROP CONSTRAINT r42b_fixture_reject_audit`;
    }
  });
});
