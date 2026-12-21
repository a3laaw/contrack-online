import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { ANNUAL_OBLIGATIONS_KEY as KEY, blankObligationReviews } from "@/lib/annual-obligations-core";

const fixture = process.env.R43B_TEST_DATABASE_URL;
const url = fixture ? new URL(fixture) : null;
if (url && (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || !/^\/r43_obligations_test[A-Za-z0-9_]*$/.test(url.pathname) || url.search)) {
  throw new Error("R43B_TEST_DATABASE_URL must point to a disposable loopback r43_obligations_test PostgreSQL database");
}

(fixture ? describe : describe.skip)("annual obligations in PostgreSQL", () => {
  let db: typeof import("@/lib/db");
  let auth: typeof import("@/lib/auth");
  let api: typeof import("@/app/api/annual-obligations/route");
  let general: typeof import("@/app/api/company-settings/route");
  let a: ReturnType<typeof db.forCompany>, b: ReturnType<typeof db.forCompany>;
  let aId: number, bId: number, adminA: number, adminB: number, restricted: number, developer: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = fixture!;
    process.env.DIRECT_URL = fixture!;
    db = await import("@/lib/db");
    auth = await import("@/lib/auth");
    api = await import("@/app/api/annual-obligations/route");
    general = await import("@/app/api/company-settings/route");
    aId = (await db.sysDb.company.create({ data: { name: "Obligation review A" } })).id;
    bId = (await db.sysDb.company.create({ data: { name: "Obligation review B", fiscalYearStartMonth: 4 } })).id;
    a = db.forCompany(aId); b = db.forCompany(bId);
    async function user(companyId: number | null, role: string) {
      return (await db.sysDb.user.create({ data: { companyId, role, username: `r43b-${aId}-${companyId}-${role}`, passwordHash: "fixture", salt: "fixture" } })).id;
    }
    [adminA, adminB, restricted, developer] = await Promise.all([user(aId, "admin"), user(bId, "admin"), user(aId, "secretary"), user(null, "developer")]);
    for (const client of [a,b]) {
      const year = await client.fiscalYear.create({ data: { year: 2026 } });
      await client.fiscalPeriod.create({ data: { fiscalYearId: year.id, periodDate: "2026-12", status: "closed" } });
      const j = await client.journalEntry.create({ data: { entryDate: "2026-12-17", entryNo: 7, status: "posted", description: "Fixture only" } });
      await client.taxDeclaration.createMany({ data: [
        { year: 2026, kind: "zakat", status: "approved", entryId: j.id, netProfit: 1000, base: 1000, rate: 0.01, amount: 10 },
        { year: 2025, kind: "foreign_tax", status: "draft", netProfit: 2000, base: 2000, rate: 0.15, amount: 300 },
      ] });
    }
  });
  afterAll(async () => { await db?.sysDb.$disconnect(); });

  function req(user: number | undefined, company: number, expected?: number, body?: unknown, path = "/api/annual-obligations") {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (user !== undefined) headers.set("Authorization", `Bearer ${auth.issueToken(user, company)}`);
    if (expected !== undefined) headers.set("X-Expected-Company-Id", String(expected));
    return new NextRequest(`http://127.0.0.1${path}`, { method: body === undefined ? "GET" : "PUT", headers, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  function body(version: number, note: string) {
    return { expectedVersion: version, reviews: { ...blankObligationReviews(), zakat: { state: "applicable", note }, nlst: { state: "not_applicable", note: "" } } };
  }

  test("authentication, role, no tenant and stale context block reads or writes; general route cannot write private key", async () => {
    expect((await api.GET(req(undefined, aId))).status).toBe(401);
    expect((await api.GET(req(restricted, aId, aId))).status).toBe(403);
    expect((await api.PUT(req(restricted, aId, aId, body(0,"denied")))).status).toBe(403);
    expect((await api.GET(req(developer, 0))).status).toBe(400);
    expect((await api.GET(req(adminA, aId, bId))).status).toBe(409);
    expect((await api.PUT(req(adminA, aId, bId, body(0,"denied")))).status).toBe(409);
    expect((await api.PUT(req(adminA, aId, undefined, body(0,"denied")))).status).toBe(400);
    expect((await api.PUT(req(adminA, aId, aId, { ...body(0,"denied"), companyId: bId }))).status).toBe(400);
    expect((await general.PUT(req(adminA,aId,aId,{ changes: { [KEY]: "forbidden" } },"/api/company-settings"))).status).toBe(400);
    expect(await a.companySetting.count({ where: { key: KEY } })).toBe(0);
    expect(await a.settingsAudit.count({ where: { key: KEY } })).toBe(0);
  });

  test("two isolated tenants, no implicit setting, atomic audit and no change to declarations or posted journals", async () => {
    async function unchanged() {
      return Promise.all([a,b].map(async (c) => ({ journals: await c.journalEntry.findMany({ orderBy: { id: "asc" } }), declarations: await c.taxDeclaration.findMany({ orderBy: { id: "asc" } }), fiscal: await c.fiscalPeriod.findMany({ orderBy: { id: "asc" } }) })));
    }
    const before = await unchanged();
    const empty = await api.GET(req(adminA, aId, aId, undefined, `/api/annual-obligations?companyId=${bId}`));
    expect(empty.status).toBe(200);
    expect(empty.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await empty.json()).toEqual({ companyId: aId, available: true, snapshot: { version: 0, reviews: blankObligationReviews() } });
    const first = await api.PUT(req(adminA,aId,aId,body(0,"Private reference A")));
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ companyId: aId, snapshot: { version: 1, reviews: body(0,"Private reference A").reviews } });
    expect(await (await api.GET(req(adminB,bId,bId))).json()).toMatchObject({ companyId: bId, snapshot: { version: 0, reviews: blankObligationReviews() } });
    expect((await api.PUT(req(adminB,bId,bId,body(0,"Private reference B")))).status).toBe(200);
    expect(await (await api.GET(req(developer,aId,aId))).json()).toMatchObject({ companyId: aId, snapshot: { reviews: body(0,"Private reference A").reviews } });
    expect((await api.PUT(req(adminA,aId,aId,body(0,"stale")))).status).toBe(409);
    expect((await api.PUT(req(adminA,aId,aId,body(1,"Private reference A")))).status).toBe(200);
    const audit = await a.settingsAudit.findMany({ where: { key: KEY } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ companyId: aId, before: null, after: { version: 1, reviews: body(0,"Private reference A").reviews }, by: `r43b-${aId}-${aId}-admin` });
    const publicResponse = await general.GET(req(restricted,aId,aId,undefined,"/api/company-settings"));
    expect(publicResponse.status).toBe(200);
    expect(await publicResponse.text()).not.toMatch(/annual-obligations|Private reference/);
    expect(await unchanged()).toEqual(before);
  });

  test("concurrent writers cannot overwrite each other; audit failure rolls back and missing store fails closed", async () => {
    const replies = await Promise.all([api.PUT(req(adminA,aId,aId,body(1,"winner one"))),api.PUT(req(adminA,aId,aId,body(1,"winner two")))]);
    expect(replies.map((r) => r.status).sort()).toEqual([200,409]);
    expect(await a.settingsAudit.count({ where: { key: KEY } })).toBe(2);
    const before = await a.companySetting.findFirst({ where: { key: KEY } });
    await db.sysDb.$executeRaw`ALTER TABLE settings_audit ADD CONSTRAINT r43b_audit_fixture_block CHECK (false) NOT VALID`;
    try {
      expect((await api.PUT(req(adminA,aId,aId,body(2,"cannot audit")))).status).toBe(500);
      expect(await a.companySetting.findFirst({ where: { key: KEY } })).toEqual(before);
    } finally {
      await db.sysDb.$executeRaw`ALTER TABLE settings_audit DROP CONSTRAINT r43b_audit_fixture_block`;
    }
    await db.sysDb.$executeRaw`ALTER TABLE settings_audit RENAME TO r43b_fixture_audit_unavailable`;
    try {
      expect(await (await api.GET(req(adminA,aId,aId))).json()).toEqual({ companyId: aId, available: false, snapshot: null });
      expect((await api.PUT(req(adminA,aId,aId,body(2,"cannot audit")))).status).toBe(503);
      expect(await a.companySetting.findFirst({ where: { key: KEY } })).toEqual(before);
    } finally {
      await db.sysDb.$executeRaw`ALTER TABLE r43b_fixture_audit_unavailable RENAME TO settings_audit`;
    }
  });
});
