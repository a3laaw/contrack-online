import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { COMPANY_TIME_ZONE_KEY, DEFAULT_COMPANY_TIME_ZONE } from "@/lib/company-localization";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";

/* Run with --conditions=react-server against a blank, disposable loopback DB named
 * r4_company_settings_test*. Initialize the other tables from Prisma schema first.
 * This test intentionally alters the two settings tables; no real DB is supported. */
const fixture = process.env.R4_TEST_DATABASE_URL;
const fixtureUrl = fixture ? new URL(fixture) : null;
if (fixtureUrl && (fixtureUrl.protocol !== "postgresql:" || fixtureUrl.hostname !== "127.0.0.1"
  || !/^\/r4_company_settings_test[A-Za-z0-9_]*$/.test(fixtureUrl.pathname) || fixtureUrl.search)) {
  throw new Error("R4_TEST_DATABASE_URL must be a disposable loopback r4_company_settings_test* PostgreSQL DB");
}

const key = COMPANY_TIME_ZONE_KEY;
const defaultZone = DEFAULT_COMPANY_TIME_ZONE;
const suites = fixture ? describe : describe.skip;
suites("R4.1 tenant/audit with disposable PostgreSQL", () => {
  let store: typeof import("@/lib/settings-store-server");
  let db: typeof import("@/lib/db").sysDb;
  let applySql: string;
  let a: number;
  let b: number;

  // Use psql to load the exact migration file including its DO blocks.
  function psql(sql: string) {
    const result = spawnSync("psql", [fixture!, "-X", "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8" });
    if (result.status !== 0) throw new Error(result.stderr || result.error?.message);
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = fixture!;
    process.env.DIRECT_URL = fixture!;
    db = (await import("@/lib/db")).sysDb;
    store = await import("@/lib/settings-store-server");
    const plan = new URL("../prisma/migrations-proposed/20261210000000_company_settings_s2.sql", import.meta.url);
    applySql = await readFile(plan, "utf8");
    a = (await db.company.create({ data: { name: "R4 Test A" } })).id;
    b = (await db.company.create({ data: { name: "R4 Test B" } })).id;
    psql('DROP TABLE IF EXISTS "settings_audit"; DROP TABLE IF EXISTS "company_settings";');
  });

  afterAll(async () => { await db?.$disconnect(); });

  test("missing either table is non-editable and the footer falls back to Kuwait", async () => {
    expect(await store.readCompanySettingsResolved(a)).toMatchObject({ applied: false });
    expect(await store.readCompanyTimeZone(a)).toBe(defaultZone);
    await expect(store.writeCompanySettings(a, { [key]: "UTC" }, "fixture", { [key]: defaultZone })).rejects.toMatchObject({ status: 503 });
    psql(applySql);
    psql('ALTER TABLE "settings_audit" RENAME TO "settings_audit_hidden";');
    try {
      expect(await store.readCompanySettingsResolved(a)).toMatchObject({ applied: false });
      expect(await store.readCompanyTimeZone(a)).toBe(defaultZone);
      await expect(store.writeCompanySettings(a, { [key]: "UTC" }, "fixture", { [key]: defaultZone })).rejects.toMatchObject({ status: 503 });
      expect(await db.companySetting.count()).toBe(0);
    } finally {
      psql('ALTER TABLE "settings_audit_hidden" RENAME TO "settings_audit";');
    }
    psql('ALTER TABLE "company_settings" RENAME TO "company_settings_hidden";');
    try {
      expect(await store.readCompanySettingsResolved(a)).toMatchObject({ applied: false });
      await expect(store.writeCompanySettings(a, { [key]: "UTC" }, "fixture", { [key]: defaultZone })).rejects.toMatchObject({ status: 503 });
    } finally {
      psql('ALTER TABLE "company_settings_hidden" RENAME TO "company_settings";');
    }
  });

  test("first save and update are audited under the correct tenant; stale write is denied", async () => {
    expect(await store.readCompanySettingsResolved(a)).toMatchObject({ applied: true });
    await expect(store.writeCompanySettings(a, { [key]: "UTC", "taxes.enabled": "false" }, "fixture", { [key]: defaultZone })).rejects.toMatchObject({ status: 400 });
    expect(await db.companySetting.count()).toBe(0);
    expect(await db.settingsAudit.count()).toBe(0);
    const first = await store.writeCompanySettings(a, { [key]: "UTC" }, "first", { [key]: defaultZone });
    expect(first.written).toBe(1);
    expect(await store.readCompanyTimeZone(a)).toBe("UTC");
    expect(await store.readCompanyTimeZone(b)).toBe(defaultZone);
    await expect(store.writeCompanySettings(a, { [key]: "Africa/Cairo" }, "stale", { [key]: defaultZone })).rejects.toMatchObject({ status: 409 });
    expect((await store.writeCompanySettings(a, { [key]: "Africa/Cairo" }, "second", { [key]: "UTC" })).written).toBe(1);
    expect((await store.writeCompanySettings(a, { [key]: "Africa/Cairo" }, "duplicate", { [key]: "UTC" })).written).toBe(0);
    const audit = await db.settingsAudit.findMany({ orderBy: { id: "asc" } });
    expect(audit).toMatchObject([
      { companyId: a, key, before: null, after: "UTC", by: "first" },
      { companyId: a, key, before: "UTC", after: "Africa/Cairo", by: "second" },
    ]);
    expect(audit.every((row) => row.at instanceof Date)).toBe(true);
  });

  test("audit failure rolls back all changes in the batch", async () => {
    psql('ALTER TABLE "settings_audit" ADD CONSTRAINT r41_no_forced_error CHECK ("by" <> \'r41_audit_error\');');
    try {
      await expect(store.writeCompanySettings(a, { [key]: "UTC", "features.cheques": false }, "r41_audit_error", { [key]: "Africa/Cairo" })).rejects.toThrow();
      expect(await store.readCompanyTimeZone(a)).toBe("Africa/Cairo");
      expect(await db.companySetting.count({ where: { key: "features.cheques" } })).toBe(0);
      expect(await db.settingsAudit.count()).toBe(2);
    } finally {
      psql('ALTER TABLE "settings_audit" DROP CONSTRAINT r41_no_forced_error;');
    }
  });

  test("two concurrent first writes yield a single correct audit and a stale conflict", async () => {
    const results = await Promise.allSettled([
      store.writeCompanySettings(b, { [key]: "UTC" }, "person-1", { [key]: defaultZone }),
      store.writeCompanySettings(b, { [key]: "Europe/London" }, "person-2", { [key]: defaultZone }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    const audit = await db.settingsAudit.findMany({ where: { companyId: b } });
    expect(audit).toHaveLength(1);
    expect(audit[0].before).toBeNull();
    expect(audit[0].after).toBe(await store.readCompanyTimeZone(b));
  });

  test("settings route preserves the role gate and never chooses tenant from input", async () => {
    const { NextRequest } = await import("next/server");
    const { issueToken } = await import("@/lib/auth");
    const route = await import("@/app/api/company-settings/route");
    const manager = await db.user.create({ data: { username: "r41_manager", role: "admin", companyId: a, passwordHash: "fixture", salt: "fixture" } });
    const secretary = await db.user.create({ data: { username: "r41_secretary", role: "secretary", companyId: a, passwordHash: "fixture", salt: "fixture" } });
    const request = (userId: number | null, companyId: number, precondition: number, body?: unknown) => new NextRequest(
      "http://127.0.0.1/api/company-settings",
      {
        method: body ? "PUT" : "GET",
        headers: {
          "Content-Type": "application/json",
          "X-Expected-Company-Id": String(precondition),
          ...(userId == null ? {} : { Authorization: `Bearer ${issueToken(userId, companyId)}` }),
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    const payload = { changes: { [key]: "UTC" }, expected: { [key]: "Africa/Cairo" } };
    expect((await route.PUT(request(null, a, a, payload))).status).toBe(401);
    expect((await route.PUT(request(secretary.id, a, a, payload))).status).toBe(403);
    expect((await route.PUT(request(manager.id, a, b, payload))).status).toBe(409);
    expect((await route.PUT(request(manager.id, a, a, { changes: { [key]: "UTC" } }))).status).toBe(400);
    expect((await route.PUT(request(manager.id, a, a, { ...payload, changes: { [key]: "+03:00" } }))).status).toBe(400);
    expect(await store.readCompanyTimeZone(a)).toBe("Africa/Cairo");
    const companyBZone = await store.readCompanyTimeZone(b);
    expect((await route.PUT(request(manager.id, a, a, { ...payload, companyId: b }))).status).toBe(400);
    const saved = await route.PUT(request(manager.id, a, a, payload));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ companyId: a, written: 1, audits: [{ companyId: a, key, before: "Africa/Cairo", after: "UTC", by: "r41_manager" }] });
    expect(await store.readCompanyTimeZone(b)).toBe(companyBZone);
    const read = await route.GET(request(manager.id, a, a));
    expect(read.status).toBe(200);
    expect(read.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await read.json()).toMatchObject({ companyId: a, applied: true });
  });
});
