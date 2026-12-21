import assert from "node:assert/strict";
import { mock, setSystemTime } from "bun:test";
import { fiscalDbMockExports } from "./fiscal-db-mock-exports";
import { NextRequest, NextResponse } from "next/server";

// Run in isolation: Bun's module mocks affect every import in the process.
// Authentication and storage are fixtures; the route, date parser, Kuwait
// clock, and HTTP response helpers are the real implementations.
mock.module("server-only", () => ({}));
mock.module("@/lib/db", () => ({
  ...fiscalDbMockExports,
  db: {}, sysDb: {}, currentCompanyId: async () => null,
}));
mock.module("@/lib/auth", () => ({
  getSessionUser: async () => ({ companyId: 0, role: "developer" }),
  isSuperRole: () => true,
  hasPermission: async () => true,
  unauthorized: () => NextResponse.json({}, { status: 401 }),
  forbidden: () => NextResponse.json({}, { status: 403 }),
}));
mock.module("@/lib/contracting-operation-server", () => ({ contractingOperationGuard: async () => null }));
const calls: unknown[] = [];
mock.module("@/lib/report-server", () => ({
  buildSubcontractorStatement: async (id: number, period: { from: string; to: string; asOf: string }) => {
    calls.push({ id, ...period });
    return { asOf: period.asOf };
  },
}));

const { GET } = await import("@/app/api/statement/subcontractor/[id]/route");
const request = (qs: string) => GET(
  new NextRequest(`http://localhost/api/statement/subcontractor/8?${qs}`),
  { params: Promise.resolve({ id: "8" }) },
);

// 00:01 on Dec 20 in Kuwait, while the UTC date is still Dec 19.
setSystemTime(new Date("2026-12-19T21:01:00Z"));
try {
  const inverted = await request("from=2026-12-20&to=2026-12-19");
  assert.equal(inverted.status, 400);
  assert.deepEqual(await inverted.json(), { error: "تاريخ بداية الفترة يجب ألا يتجاوز تاريخ نهايتها." });

  const afterToday = await request("from=2026-12-21");
  assert.equal(afterToday.status, 400);
  assert.deepEqual(await afterToday.json(), { error: "تاريخ بداية الفترة يجب ألا يتجاوز اليوم عند عدم تحديد تاريخ النهاية." });
  const malformed = await request("from=2026-2-01&to=2026-12-20");
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { error: "تاريخ بداية الفترة غير صالح. استخدم تاريخًا صحيحًا بصيغة YYYY-MM-DD." });

  const impossible = await request("to=2026-02-31");
  assert.equal(impossible.status, 400);
  assert.deepEqual(await impossible.json(), { error: "تاريخ نهاية الفترة غير صالح. استخدم تاريخًا صحيحًا بصيغة YYYY-MM-DD." });
  assert.deepEqual(calls, []);

  const sameDay = await request("from=2026-12-20&to=2026-12-20");
  assert.equal(sameDay.status, 200);
  assert.deepEqual(await sameDay.json(), { asOf: "2026-12-20" });

  const kuwaitToday = await request("from=2026-12-20");
  assert.equal(kuwaitToday.status, 200);
  assert.deepEqual(await kuwaitToday.json(), { asOf: "2026-12-20" });
  assert.deepEqual(calls, [
    { id: 8, from: "2026-12-20", to: "2026-12-20", asOf: "2026-12-20" },
    { id: 8, from: "2026-12-20", to: "", asOf: "2026-12-20" },
  ]);
} finally {
  setSystemTime();
}
