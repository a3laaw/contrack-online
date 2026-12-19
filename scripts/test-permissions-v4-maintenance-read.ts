import assert from "node:assert/strict";

// Run only against the dedicated disposable permissions pilot database.
const dbUrl = "postgresql://contrack@127.0.0.1:5433/contrack_permissions_pilot";
assert.equal(process.env.DATABASE_URL, dbUrl);
assert.equal(process.env.DIRECT_URL, dbUrl);
const { forCompanyTransaction, sysDb } = await import("../src/lib/db");
const { MAINTENANCE_TYPE_NAME } = await import("../src/lib/maintenance-constants");
const { loadMaintenanceContracts } = await import("../src/lib/maintenance-server");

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
  await sysDb.workOrder.create({ data: { companyId: configured.id, contractId: visible.id, docNumber: "RO-001", title: "Open fixture order" } });
  assert.deepEqual(await read(untagged.id), { contracts: [], typeNames: [] });
  assert.equal((await sysDb.contractType.findUniqueOrThrow({ where: { companyId_name: { companyId: untagged.id, name: MAINTENANCE_TYPE_NAME } } })).isMaintenance, false);
  const results = await read(configured.id);
  assert.deepEqual(results.typeNames, [MAINTENANCE_TYPE_NAME]);
  assert.deepEqual(results.contracts.map(row => row.id), [visible.id]);
  assert.notEqual(results.contracts[0].id, ignored.id);
  assert.equal(results.contracts[0].openOrders, 1);
  console.log("Maintenance contract loader passed in PostgreSQL read-only transactions: no initialization or retagging, exact tenant rows, preserved work-order counts.");
} finally {
  await sysDb.$disconnect();
}
