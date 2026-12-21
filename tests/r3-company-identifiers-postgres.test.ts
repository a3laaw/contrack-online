import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { blankCompanyIdentifiers, COMPANY_PROFILE_IDENTIFIERS_KEY as KEY } from "@/lib/company-profile-identifiers-core";

const urlText = process.env.R3_PROFILE_TEST_DATABASE_URL;
const dbURL = urlText ? new URL(urlText) : null;
if (dbURL && (dbURL.protocol !== "postgresql:" || dbURL.hostname !== "127.0.0.1" || !/^\/r3_profile_test_[a-z0-9]+$/.test(dbURL.pathname) || dbURL.search)) {
  throw new Error("R3_PROFILE_TEST_DATABASE_URL must be a disposable loopback profile fixture database");
}

(urlText ? describe : describe.skip)("private company identifiers with disposable PostgreSQL", () => {
  let db: typeof import("@/lib/db");
  let auth: typeof import("@/lib/auth");
  let api: typeof import("@/app/api/company-profile-identifiers/route");
  let general: typeof import("@/app/api/company-settings/route");
  let a: ReturnType<typeof db.forCompany>, b: ReturnType<typeof db.forCompany>;
  let aId: number, bId: number, adminA: number, adminB: number, reader: number, developer: number;
  const blank = blankCompanyIdentifiers();
  const identifiers = { commercialRegistration: "0005-A", businessCivilNumber: "١٢٣٤٥٦", taxRegistrationNumber: "TAX/10" };

  beforeAll(async () => {
    process.env.DATABASE_URL = urlText!;
    process.env.DIRECT_URL = urlText!;
    db = await import("@/lib/db"); auth = await import("@/lib/auth");
    api = await import("@/app/api/company-profile-identifiers/route"); general = await import("@/app/api/company-settings/route");
    aId = (await db.sysDb.company.create({ data: { name: "Synthetic R3 A", email: "a@example.test", phone: "111111" } })).id;
    bId = (await db.sysDb.company.create({ data: { name: "Synthetic R3 B", email: "b@example.test", phone: "222222" } })).id;
    a = db.forCompany(aId); b = db.forCompany(bId);
    async function user(companyId: number | null, role: string) {
      return (await db.sysDb.user.create({ data: { companyId, role, username: `r3-${companyId}-${role}`, passwordHash: "fixture", salt: "fixture" } })).id;
    }
    [adminA, adminB, reader, developer] = await Promise.all([user(aId,"admin"), user(bId,"admin"), user(aId,"secretary"),user(null,"developer")]);
    for (const client of [a,b]) {
      await client.setting.create({ data: { companyName: "Invoice display fixture", companyLicense: "XBRL-ONLY" } });
      await client.journalEntry.create({ data: { status: "posted", entryDate: "2026-12-21", entryNo: 3 } });
    }
  });
  afterAll(async () => { await db?.sysDb.$disconnect(); });

  function req(actor: number | null, ctx: number, expected?: number, body?: unknown, path="/api/company-profile-identifiers") {
    const h = new Headers({ "content-type": "application/json" });
    if (actor !== null) h.set("authorization", `Bearer ${auth.issueToken(actor, ctx)}`);
    if (expected !== undefined) h.set("x-expected-company-id", String(expected));
    return new NextRequest(`http://127.0.0.1${path}`, {headers:h,method:body === undefined ? "GET" : "PUT",body:body === undefined ? undefined : JSON.stringify(body)});
  }
  const save = (rev: number, values = identifiers) => ({ expectedVersion:rev, identifiers:values });

  test("no authentication, non-admin, platform user and stale context cannot access profile", async () => {
    expect((await api.GET(req(null,aId))).status).toBe(401);
    expect((await api.GET(req(reader,aId))).status).toBe(403);
    expect((await api.GET(req(developer,aId))).status).toBe(403);
    expect((await api.GET(req(adminA,aId,bId))).status).toBe(409);
    expect((await api.PUT(req(adminA,aId,undefined,save(0)))).status).toBe(400);
    expect((await api.PUT(req(adminA,aId,aId,{ ...save(0), companyId:bId }))).status).toBe(400);
    expect(await a.companySetting.count({ where: { key: KEY } })).toBe(0);
    const empty=await api.GET(req(adminA,aId,aId));
    expect(empty.headers.get("cache-control")).toBe("private, no-store");
    expect(await empty.json()).toEqual({ companyId:aId, snapshot:{ version:0, identifiers:blank } });
  });

  test("save is tenant-private, generic settings do not expose it, and other data is unchanged", async () => {
    async function unchanged() {
      return Promise.all([a,b].map(async (c) => ({ settings:await c.setting.findMany(), journals:await c.journalEntry.findMany() })));
    }
    const old = await unchanged();
    const oldCompany = await db.sysDb.company.findMany({ where:{ id:{ in:[aId,bId] } }, orderBy:{id:"asc"} });
    expect((await api.PUT(req(adminA,aId,aId,save(0)))).status).toBe(200);
    expect(await (await api.GET(req(adminA,aId,aId))).json()).toEqual({ companyId:aId, snapshot:{ version:1, identifiers } });
    expect(await (await api.GET(req(adminB,bId,bId))).json()).toEqual({ companyId:bId, snapshot:{ version:0, identifiers:blank } });
    expect((await api.PUT(req(adminA,aId,aId,save(1)))).status).toBe(200);
    expect(await a.settingsAudit.count({where:{key:KEY}})).toBe(1);
    const audit = await a.settingsAudit.findFirst({ where:{key:KEY} });
    expect(JSON.stringify(audit)).not.toContain(identifiers.taxRegistrationNumber);
    const oldRead = await general.GET(req(reader,aId,aId,undefined,"/api/company-settings"));
    expect(oldRead.status).toBe(200);
    expect(await oldRead.text()).not.toMatch(/company-profile\.identifiers|TAX\/10/);
    expect((await general.PUT(req(adminA,aId,aId,{changes:{[KEY]:"private"}},"/api/company-settings"))).status).toBe(400);
    expect(await db.sysDb.company.findMany({ where:{ id:{ in:[aId,bId] } }, orderBy:{id:"asc"} })).toEqual(oldCompany);
    expect(await unchanged()).toEqual(old);
  });

  test("one concurrent write, atomic rollback with no misleading success, and optional clear", async () => {
    const replies=await Promise.all([api.PUT(req(adminA,aId,aId,save(1,{...identifiers,taxRegistrationNumber:"NEW-1"}))),api.PUT(req(adminA,aId,aId,save(1,{...identifiers,taxRegistrationNumber:"NEW-2"})))]);
    expect(replies.map((r)=>r.status).sort()).toEqual([200,409]);
    const previous=await a.companySetting.findFirst({where:{key:KEY}});
    await db.sysDb.$executeRaw`ALTER TABLE settings_audit ADD CONSTRAINT r3_profile_audit_block CHECK (false) NOT VALID`;
    try {
      expect((await api.PUT(req(adminA,aId,aId,save(2,blank)))).status).toBe(500);
      expect(await a.companySetting.findFirst({where:{key:KEY}})).toEqual(previous);
    } finally { await db.sysDb.$executeRaw`ALTER TABLE settings_audit DROP CONSTRAINT r3_profile_audit_block`; }
    expect((await api.PUT(req(adminA,aId,aId,save(2,blank)))).status).toBe(200);
    expect(await (await api.GET(req(adminA,aId,aId))).json()).toEqual({companyId:aId,snapshot:{version:3,identifiers:blank}});
  });
});
