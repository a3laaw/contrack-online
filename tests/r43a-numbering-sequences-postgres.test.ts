import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";

const fixture = process.env.R43A_TEST_DATABASE_URL;
const url = fixture ? new URL(fixture) : null;
if (url && (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || !/^\/r43_numbering_test[A-Za-z0-9_]*$/.test(url.pathname) || url.search)) {
  throw new Error("R43A_TEST_DATABASE_URL must point to a disposable loopback r43_numbering_test PostgreSQL database");
}

const suite = fixture ? describe : describe.skip;
suite("R4.3A read-only evidence against PostgreSQL", () => {
  let db: typeof import("@/lib/db");
  let api: typeof import("@/app/api/numbering-sequences/route");
  let auth: typeof import("@/lib/auth");
  let read: typeof import("@/lib/numbering-sequences-server").readNumberingSnapshot;
  let a: ReturnType<typeof db.forCompany>;
  let aId: number;
  let bId: number;
  let adminA: number;
  let adminB: number;
  let secretaryA: number;
  let developer: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = fixture!;
    process.env.DIRECT_URL = fixture!;
    db = await import("@/lib/db");
    api = await import("@/app/api/numbering-sequences/route");
    auth = await import("@/lib/auth");
    read = (await import("@/lib/numbering-sequences-server")).readNumberingSnapshot;
    aId = (await db.sysDb.company.create({ data: { name: "R43 A" } })).id;
    bId = (await db.sysDb.company.create({ data: { name: "R43 B" } })).id;
    async function user(companyId: number | null, role: string) {
      return (await db.sysDb.user.create({ data: { username: `r43-${aId}-${companyId}-${role}`, passwordHash: "fixture", salt: "fixture", companyId, role } })).id;
    }
    [adminA, adminB, secretaryA, developer] = await Promise.all([user(aId, "admin"), user(bId, "admin"), user(aId, "secretary"), user(null, "developer")]);
    a = db.forCompany(aId);
    const b = db.forCompany(bId);
    await a.numberSequence.createMany({ data: [{ name: "voucher:RV", lastNo: 19 }, { name: "voucher:PV", lastNo: 0 }, { name: "voucher:INV", lastNo: 2 }, { name: "voucher:BT", lastNo: 3 }, { name: "voucher:PAY-GRP-20261221", lastNo: 81 }] });
    await b.numberSequence.create({ data: { name: "voucher:RV", lastNo: 941 } });
    await a.voucher.createMany({ data: [
      { voucherNumber: "RV-0003", vtype: "receipt", amount: 50, vdate: "2026-12-16", receiptGroupRef: "BT-0002" },
      { voucherNumber: "PV-0004", vtype: "payment", amount: 25, vdate: "2026-12-15", cancelled: true },
      { voucherNumber: "TV-0011", vtype: "transfer", amount: 2, vdate: "2026-12-15" },
    ] });
    await b.voucher.create({ data: { voucherNumber: "RV-0941", vtype: "receipt", amount: 2, vdate: "2026-12-15" } });
    const customer = await a.customer.create({ data: { name: "Fixture contact", customerCode: "R43-F" } });
    const posted = await a.journalEntry.create({ data: { entryNo: 4, entryDate: "2026-12-13", status: "posted" } });
    await a.journalEntry.create({ data: { entryNo: 7, entryDate: "2026-12-14", status: "draft" } });
    await b.journalEntry.create({ data: { entryNo: 400, entryDate: "2026-12-14", status: "posted" } });
    await a.invoice.create({ data: { invoiceNo: 9, invoiceNumber: "INV-0009", customerId: customer.id, state: "معتمد", entryId: posted.id, invoiceDate: "2026-12-13" } });
    await a.invoice.create({ data: { invoiceNo: 12, invoiceNumber: "INV-0012", customerId: customer.id, state: "مسودة", invoiceDate: "2026-12-14" } });
  });
  afterAll(async () => { await db?.sysDb.$disconnect(); });

  function request(tokenUser?: number, companyId = 0, expected?: number, query = "") {
    const headers = new Headers();
    if (tokenUser !== undefined) headers.set("Authorization", `Bearer ${auth.issueToken(tokenUser, companyId)}`);
    if (expected !== undefined) headers.set("X-Expected-Company-Id", String(expected));
    return api.GET(new NextRequest(`http://127.0.0.1/api/numbering-sequences${query}`, { headers }));
  }

  test("permission and tenant guards reject unauthorized, wrong role, no company and stale company", async () => {
    expect((await request()).status).toBe(401);
    expect((await request(secretaryA, aId, aId)).status).toBe(403);
    expect((await request(developer)).status).toBe(400);
    expect((await request(adminA, aId, bId)).status).toBe(409);
    const res = await request(adminA, aId, aId, `?companyId=${bId}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await res.json()).toMatchObject({ companyId: aId, journal: { greatestAssigned: { entryNo: 7 } } });
    expect(await (await request(adminB, bId)).json()).toMatchObject({ companyId: bId, journal: { greatestPosted: { entryNo: 400 } } });
  });

  test("actual snapshot is read-only and separates each observed source", async () => {
    const before = await a.numberSequence.findMany({ orderBy: { name: "asc" } });
    const snapshot = await a.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return read(tx);
    }, { isolationLevel: "RepeatableRead" });
    const byId = (id: string) => snapshot.documents.find((r) => r.id === id)!;
    expect(byId("receipt")).toMatchObject({ counter: { kind: "recorded", value: 19 }, latestSaved: { number: "RV-0003" } });
    expect(byId("payment")).toMatchObject({ counter: { kind: "recorded", value: 0 }, latestSaved: { number: "PV-0004", state: "ملغى" } });
    expect(byId("transfer")).toMatchObject({ counter: { kind: "missing" }, latestSaved: { number: "TV-0011" } });
    expect(byId("custody_return")).toMatchObject({ counter: { kind: "missing" }, latestSaved: null });
    expect(byId("receipt-group")).toMatchObject({ counter: { kind: "recorded", value: 3 }, latestSaved: { number: "BT-0002" } });
    expect(byId("invoice")).toMatchObject({ counter: { kind: "recorded", value: 2 }, latestSaved: { number: "INV-0012", state: "مسودة" }, latestLedgerIssue: { number: "INV-0009", state: "معتمد" } });
    expect(snapshot.journal).toEqual({ greatestAssigned: { entryNo: 7, status: "draft" }, greatestPosted: { entryNo: 4, status: "posted" } });
    expect(await a.numberSequence.findMany({ orderBy: { name: "asc" } })).toEqual(before);
    expect(await a.settingsAudit.count()).toBe(0);
  });
});
