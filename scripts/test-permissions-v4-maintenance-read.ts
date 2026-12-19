import assert from "node:assert/strict";

// Run only against the dedicated disposable permissions pilot database.
const dbUrl = "postgresql://contrack@127.0.0.1:5433/contrack_permissions_pilot";
assert.equal(process.env.DATABASE_URL, dbUrl);
assert.equal(process.env.DIRECT_URL, dbUrl);
const { forCompanyTransaction, sysDb } = await import("../src/lib/db");
const { MAINTENANCE_TYPE_NAME } = await import("../src/lib/maintenance-constants");
const { loadMaintenanceContracts } = await import("../src/lib/maintenance-server");
const { readMaintenanceWorkOrders } = await import("../src/lib/permissions-v4-maintenance-read");
const { moduleStates } = await import("../src/lib/permissions-v4-bundles");

try {
  const [untagged, configured] = await Promise.all([
    sysDb.company.create({ data: { name: "Maintenance read-only untagged fixture" } }),
    sysDb.company.create({ data: { name: "Maintenance read-only configured fixture" } }),
  ]);
  const read = (companyId: number) => sysDb.$transaction(async tx => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    const [state] = await tx.$queryRaw<{ readOnly: string }[]>`SELECT current_setting('transaction_read_only') AS "readOnly"`;
    assert.equal(state.readOnly, "on");
    return loadMaintenanceContracts(forCompanyTransaction(tx, companyId));
  });
  assert.deepEqual(await read(configured.id), { contracts: [], typeNames: [] });
  assert.equal(await sysDb.contractType.count({ where: { companyId: configured.id } }), 0);
  await sysDb.contractType.create({ data: { companyId: untagged.id, name: MAINTENANCE_TYPE_NAME, isMaintenance: false } });
  await sysDb.contractType.create({ data: { companyId: configured.id, name: MAINTENANCE_TYPE_NAME, isMaintenance: true } });
  const contract = async (companyId: number) => {
    const customer = await sysDb.customer.create({ data: { companyId, customerCode: "RO-001", name: "Fixture customer" } });
    return sysDb.contract.create({ data: { companyId, customerId: customer.id, contractNumber: "RO-001", contractType: MAINTENANCE_TYPE_NAME, amount: 50 } });
  };
  const ignored = await contract(untagged.id);
  const visible = await contract(configured.id);
  const localOrder = await sysDb.workOrder.create({ data: { companyId: configured.id, contractId: visible.id, docNumber: "RO-001", title: "Hidden title fixture", description: "Hidden description fixture", notes: "Hidden note fixture" } });
  const closedOrder = await sysDb.workOrder.create({ data: { companyId: configured.id, contractId: visible.id, docNumber: "RO-003", title: "Closed fixture", status: "منجزة" } });
  const unknownOrder = await sysDb.workOrder.create({ data: { companyId: configured.id, contractId: visible.id, docNumber: "RO-004", title: "Unknown fixture", status: "Legacy unexpected text" } });
  const otherOrder = await sysDb.workOrder.create({ data: { companyId: untagged.id, contractId: ignored.id, docNumber: "RO-002", title: "Outside company order" } });
  assert.deepEqual(await read(untagged.id), { contracts: [], typeNames: [] });
  assert.equal((await sysDb.contractType.findUniqueOrThrow({ where: { companyId_name: { companyId: untagged.id, name: MAINTENANCE_TYPE_NAME } } })).isMaintenance, false);
  const results = await read(configured.id);
  assert.deepEqual(results.typeNames, [MAINTENANCE_TYPE_NAME]);
  assert.deepEqual(results.contracts.map(row => row.id), [visible.id]);
  assert.notEqual(results.contracts[0].id, ignored.id);
  assert.equal(results.contracts[0].openOrders, 1);
  console.log("Maintenance contract loader passed in PostgreSQL read-only transactions: no initialization or retagging, exact tenant rows, preserved work-order counts.");

  const readGrant = { entity: "workOrders", operation: "read", scope: "company" } as const;
  const source = { id: "dummy-role", label: "Fixture reader", inherited: false, grants: [readGrant] };
  const policy: Parameters<typeof readMaintenanceWorkOrders>[1] = {
    company: { companyId: configured.id, active: true, modules: moduleStates([{ code: "maintenance", status: "active" }, { code: "contracting", status: "disabled" }]) },
    member: { id: 1, companyId: configured.id, active: true },
    sources: [source], legacy: { verified: true, denials: [] },
  };
  const expected = { id: localOrder.id, docNumber: "RO-001", status: "مفتوحة", scheduledDate: "" };
  const closed = { id: closedOrder.id, docNumber: "RO-003", status: "منجزة", scheduledDate: "" };
  const list = { mode: "list" } as const;
  const counts = { mode: "counts" } as const;
  const detail = (id: number) => ({ mode: "detail", id } as const);
  const listResult = { kind: "list", orders: [closed, expected] };
  const detailResult = { kind: "detail", order: expected };
  const countsResult = { kind: "counts", byStatus: { "مفتوحة": 1, "جارية": 0, "منجزة": 1, "ملغاة": 0 } };
  assert.deepEqual(await readMaintenanceWorkOrders(sysDb, policy, list), listResult);
  assert.deepEqual(await readMaintenanceWorkOrders(sysDb, policy, counts), countsResult);
  assert.deepEqual(await readMaintenanceWorkOrders(sysDb, policy, detail(localOrder.id)), detailResult);
  assert.deepEqual(await readMaintenanceWorkOrders(sysDb, policy, detail(otherOrder.id)), { kind: "not-found" });
  assert.deepEqual(await readMaintenanceWorkOrders(sysDb, policy, detail(unknownOrder.id)), { kind: "not-found" });
  assert.deepEqual(await readMaintenanceWorkOrders(sysDb, policy, detail(2147483647)), { kind: "not-found" });
  const noDatabase: Parameters<typeof readMaintenanceWorkOrders>[0] = { get workOrder(): never { throw new Error("A denied request reached the database delegate"); } };
  assert.deepEqual(await readMaintenanceWorkOrders(noDatabase, policy, detail(-1)), { kind: "invalid-id" });
  for (const request of [list, counts, detail(localOrder.id)]) {
    assert.deepEqual(await readMaintenanceWorkOrders(noDatabase, { ...policy, legacy: { verified: false } }, request), { kind: "denied", reason: "legacy-unverified" });
    assert.deepEqual(await readMaintenanceWorkOrders(noDatabase, { ...policy, legacy: { verified: true, denials: [readGrant] } }, request), { kind: "denied", reason: "legacy-deny" });
    assert.deepEqual(await readMaintenanceWorkOrders(noDatabase, { ...policy, member: { ...policy.member, companyId: untagged.id } }, request), { kind: "denied", reason: "company" });
    assert.deepEqual(await readMaintenanceWorkOrders(noDatabase, { ...policy, member: { ...policy.member, active: false } }, request), { kind: "denied", reason: "company" });
    assert.deepEqual(await readMaintenanceWorkOrders(noDatabase, { ...policy, company: { ...policy.company, active: false } }, request), { kind: "denied", reason: "company" });
    assert.deepEqual(await readMaintenanceWorkOrders(noDatabase, { ...policy, company: { ...policy.company, modules: moduleStates([{ code: "contracting", status: "active" }]) } }, request), { kind: "denied", reason: "inactive" });
    assert.deepEqual(await readMaintenanceWorkOrders(noDatabase, { ...policy, company: { ...policy.company, modules: { ...policy.company.modules, maintenance: "core" } } }, request), { kind: "denied", reason: "inactive" });
    const assigned = { ...source, grants: [{ ...readGrant, scope: "assigned" as const }] };
    assert.deepEqual(await readMaintenanceWorkOrders(noDatabase, { ...policy, sources: [assigned] }, request), { kind: "denied", reason: "ungranted" });
  }
  const cost = { ...source, grants: [readGrant, { ...readGrant, field: "cost" }] };
  assert.deepEqual(await readMaintenanceWorkOrders(sysDb, { ...policy, sources: [cost] }, list), listResult);
  assert.deepEqual(await readMaintenanceWorkOrders(sysDb, { ...policy, sources: [cost] }, detail(localOrder.id)), detailResult);
  assert.deepEqual(await readMaintenanceWorkOrders(sysDb, { ...policy, sources: [cost] }, counts), countsResult);

  // Hide legacy text and relation keys inside a deliberately rolled-back fixture
  // transaction. Queries relying on those columns fail even if JSON would omit them.
  const finished = new Error("Roll back disposable work order projection fixture");
  await assert.rejects(sysDb.$transaction(async tx => {
    await tx.$executeRaw`ALTER TABLE work_orders RENAME COLUMN title TO title_fixture_hidden`;
    await tx.$executeRaw`ALTER TABLE work_orders RENAME COLUMN description TO description_fixture_hidden`;
    await tx.$executeRaw`ALTER TABLE work_orders RENAME COLUMN notes TO notes_fixture_hidden`;
    await tx.$executeRaw`ALTER TABLE work_orders RENAME COLUMN technician_id TO technician_id_fixture_hidden`;
    await tx.$executeRaw`ALTER TABLE work_orders RENAME COLUMN invoice_id TO invoice_id_fixture_hidden`;
    await tx.$executeRaw`ALTER TABLE work_orders RENAME COLUMN materials_doc_id TO materials_doc_id_fixture_hidden`;
    await tx.$executeRaw`ALTER TABLE work_orders RENAME COLUMN contract_id TO contract_id_fixture_hidden`;
    const withCost = { ...policy, sources: [cost] };
    assert.deepEqual(await readMaintenanceWorkOrders(tx, withCost, list), listResult);
    assert.deepEqual(await readMaintenanceWorkOrders(tx, withCost, detail(localOrder.id)), detailResult);
    assert.deepEqual(await readMaintenanceWorkOrders(tx, withCost, counts), countsResult);
    throw finished;
  }), error => error === finished);
  assert.equal((await sysDb.workOrder.findUniqueOrThrow({ where: { id: localOrder.id } })).notes, "Hidden note fixture");
  console.log("Maintenance work-order projection passed: list/detail/count tenant scoping, denial without database access, no assigned-scope fallback and no title or linked-column references.");
} finally {
  await sysDb.$disconnect();
}
