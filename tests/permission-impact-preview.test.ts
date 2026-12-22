import { describe, expect, test } from "bun:test";
import { previewPermissionImpact } from "@/lib/permission-impact-preview";
import type { PermissionSourcesSnapshot } from "@/lib/permission-sources";

const scope = { companyId: 90, userId: 17 };
const snapshot: PermissionSourcesSnapshot = {
  companyId: 90, user: { id: 17, username: "synthetic", fullName: "Synthetic", role: "auditor", active: true },
  activity: { accounting: true, crm: false, contracting: "archive" },
  entries: [
    { key: "action_add_voucher", label: "Voucher", area: "accounting", allowed: false, source: "default" },
    { key: "action_edit_voucher", label: "Edit", area: "accounting", allowed: true, source: "explicit", stored: true },
    { key: "screen_opportunities", label: "CRM", area: "crm", allowed: true, source: "default" },
    { key: "screen_journal_entries", label: "Journal", area: "accounting", allowed: true, source: "default" },
  ],
};

describe("read-only permission key simulation", () => {
  test("reports gains, loss to role default, source-only and unchanged, without changing inputs", () => {
    const before = structuredClone(snapshot);
    const result = previewPermissionImpact(snapshot, scope, [
      { key: "action_add_voucher", explicit: true },
      { key: "action_edit_voucher", explicit: null },
      { key: "screen_opportunities", explicit: true },
    ]);
    expect(result.rows.map(r => r.effect)).toEqual(["gained", "lost", "source-only", "unchanged"]);
    expect(result.rows[1].simulated).toEqual({ allowed: false, source: "default" });
    expect(result.rows[2].simulated).toEqual({ allowed: true, source: "explicit", stored: true });
    expect(result.activity).toEqual({ accounting: true, crm: false, contracting: "archive" });
    expect(snapshot).toEqual(before);
  });
  test("keeps administrative bypass effective and separate from stored values and account activity", () => {
    const [entry] = snapshot.entries;
    const data: PermissionSourcesSnapshot = { ...snapshot, user: { ...snapshot.user, role: "admin", active: false },
      entries: [{ ...entry, allowed: true, source: "bypass" }] };
    const result = previewPermissionImpact(data, scope, [{ key: entry.key, explicit: false }]);
    expect(result.rows[0]).toMatchObject({ effect: "source-only", simulated: { allowed: true, source: "bypass", stored: false } });
    expect(result.user.active).toBe(false);
  });
  test("rejects mixed user or tenant, unknown or duplicate keys, and non-boolean values", () => {
    expect(() => previewPermissionImpact(snapshot, { ...scope, companyId: 91 }, [])).toThrow();
    expect(() => previewPermissionImpact(snapshot, { ...scope, userId: 18 }, [])).toThrow();
    expect(() => previewPermissionImpact(snapshot, scope, [{ key: "missing", explicit: true }])).toThrow();
    const key = snapshot.entries[0].key;
    expect(() => previewPermissionImpact(snapshot, scope, [{ key, explicit: true }, { key, explicit: false }])).toThrow();
    expect(() => previewPermissionImpact(snapshot, scope, [{ key, explicit: 1 as unknown as boolean }])).toThrow();
  });
});
