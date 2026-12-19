import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { PrismaClient } from '@prisma/client';

/* Run only against Next dev and the disposable local database documented in the rollout notes. */
const dbUrl = 'postgresql://contrack@127.0.0.1:5433/contrack_permissions_pilot';
assert.equal(process.env.DATABASE_URL, dbUrl);
assert.equal(process.env.DIRECT_URL, dbUrl);
const base = 'http://127.0.0.1:3174';
const db = new PrismaClient();
const salt = randomBytes(16).toString('hex');
const password = randomBytes(15).toString('base64url');
const passwordHash = pbkdf2Sync(password, Buffer.from(salt, 'hex'), 200000, 32, 'sha256').toString('hex');
const key = randomBytes(5).toString('hex');
const companies = [];

try {
  for (const name of ['Pilot A', 'Pilot B', 'Pilot admin race']) {
    companies.push(await db.company.create({ data: { name, modules: { create: [{ code: 'crm', status: 'active' }, { code: 'contracting', status: 'disabled' }] } } }));
  }
  const create = (name, role, i) => db.user.create({ data: { username: `${name}_${key}`, role, companyId: companies[i].id, salt, passwordHash } });
  const [admin, other, reviewer, raceFirst, raceSecond] = await Promise.all([
    create('pilot_local_admin', 'admin', 0), create('pilot_external_admin', 'admin', 1), create('pilot_local_reviewer', 'secretary', 0),
    create('pilot_race_a', 'admin', 2), create('pilot_race_b', 'admin', 2),
  ]);
  const login = async user => {
    const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user.username, password }) });
    assert.equal(res.status, 200, await res.clone().text());
    return (await res.json()).token;
  };
  const tokens = [];
  for (const user of [admin, other, reviewer, raceFirst, raceSecond]) tokens.push(await login(user));
  const [token, otherToken, reviewerToken, raceFirstToken, raceSecondToken] = tokens;
  const call = (path, method, token, body) => fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}`, Cookie: `ctrk_session=${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const expectStatus = async (request, status) => { const response = await request; assert.equal(response.status, status, await response.clone().text()); return response.json(); };
  const pilot = '/api/permissions-v4/role-pilot';
  const preview = (draft, auth = token) => expectStatus(call(pilot, 'POST', auth, draft), 200);
  const save = (draft, approval, auth = token) => call(pilot, 'PUT', auth, { draft, previewToken: approval.token });
  const role = { name: 'Local coordinator', grants: [{ entity: 'opportunities', operation: 'read', scope: 'own' }] };
  await expectStatus(call(pilot, 'POST', null, role), 401);
  await expectStatus(call(pilot, 'POST', reviewerToken, role), 403);
  await expectStatus(call(pilot, 'PUT', token, { draft: role }), 409);
  await expectStatus(call(pilot, 'POST', token, { name: 'admin', grants: [] }), 400);
  await expectStatus(call(pilot, 'POST', token, { name: 'Unaudited archive writer', grants: [{ entity: 'contracts', operation: 'update', scope: 'company' }] }), 400);
  const prv = await preview(role);
  assert.deepEqual(prv.affectedUsers, []);
  assert.equal((await expectStatus(save({ ...role, name: 'Different payload' }, prv), 409)).code, 'PREVIEW_CONTEXT_CHANGED');
  await expectStatus(save(role, prv, otherToken), 409);
  await db.companyModule.update({ where: { companyId_code: { companyId: companies[0].id, code: 'contracting' } }, data: { notes: 'different source revision' } });
  assert.equal((await expectStatus(save(role, prv), 409)).code, 'PREVIEW_CONTEXT_CHANGED');
  const saved = await expectStatus(save(role, await preview(role)), 200);
  const roleId = saved.role.id;
  assert.equal(saved.role.revision, 1);
  await expectStatus(call(pilot, 'POST', otherToken, { ...role, roleId, expectedRevision: 1 }), 404);
  await expectStatus(call(pilot, 'POST', token, { ...role, roleId }), 400);
  const editOne = { ...role, roleId, expectedRevision: 1, name: 'Coordinator revision A' };
  const editTwo = { ...role, roleId, expectedRevision: 1, name: 'Coordinator revision B' };
  const approvals = await Promise.all([preview(editOne), preview(editTwo)]);
  const concurrent = await Promise.all([save(editOne, approvals[0]), save(editTwo, approvals[1])]);
  assert.deepEqual(concurrent.map(x => x.status).sort(), [200, 409]);
  const audit = await db.permissionPilotVersion.findMany({ where: { companyId: companies[0].id, roleId }, orderBy: { revision: 'asc' } });
  assert.deepEqual(audit.map(entry => entry.revision), [1, 2]);
  // A stale form must fail even if it wants its very first preview after the other edit.
  assert.equal((await expectStatus(call(pilot, 'POST', token, { ...role, roleId, expectedRevision: 1, name: 'Unreviewed stale draft' }), 409)).code, 'ROLE_REVISION_CHANGED');
  assert(audit.every(entry => entry.actorId === admin.id));
  assert.equal(await db.userPermission.count({ where: { user: { companyId: companies[0].id } } }), 0);
  const comparisonURL = `/api/permissions-v4/${reviewer.id}?group=crm:reader&group=contracting:reader`;
  const comparison = (await expectStatus(call(comparisonURL, 'GET', token), 200)).comparison;
  assert.equal(comparison.activation, 'blocked');
  const read = comparison.modules.find(module => module.code === 'crm').delta.find(x => x.operation === 'read');
  assert.equal(read.outcome, 'reduced');
  assert.deepEqual(read.before, ['company']); assert.deepEqual(read.after, ['own']);
  assert.equal(comparison.modules.find(module => module.code === 'contracting').state, 'archive');
  await db.companyModule.create({ data: { companyId: companies[0].id, code: 'maintenance', status: 'active' } });
  await db.userPermission.create({ data: { userId: reviewer.id, permKey: 'screen_maintenance', allowed: true } });
  const maintenanceSeedCount = await db.contractType.count({ where: { companyId: companies[0].id } });
  const maintenanceReview = (await expectStatus(call(`/api/permissions-v4/${reviewer.id}?group=maintenance:manager`, 'GET', token), 200)).comparison;
  assert.equal(maintenanceReview.activation, 'blocked');
  const maintenance = maintenanceReview.modules.find(module => module.code === 'maintenance');
  assert.equal(maintenance.unresolvedSurfaces.length, 4);
  assert(maintenance.delta.some(row => row.entity === 'preventivePlans' && row.operation === 'read' && row.outcome === 'unresolved'));
  assert.equal(await db.contractType.count({ where: { companyId: companies[0].id } }), maintenanceSeedCount);
  await db.companyModule.create({ data: { companyId: companies[0].id, code: 'hr', status: 'active' } });
  await db.userPermission.create({ data: { userId: reviewer.id, permKey: 'screen_hr', allowed: true } });
  const hrFixtureState = { rows: await db.employee.count({ where: { companyId: companies[0].id } }), batches: await db.payrollBatch.count({ where: { companyId: companies[0].id } }) };
  const hrView = (await expectStatus(call(`/api/permissions-v4/${reviewer.id}?group=hr:operator`, 'GET', token), 200)).comparison;
  assert.equal(hrView.activation, 'blocked');
  assert.equal(hrView.modules[0].unresolvedSurfaces.length, 5);
  assert(hrView.modules[0].delta.some(row => row.entity === 'payroll' && row.operation === 'read' && row.outcome === 'unresolved' && row.after.length === 0));
  assert.deepEqual({ rows: await db.employee.count({ where: { companyId: companies[0].id } }), batches: await db.payrollBatch.count({ where: { companyId: companies[0].id } }) }, hrFixtureState);
  await db.userPermission.createMany({ data: [
    { userId: reviewer.id, permKey: 'screen_fiscal_close', allowed: true },
    { userId: reviewer.id, permKey: 'action_print_statement', allowed: false },
  ] });
  const companyFiscalRows = () => db.fiscalYear.count({ where: { companyId: companies[0].id } });
  const fiscalBefore = await companyFiscalRows();
  const accounting = (await expectStatus(call(`/api/permissions-v4/${reviewer.id}?group=accounting:manager`, 'GET', token), 200)).comparison;
  assert.equal(accounting.activation, 'blocked');
  assert.equal(accounting.modules[0].state, 'core');
  assert.equal(accounting.modules[0].unresolvedSurfaces.length, 6);
  assert(accounting.modules[0].delta.some(row => row.entity === 'financialPeriods' && row.operation === 'read' && row.outcome === 'unresolved'));
  assert(accounting.modules[0].explicitlyDenied.some(rule => rule.key === 'action_print_statement'));
  assert.equal(await companyFiscalRows(), fiscalBefore, 'read-only comparison must not initialize the fiscal calendar');
  await db.companyModule.create({ data: { companyId: companies[0].id, code: 'purchase', status: 'active' } });
  await db.userPermission.create({ data: { userId: reviewer.id, permKey: 'screen_purchase', allowed: true } });
  const purchaseURL = `/api/permissions-v4/${reviewer.id}?group=purchase:operator`;
  const purchase = (await expectStatus(call(purchaseURL, 'GET', token), 200)).comparison;
  assert.equal(purchase.activation, 'blocked');
  assert.equal(purchase.modules[0].unresolvedSurfaces.length, 4);
  assert(purchase.modules[0].delta.some(row => row.entity === 'purchaseRequests' && row.operation === 'approve' && row.outcome === 'unresolved' && row.after.length === 0));
  await db.companyModule.update({ where: { companyId_code: { companyId: companies[0].id, code: 'purchase' } }, data: { status: 'disabled' } });
  const disabledPurchase = (await expectStatus(call(purchaseURL, 'GET', token), 200)).comparison.modules[0];
  assert.equal(disabledPurchase.state, 'inactive');
  assert(disabledPurchase.delta.every(row => row.beforeBlock === 'module' && row.before.length === 0 && row.after.length === 0));
  await db.companyModule.create({ data: { companyId: companies[0].id, code: 'warehouses', status: 'active' } });
  await db.userPermission.create({ data: { userId: reviewer.id, permKey: 'screen_warehouses', allowed: true } });
  const warehouse = (await expectStatus(call(`/api/permissions-v4/${reviewer.id}?group=warehouses:reader`, 'GET', token), 200)).comparison;
  assert.equal(warehouse.activation, 'blocked');
  assert.equal(warehouse.modules[0].unresolvedSurfaces.length, 4);
  assert(warehouse.modules[0].delta.some(row => row.entity === 'stockDocs' && row.operation === 'read' && row.outcome === 'unresolved' && row.before[0] === 'company' && row.after.length === 0));
  assert(warehouse.modules[0].delta.every(row => row.after.length === 0));
  await db.companyModule.createMany({ data: ['sales', 'consulting'].map(code => ({ companyId: companies[0].id, code, status: 'active' })) });
  await db.userPermission.createMany({ data: ['screen_sales', 'screen_consulting'].map(permKey => ({ userId: reviewer.id, permKey, allowed: true })) });
  const shared = (await expectStatus(call(`/api/permissions-v4/${reviewer.id}?group=sales:operator&group=consulting:reader`, 'GET', token), 200)).comparison;
  const salesReview = shared.modules.find(m => m.code === 'sales');
  const consultingReview = shared.modules.find(m => m.code === 'consulting');
  assert.equal(shared.activation, 'blocked');
  assert(salesReview.delta.some(row => row.entity === 'pos' && row.operation === 'create' && row.outcome === 'unresolved'));
  assert(salesReview.delta.some(row => row.entity === 'salesQuotes' && !row.key && row.outcome === 'unresolved'));
  assert(consultingReview.delta.some(row => row.entity === 'consultHours' && row.key === 'screen_consulting' && row.before[0] === 'company' && row.outcome === 'unresolved'));
  assert(consultingReview.delta.every(row => row.after.length === 0));
  const maintenanceTypes = (await expectStatus(call('/api/maintenance/contracts', 'GET', token), 200)).typeNames;
  assert(maintenanceTypes.includes('صيانة دورية'));
  assert.equal(await db.contractType.count({ where: { companyId: companies[0].id, name: 'صيانة دورية', isMaintenance: true } }), 1);
  const maintenanceContract = async companyId => {
    const customer = await db.customer.create({ data: { companyId, customerCode: `V4-M-${key}`, name: 'Maintenance fixture customer' } });
    return db.contract.create({ data: { companyId, customerId: customer.id, contractNumber: `V4-M-${key}`, contractName: 'Maintenance fixture contract', contractType: 'صيانة دورية', amount: 100 } });
  };
  const localContract = await maintenanceContract(companies[0].id);
  const outsideContract = await maintenanceContract(companies[1].id);
  const archiveFixture = async (companyId, customerId, label) => {
    const same = label === 'own';
    const contract = await db.contract.create({ data: { companyId, customerId, contractNumber: `V4-A-${key}-${label}`, contractType: 'Fixture contracting', amount: 100 } });
    const payment = await db.paymentPlanItem.create({ data: { companyId, contractId: contract.id, title: `Archive payment fixture ${label}, tranche A`, dueDate: '', amount: same ? 18.125 : 29.875 } });
    const claim = await db.claim.create({ data: { companyId, contractId: contract.id, custLineId: payment.id, claimNumber: `V4-A-${key}`, title: `Archive claim fixture ${label}`, direction: 'out', amount: same ? 17.125 : 28.25 } });
    const item = await db.boqItem.create({ data: { companyId, contractId: contract.id, description: `Archive BOQ fixture ${label}, line A`, qty: 2, unit: 'm', unitPrice: same ? 7 : 5, amount: same ? 14 : 10 } });
    const subcontractor = await db.subcontractor.create({ data: { companyId, subCode: `V4-S-${key}`, name: `Archive trade fixture ${label}` } });
    const subContract = await db.subContract.create({ data: { companyId, subcontractorId: subcontractor.id, contractId: contract.id, amount: same ? 9.375 : 7.625 } });
    const subPayment = await db.subPaymentPlanItem.create({ data: { companyId, subContractId: subContract.id, title: `Archive trade payment ${label}`, dueDate: '', amount: same ? 9.375 : 7.625 } });
    await db.subContractItem.create({ data: { companyId, subContractId: subContract.id, boqItemId: item.id, qty: 2, unitPrice: same ? 1.5 : 2.0625, amount: same ? 3 : 4.125 } });
    await db.voucher.createMany({ data: [
      { companyId, contractId: contract.id, voucherNumber: `V4-R-${key}`, vtype: 'receipt', vdate: '2026-12-01', amount: same ? 4.125 : 5.375 },
      { companyId, subContractId: subContract.id, voucherNumber: `V4-P-${key}`, vtype: 'payment', vdate: '2026-12-02', amount: same ? 2.25 : 1.125 },
    ] });
    return { contract, payment, claim, item, subcontractor, subContract, subPayment };
  };
  const archive = await archiveFixture(companies[0].id, localContract.customerId, 'own');
  const outsideArchive = await archiveFixture(companies[1].id, outsideContract.customerId, 'outside');
  const archiveReadPaths = ({ contract, claim }) => [
    `/api/contracts/${contract.id}`, `/api/claims/${claim.id}`,
    `/api/contracts/${contract.id}/boq`, `/api/contracts/${contract.id}/pay-export`, `/api/contracts/${contract.id}/pay-export?format=xlsx`,
  ];
  const archiveDeniedPaths = fixture => [...archiveReadPaths(fixture), `/api/claims?contractId=${fixture.contract.id}`];
  const [archivePath, claimPath, boqPath, exportPath] = archiveReadPaths(archive);
  await expectStatus(call(archivePath, 'GET', token), 200);
  const claimRead = (await expectStatus(call(claimPath, 'GET', token), 200)).claim;
  assert.equal(claimRead.id, archive.claim.id);
  assert.equal(claimRead.amount, 17.125);
  assert.equal(claimRead.contract.id, archive.contract.id);
  const claimList = await expectStatus(call(`/api/claims?contractId=${archive.contract.id}`, 'GET', token), 200);
  assert.deepEqual(claimList.claims.map(row => [row.id, row.amount]), [[archive.claim.id, 17.125]]);
  assert.equal(claimList.totals.openAmount, 17.125);
  const noForeignClaims = await expectStatus(call(`/api/claims?contractId=${outsideArchive.contract.id}`, 'GET', token), 200);
  assert.deepEqual(noForeignClaims.claims, []);
  assert.equal(noForeignClaims.totals.count, 0);
  const boq = (await expectStatus(call(boqPath, 'GET', token), 200)).items;
  assert.deepEqual(boq.map(row => [row.id, row.contractId, row.qty, row.unitPrice, row.amount, row.subQty, row.subAmount]),
    [[archive.item.id, archive.contract.id, 2, 7, 14, 2, 3]]);
  const csv = await call(`${exportPath}?format=csv`, 'GET', token);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /^text\/csv(?:;|$)/);
  assert.match(csv.headers.get('content-disposition'), /^attachment;/);
  assert.equal(csv.headers.get('cache-control'), 'no-store');
  const csvText = await csv.text();
  const { default: ExcelJS } = await import('exceljs');
  const csvSheet = await new ExcelJS.Workbook().csv.read(Readable.from([csvText]), { map: value => value, parserOptions: { ignoreEmpty: true } });
  const csvRows = csvSheet.getSheetValues().filter(Array.isArray).map(row => row.slice(1));
  const planHeads = ['العنوان', 'الاستحقاق', 'المبلغ', 'المغطى', 'المتبقي', 'الحالة'];
  const boqHeads = ['الوصف', 'الكمية', 'الوحدة', 'سعر الوحدة', 'الإجمالي'];
  const clientLine = [archive.payment.title, archive.payment.dueDate, '18.125 د.ك', '4.125 د.ك', '14.000 د.ك'];
  const subLine = [archive.subPayment.title, archive.subPayment.dueDate, '9.375 د.ك', '2.250 د.ك', '7.125 د.ك'];
  const clientCsvTotal = ['الإجمالي', '', ...clientLine.slice(2), ''];
  const subCsvTotal = ['الإجمالي', '', ...subLine.slice(2), ''];
  const subTitle = `${archive.subcontractor.name} (${archive.subcontractor.subCode})`;
  assert.equal(csvRows.length, 12);
  assert.deepEqual(csvRows[0], [`دفعاتنا على العميل — ${archive.contract.contractNumber}`]);
  assert.deepEqual(csvRows[1], planHeads);
  assert.deepEqual(csvRows[2], [...clientLine, 'جزئي']);
  assert.deepEqual(csvRows[3], clientCsvTotal);
  assert.deepEqual(csvRows[4], [`${subTitle} · بنود: 1 · قيمة العقد 9.375 د.ك · نشط`]);
  assert.deepEqual(csvRows[5], planHeads);
  assert.deepEqual(csvRows[6], [...subLine, 'جزئي']);
  assert.deepEqual(csvRows[7], subCsvTotal);
  assert.deepEqual(csvRows[8], [`بنود ${subTitle}`]);
  assert.deepEqual(csvRows[9], boqHeads);
  assert.deepEqual(csvRows[10], [archive.item.description, '2', 'm', '1.500 د.ك', '3.000 د.ك']);
  assert.deepEqual(csvRows[11], ['إجمالي المقاولين', '', ...subLine.slice(2), '']);
  assert(!csvText.includes(outsideArchive.payment.title) && !csvText.includes(outsideArchive.subcontractor.name));
  const xlsx = await call(`${exportPath}?format=xlsx`, 'GET', token);
  assert.equal(xlsx.status, 200);
  assert.equal(xlsx.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.match(xlsx.headers.get('content-disposition'), /^attachment;/);
  assert.equal(xlsx.headers.get('cache-control'), 'no-store');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await xlsx.arrayBuffer()));
  const rowsOf = (sheet, count) => {
    assert.equal(sheet.columnCount, count);
    return Array.from({ length: sheet.rowCount }, (_, i) =>
      Array.from({ length: count }, (_, j) => sheet.getRow(i + 1).getCell(j + 1).value ?? ''));
  };
  const [clientSheet, subSheet, boqSheet, totalsSheet] = workbook.worksheets;
  assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), [
    `دفعات العميل ${archive.contract.contractNumber}`.slice(0, 28), `دفعات ${subTitle}`.slice(0, 28), `بنود ${subTitle}`.slice(0, 28), 'الإجماليات',
  ]);
  assert.deepEqual(rowsOf(clientSheet, 6), [planHeads, [...clientLine, 'جزئي'], ['الإجمالي', '', 18.125, 4.125, 14, '']]);
  assert.deepEqual(rowsOf(subSheet, 6), [planHeads, [...subLine, 'جزئي'], ['الإجمالي', '', 9.375, 2.25, 7.125, '']]);
  assert.deepEqual(rowsOf(boqSheet, 5), [boqHeads, [archive.item.description, 2, 'm', 1.5, 3]]);
  assert.deepEqual(rowsOf(totalsSheet, 4), [
    ['البيان', 'المبلغ', 'المغطى', 'المتبقي'], ['دفعاتنا على العميل', 18.125, 4.125, 14],
    [`${archive.subcontractor.name} (SB-${archive.subContract.id})`, 9.375, 2.25, 7.125], ['إجمالي المقاولين', 9.375, 2.25, 7.125],
  ]);
  assert(!JSON.stringify(workbook.worksheets.map(sheet => sheet.getSheetValues())).includes(outsideArchive.subcontractor.name));
  for (const path of archiveReadPaths(outsideArchive)) await expectStatus(call(path, 'GET', token), 404);
  await db.userPermission.create({ data: { userId: reviewer.id, permKey: 'screen_contracts', allowed: false } });
  for (const path of archiveDeniedPaths(archive)) await expectStatus(call(path, 'GET', reviewerToken), 403);
  await db.userPermission.delete({ where: { userId_permKey: { userId: reviewer.id, permKey: 'screen_contracts' } } });
  await expectStatus(call(archivePath, 'PATCH', token, { description: 'Archive must not change' }), 403);
  await expectStatus(call(`${archivePath}/forecast`, 'GET', token), 403);
  assert.equal((await db.contract.findUniqueOrThrow({ where: { id: archive.contract.id } })).description, '');
  await db.companyModule.update({ where: { companyId_code: { companyId: companies[0].id, code: 'contracting' } }, data: { status: 'active' } });
  await expectStatus(call(archivePath, 'GET', token), 200);
  await db.companyModule.update({ where: { companyId_code: { companyId: companies[0].id, code: 'contracting' } }, data: { status: 'disabled' } });
  await db.companyModule.delete({ where: { companyId_code: { companyId: companies[1].id, code: 'contracting' } } });
  for (const path of archiveDeniedPaths(outsideArchive)) await expectStatus(call(path, 'GET', otherToken), 403);
  await db.companyModule.create({ data: { companyId: companies[1].id, code: 'contracting', status: 'disabled' } });
  console.log('Contracting archive baseline passed: claims, BOQ, CSV/XLSX payment export, same-tenant and legacy gate, denied writes and never-enabled reads.');
  const olderOrder = await db.workOrder.create({ data: { companyId: companies[0].id, contractId: localContract.id, docNumber: 'V4-M-OLD', title: 'Older maintenance fixture', notes: 'Detail compatibility fixture' } });
  await db.workOrder.createMany({ data: Array.from({ length: 200 }, (_, index) => ({ companyId: companies[0].id, contractId: localContract.id, docNumber: `V4-M-NEW-${index}`, title: 'Recent maintenance fixture' })) });
  const outsideOrder = await db.workOrder.create({ data: { companyId: companies[1].id, contractId: outsideContract.id, docNumber: 'V4-M-OUTSIDE', title: 'Out-of-company fixture' } });
  const maintenanceOrdersPath = '/api/maintenance/orders';
  const orders = (await expectStatus(call(maintenanceOrdersPath, 'GET', token), 200)).orders;
  assert.equal(orders.length, 200);
  assert(!orders.some(row => row.id === olderOrder.id || row.id === outsideOrder.id));
  assert.deepEqual((await expectStatus(call(`${maintenanceOrdersPath}/${orders[0].id}`, 'GET', token), 200)).order, orders[0]);
  const oldOrderDetail = (await expectStatus(call(`${maintenanceOrdersPath}/${olderOrder.id}`, 'GET', token), 200)).order;
  assert.equal(oldOrderDetail.notes, 'Detail compatibility fixture');
  assert.equal(oldOrderDetail.contractId, localContract.id);
  const notFound = await expectStatus(call(`${maintenanceOrdersPath}/${outsideOrder.id}`, 'GET', token), 404);
  assert.deepEqual(await expectStatus(call(`${maintenanceOrdersPath}/2147483647`, 'GET', token), 404), notFound);
  await expectStatus(call(`${maintenanceOrdersPath}/${olderOrder.id}`, 'GET', null), 401);
  await db.userPermission.update({ where: { userId_permKey: { userId: reviewer.id, permKey: 'screen_maintenance' } }, data: { allowed: false } });
  await expectStatus(call(`${maintenanceOrdersPath}/${olderOrder.id}`, 'GET', reviewerToken), 403);
  await db.companyModule.update({ where: { companyId_code: { companyId: companies[0].id, code: 'maintenance' } }, data: { status: 'disabled' } });
  await expectStatus(call(`${maintenanceOrdersPath}/${olderOrder.id}`, 'GET', token), 403);
  await db.companyModule.update({ where: { companyId_code: { companyId: companies[0].id, code: 'maintenance' } }, data: { status: 'active' } });
  const demotions = await Promise.all([
    call(`/api/users/${raceFirst.id}`, 'PATCH', raceFirstToken, { role: 'secretary' }),
    call(`/api/users/${raceSecond.id}`, 'PATCH', raceSecondToken, { role: 'secretary' }),
  ]);
  assert.deepEqual(demotions.map(x => x.status).sort(), [200, 409]);
  assert.equal(await db.user.count({ where: { companyId: companies[2].id, role: 'admin', active: true } }), 1);
  if (process.env.PERMISSIONS_V4_LOCAL_CRM_PILOT === '1') {
    const participant = await create('pilot_crm_participant', 'crm_read_pilot_local', 0);
    const listPath = '/api/opportunities';
    const summaryPath = `${listPath}/summary`;
    const detailPath = id => `${listPath}/${id}`;
    let pilotToken = await login(participant);
    await expectStatus(call(listPath, 'GET', pilotToken), 403);
    await expectStatus(call(summaryPath, 'GET', pilotToken), 403);
    await expectStatus(call(`/api/users/${participant.id}`, 'PATCH', token, { role: 'secretary' }), 404);
    const version = await db.permissionPilotRole.findUniqueOrThrow({ where: { companyId_id: { companyId: companies[0].id, id: roleId } } });
    await db.permissionPilotCrmAccount.create({ data: { userId: participant.id, companyId: companies[0].id, roleId, revision: version.revision } });
    const [own, peer, foreign, closed] = await Promise.all([
      db.opportunity.create({ data: { companyId: companies[0].id, createdBy: participant.id, opportunityNumber: 'V4-OWN', name: 'Own CRM opportunity', expectedAmount: 123, notes: 'Private note fixture' } }),
      db.opportunity.create({ data: { companyId: companies[0].id, createdBy: admin.id, opportunityNumber: 'V4-PEER', name: 'Peer CRM opportunity', stage: 'مفقودة', expectedAmount: 456 } }),
      db.opportunity.create({ data: { companyId: companies[1].id, createdBy: participant.id, opportunityNumber: 'V4-FOREIGN', name: 'Foreign CRM opportunity', stage: 'عُرض عليها', expectedAmount: 789 } }),
      db.opportunity.create({ data: { companyId: companies[0].id, createdBy: participant.id, opportunityNumber: 'V4-CLOSED', name: 'Closed own CRM opportunity', stage: 'مقبولة', expectedAmount: 999 } }),
    ]);
    const ownCounts = { byStage: { 'جديدة': 1, 'مؤهَّلة': 0, 'عُرض عليها': 0, 'مقبولة': 1, 'مفقودة': 0 }, closedCount: 1, wonCount: 1, lostCount: 0, conversionRate: 1 };
    const ownIds = [own.id, closed.id].sort();
    await expectStatus(call(summaryPath, 'GET', null), 401);
    await expectStatus(call(detailPath(own.id), 'GET', null), 401);
    await expectStatus(call('/api/auth/me', 'GET', pilotToken), 200);
    const listResponse = await call(listPath, 'GET', pilotToken);
    assert.equal(listResponse.headers.get('cache-control'), 'private, no-store');
    const list = await expectStatus(listResponse, 200);
    assert.deepEqual(list.opportunities.map(row => row.id).sort(), ownIds);
    assert.equal(list.pilot.amountVisible, false);
    assert.equal(Object.hasOwn(list.opportunities[0], 'expectedAmount'), false);
    assert.equal(Object.hasOwn(list.opportunities[0], 'quotation'), false);
    assert.equal(Object.hasOwn(list.opportunities[0], 'notes'), false);
    assert.equal(Object.hasOwn(list.opportunities[0], 'lostReason'), false);
    assert.deepEqual((await expectStatus(call(`${listPath}?q=Private`, 'GET', pilotToken), 200)).opportunities, []);
    assert.deepEqual((await expectStatus(call(`${listPath}?q=Peer`, 'GET', pilotToken), 200)).opportunities, []);
    assert.deepEqual((await expectStatus(call(`${listPath}?q=Foreign`, 'GET', pilotToken), 200)).opportunities, []);
    const scopedSummary = await call(`${summaryPath}?companyId=${companies[1].id}&createdBy=${admin.id}`, 'GET', pilotToken);
    assert.equal(scopedSummary.headers.get('cache-control'), 'private, no-store');
    const summaryWithoutAmount = { summary: ownCounts, pilot: { readOnly: true, scope: 'own', amountVisible: false } };
    assert.deepEqual(await expectStatus(scopedSummary, 200), summaryWithoutAmount);
    const ownDetailResponse = await call(`${detailPath(own.id)}?companyId=${companies[1].id}&createdBy=${admin.id}`, 'GET', pilotToken);
    assert.equal(ownDetailResponse.headers.get('cache-control'), 'private, no-store');
    const ownDetail = await expectStatus(ownDetailResponse, 200);
    assert.deepEqual(ownDetail, { opportunity: list.opportunities.find(row => row.id === own.id), pilot: list.pilot });
    assert.deepEqual(Object.keys(ownDetail.opportunity).sort(), ['createdAt', 'expectedCloseDate', 'id', 'name', 'opportunityNumber', 'source', 'stage']);
    const missingDetail = await expectStatus(call(detailPath(2147483647), 'GET', pilotToken), 404);
    for (const id of [peer.id, foreign.id]) assert.deepEqual(await expectStatus(call(detailPath(id), 'GET', pilotToken), 404), missingDetail);
    await expectStatus(call(detailPath(2147483648), 'GET', pilotToken), 400);
    for (const search of ['Own', 'No matching opportunity']) {
      const filtered = await expectStatus(call(`${listPath}?q=${encodeURIComponent(search)}`, 'GET', pilotToken), 200);
      assert.deepEqual(filtered.opportunities.map(row => row.id), search === 'Own' ? [own.id] : []);
      assert.deepEqual(await expectStatus(call(`${summaryPath}?q=${encodeURIComponent(search)}`, 'GET', pilotToken), 200), summaryWithoutAmount);
    }
    // On this dedicated disposable database, an SQL reference to the hidden column
    // would now fail even if the API stripped its value from JSON afterward.
    await db.$executeRaw`ALTER TABLE opportunities RENAME COLUMN expected_amount TO expected_amount_fixture_hidden`;
    try {
      assert.deepEqual(await expectStatus(call(summaryPath, 'GET', pilotToken), 200), summaryWithoutAmount);
      const deniedList = await expectStatus(call(listPath, 'GET', pilotToken), 200);
      assert.deepEqual(deniedList.opportunities.map(row => row.id).sort(), ownIds);
      assert(deniedList.opportunities.every(row => !Object.hasOwn(row, 'expectedAmount')));
      assert.deepEqual(await expectStatus(call(detailPath(own.id), 'GET', pilotToken), 200), ownDetail);
    } finally {
      await db.$executeRaw`ALTER TABLE opportunities RENAME COLUMN expected_amount_fixture_hidden TO expected_amount`;
    }
    for (const [path, method] of [[`${listPath}/${own.id}`, 'DELETE'], [`${listPath}/${own.id}/quotation`, 'POST'], [listPath, 'POST'], [`${listPath}/${own.id}`, 'PATCH'], ['/api/reports/leads', 'GET'], ['/api/reports/export', 'POST'], ['/api/quotes', 'GET'], ['/api/quotes', 'POST'], ['/api/search?q=Own', 'GET'], ['/api/backup', 'GET']]) {
      await expectStatus(call(path, method, pilotToken, method === 'GET' ? undefined : path === '/api/reports/export' ? { report: 'leads' } : { name: 'Dummy change' }), 403);
    }
    const fieldRole = { name: 'Local coordinator with amount', grants: [...role.grants, { ...role.grants[0], field: 'expectedAmount' }] };
    const savedFieldRole = (await expectStatus(save(fieldRole, await preview(fieldRole)), 200)).role;
    await db.permissionPilotCrmAccount.update({ where: { companyId_userId: { companyId: companies[0].id, userId: participant.id } }, data: { roleId: savedFieldRole.id, revision: 1 } });
    const fieldList = await expectStatus(call(listPath, 'GET', pilotToken), 200);
    assert.deepEqual(fieldList.opportunities.map(row => row.id).sort(), ownIds);
    assert.equal(Number(fieldList.opportunities.find(row => row.id === own.id).expectedAmount), 123);
    assert.deepEqual(await expectStatus(call(detailPath(own.id), 'GET', pilotToken), 200), { opportunity: fieldList.opportunities.find(row => row.id === own.id), pilot: fieldList.pilot });
    assert.deepEqual(await expectStatus(call(summaryPath, 'GET', pilotToken), 200), { summary: { ...ownCounts, openExpected: 123 }, pilot: { readOnly: true, scope: 'own', amountVisible: true } });
    const companyWithOwnField = { name: 'Company reader with own amount', grants: [{ ...role.grants[0], scope: 'company' }, { ...role.grants[0], field: 'expectedAmount' }] };
    const companyFieldRole = (await expectStatus(save(companyWithOwnField, await preview(companyWithOwnField)), 200)).role;
    const bindingKey = { companyId_userId: { companyId: companies[0].id, userId: participant.id } };
    await db.permissionPilotCrmAccount.update({ where: bindingKey, data: { roleId: companyFieldRole.id, revision: 1 } });
    const companyCounts = { ...ownCounts, byStage: { ...ownCounts.byStage, 'مفقودة': 1 }, closedCount: 2, lostCount: 1, conversionRate: 0.5 };
    assert.deepEqual(await expectStatus(call(summaryPath, 'GET', pilotToken), 200), { summary: companyCounts, pilot: { readOnly: true, scope: 'company', amountVisible: false } });
    const companyPeerDetail = await expectStatus(call(detailPath(peer.id), 'GET', pilotToken), 200);
    assert.equal(companyPeerDetail.opportunity.id, peer.id);
    assert.equal(Object.hasOwn(companyPeerDetail.opportunity, 'expectedAmount'), false);
    assert.equal(Object.hasOwn((await expectStatus(call(detailPath(own.id), 'GET', pilotToken), 200)).opportunity, 'expectedAmount'), false);
    await expectStatus(call(detailPath(foreign.id), 'GET', pilotToken), 404);
    await db.permissionPilotCrmAccount.update({ where: bindingKey, data: { roleId: savedFieldRole.id, revision: 1 } });
    await db.companyModule.update({ where: { companyId_code: { companyId: companies[0].id, code: 'crm' } }, data: { status: 'disabled' } });
    await expectStatus(call(listPath, 'GET', pilotToken), 403);
    await expectStatus(call(summaryPath, 'GET', pilotToken), 403);
    await expectStatus(call(detailPath(own.id), 'GET', pilotToken), 403);
    await db.companyModule.update({ where: { companyId_code: { companyId: companies[0].id, code: 'crm' } }, data: { status: 'active' } });
    await db.userPermission.create({ data: { userId: participant.id, permKey: 'screen_opportunities', allowed: false } });
    await expectStatus(call(listPath, 'GET', pilotToken), 403);
    await expectStatus(call(summaryPath, 'GET', pilotToken), 403);
    await expectStatus(call(detailPath(own.id), 'GET', pilotToken), 403);
    await db.userPermission.delete({ where: { userId_permKey: { userId: participant.id, permKey: 'screen_opportunities' } } });
    const lifecycle = '/api/permissions-v4/crm-pilot';
    const selection = (action, expectedVersion) => ({ targetId: participant.id, action, expectedVersion });
    const previewTransition = (draft, auth = token) => expectStatus(call(lifecycle, 'POST', auth, draft), 200);
    const applyTransition = (draft, check, auth = token) => call(lifecycle, 'PUT', auth, { selection: draft, previewToken: check.token });
    await expectStatus(call(lifecycle, 'GET', reviewerToken), 403);
    await expectStatus(call(lifecycle, 'GET', null), 401);
    await expectStatus(call(lifecycle, 'POST', otherToken, selection('suspend', 0)), 404);
    await expectStatus(call(lifecycle, 'POST', token, selection('enroll', 0)), 400);
    const overview = await expectStatus(call(lifecycle, 'GET', token), 200);
    assert.equal(overview.members.find(row => row.id === participant.id).state, 'active');
    assert.equal((await expectStatus(call(lifecycle, 'GET', otherToken), 200)).members.length, 0);
    const suspend = selection('suspend', 0);
    const suspendPreview = await previewTransition(suspend);
    assert.equal(suspendPreview.before, 'active'); assert.equal(suspendPreview.after, 'suspended');
    // The preview changes nothing; mismatched confirmation changes nothing either.
    await expectStatus(call(listPath, 'GET', pilotToken), 200);
    await expectStatus(applyTransition(selection('revoke', 0), suspendPreview), 409);
    const suspendResponses = await Promise.all([applyTransition(suspend, suspendPreview), applyTransition(suspend, suspendPreview)]);
    assert.deepEqual(suspendResponses.map(res => res.status).sort(), [200, 409]);
    await expectStatus(call(listPath, 'GET', pilotToken), 401);
    await expectStatus(call(summaryPath, 'GET', pilotToken), 401);
    await expectStatus(call(detailPath(own.id), 'GET', pilotToken), 401);
    assert.equal(await db.permissionPilotCrmAccount.count({ where: { userId: participant.id, companyId: companies[0].id } }), 1);
    await expectStatus(call('/api/auth/login', 'POST', null, { username: participant.username, password }), 401);
    const reactivate = selection('reactivate', 1);
    // Queue the real module writer ahead of a signed reactivation behind the same
    // company lock. A writer waking second must read the newly disabled gate.
    const developer = await db.user.create({ data: { username: `pilot_module_developer_${key}`, role: 'developer', salt, passwordHash } });
    const developerToken = await login(developer);
    const seededResult = await expectStatus(call('/api/companies', 'POST', developerToken, { name: `Pilot module seed ${key}`, modules: ['crm'], adminUsername: `seeded_admin_${key}`, adminPassword: password, planCode: 'trial' }), 201);
    const seeded = seededResult.company;
    assert.equal(seededResult.subscriptionCreated, true);
    assert.equal((await db.companyModule.findUniqueOrThrow({ where: { companyId_code: { companyId: seeded.id, code: 'crm' } } })).status, 'active');
    assert.equal(await db.division.count({ where: { companyId: seeded.id, moduleCode: 'crm' } }), 1);
    assert.equal(await db.user.count({ where: { companyId: seeded.id, role: 'admin', username: `seeded_admin_${key}` } }), 1);
    const assertCompanyAudits = async (company, actor) => {
      const subscription = await db.subscription.findUniqueOrThrow({ where: { companyId: company.id }, include: { plan: true } });
      assert.equal(subscription.status, 'trial');
      assert.deepEqual(await db.auditLog.findMany({
        where: { OR: [
          { entityType: 'company', entityId: company.id },
          { entityType: 'subscription', entityId: subscription.id },
        ] }, orderBy: { id: 'asc' },
        select: { entityType: true, entityId: true, entityName: true, action: true, newStatus: true, username: true },
      }), [
        { entityType: 'company', entityId: company.id, entityName: company.name, action: 'إنشاء', newStatus: '', username: actor.username },
        { entityType: 'subscription', entityId: subscription.id, entityName: company.name, action: 'اشتراك', newStatus: `${subscription.plan.name}/trial`, username: actor.username },
      ]);
    };
    await assertCompanyAudits(seeded, developer);
    assert((await db.account.count({ where: { companyId: seeded.id } })) > 0);
    const companyArtifactCounts = () => Promise.all([
      db.company.count(), db.user.count(), db.subscription.count(), db.companyModule.count(), db.division.count(), db.account.count(), db.paymentMethod.count(), db.workflowStage.count(), db.contractType.count(), db.typePaymentTemplate.count(), db.postingRule.count(), db.auditLog.count(),
    ]);
    const invalidPlanBaseline = await companyArtifactCounts();
    await expectStatus(call('/api/companies', 'POST', developerToken, { name: `Invalid plan fixture ${key}`, modules: ['crm'], adminUsername: `invalid_plan_admin_${key}`, adminPassword: password, planCode: `missing_${key}` }), 400);
    assert.deepEqual(await companyArtifactCounts(), invalidPlanBaseline);
    const moduleFailDev = await db.user.create({ data: { username: `pilot_module_fail_${key}`, role: 'developer', salt, passwordHash } });
    const moduleFailToken = await login(moduleFailDev);
    const moduleFailDraft = { name: `Atomic company retry ${key}`, modules: ['maintenance', 'crm'], adminUsername: `retried_admin_${key}`, adminPassword: password, planCode: 'trial' };
    const failBaseline = await companyArtifactCounts();
    await db.$executeRaw`ALTER TABLE company_modules ADD CONSTRAINT local_company_module_failure_fixture CHECK (code <> 'crm' OR left(enabled_by, 18) <> 'pilot_module_fail_') NOT VALID`;
    try {
      await expectStatus(call('/api/companies', 'POST', moduleFailToken, moduleFailDraft), 500);
      assert.deepEqual(await companyArtifactCounts(), failBaseline);
      assert.equal(await db.company.count({ where: { name: moduleFailDraft.name } }), 0);
      assert.equal(await db.user.count({ where: { username: moduleFailDraft.adminUsername } }), 0);
    } finally {
      await db.$executeRaw`ALTER TABLE company_modules DROP CONSTRAINT local_company_module_failure_fixture`;
    }
    const retried = (await expectStatus(call('/api/companies', 'POST', moduleFailToken, moduleFailDraft), 201)).company;
    assert.equal(await db.companyModule.count({ where: { companyId: retried.id, code: { in: ['maintenance', 'crm'] }, status: 'active' } }), 2);
    assert.equal(await db.division.count({ where: { companyId: retried.id, moduleCode: { in: ['maintenance', 'crm'] } } }), 2);
    await assertCompanyAudits(retried, moduleFailDev);
    // Fail only the final audit insert, after the subscription and first audit were written.
    const auditFailDraft = { name: `Late audit rollback ${key}`, modules: ['crm'], adminUsername: `audit_retry_admin_${key}`, adminPassword: password, planCode: 'trial' };
    const auditFailBaseline = await companyArtifactCounts();
    await db.$transaction(async tx => {
      await tx.$executeRaw`CREATE SEQUENCE local_company_subscription_audit_hits`;
      await tx.$executeRaw`CREATE FUNCTION local_company_subscription_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $fixture$
        BEGIN
          -- Mark the branch only if the subscription and the first audit are both visible in this transaction.
          IF EXISTS (
            SELECT 1 FROM subscriptions AS s
            JOIN audit_log AS a ON a.entity_type = 'company' AND a.entity_id = s.company_id
            WHERE s.id = NEW.entity_id AND a.entity_name = NEW.entity_name AND a.username = NEW.username
          ) THEN
            PERFORM nextval('local_company_subscription_audit_hits');
          END IF;
          RAISE check_violation USING MESSAGE = 'disposable fixture rejected the final subscription audit';
        END;
      $fixture$`;
      await tx.$executeRaw`CREATE TRIGGER local_company_subscription_audit_failure_fixture BEFORE INSERT ON audit_log
        FOR EACH ROW WHEN (NEW.entity_type = 'subscription' AND left(NEW.entity_name, 20) = 'Late audit rollback ')
        EXECUTE FUNCTION local_company_subscription_audit_fail()`;
    });
    try {
      await expectStatus(call('/api/companies', 'POST', developerToken, auditFailDraft), 500);
      // Postgres sequence increments survive a transaction rollback. An earlier 500 cannot pass this check.
      const [hits] = await db.$queryRaw`SELECT last_value::int AS count, is_called AS called FROM local_company_subscription_audit_hits`;
      assert.deepEqual(hits, { count: 1, called: true });
      assert.deepEqual(await companyArtifactCounts(), auditFailBaseline);
      assert.equal(await db.company.count({ where: { name: auditFailDraft.name } }), 0);
      assert.equal(await db.user.count({ where: { username: auditFailDraft.adminUsername } }), 0);
      assert.equal(await db.auditLog.count({ where: { entityName: auditFailDraft.name } }), 0);
    } finally {
      await db.$transaction(async tx => {
        await tx.$executeRaw`DROP TRIGGER local_company_subscription_audit_failure_fixture ON audit_log`;
        await tx.$executeRaw`DROP FUNCTION local_company_subscription_audit_fail()`;
        await tx.$executeRaw`DROP SEQUENCE local_company_subscription_audit_hits`;
      });
    }
    const auditRetried = (await expectStatus(call('/api/companies', 'POST', developerToken, auditFailDraft), 201)).company;
    await assertCompanyAudits(auditRetried, developer);
    console.log('Manual company provisioning passed: invalid plan, forced module and final audit rollback, retry, and both audit records.');
    const modulePath = `/api/dev/companies/${companies[0].id}/modules`;
    await expectStatus(call(modulePath, 'POST', developerToken, { code: 'not-a-module', enable: false }), 400);
    const pendingPreview = await previewTransition(reactivate);
    let release, acquired;
    const held = new Promise(resolve => { acquired = resolve; });
    const released = new Promise(resolve => { release = resolve; });
    const holder = db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM companies WHERE id = ${companies[0].id} FOR UPDATE`;
      acquired();
      await released;
    }, { timeout: 10000 });
    const waitForQueued = async (wanted) => {
      for (let i = 0; i < 90; i++) {
        const [row] = await db.$queryRaw`SELECT COUNT(*)::int AS count FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%is_active AS active FROM companies%FOR UPDATE%'`;
        if (row.count >= wanted) return;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      throw new Error(`Expected ${wanted} company writers queued behind the disposable fixture lock`);
    };
    const queuedWriters = [];
    let barrierError;
    try {
      await Promise.race([held, holder.then(() => { throw new Error('The test lock ended before both writes queued'); })]);
      queuedWriters.push(call(modulePath, 'POST', developerToken, { code: 'crm', enable: false }));
      await waitForQueued(1);
      queuedWriters.push(applyTransition(reactivate, pendingPreview));
      await waitForQueued(2);
    } catch (error) { barrierError = error; }
    finally { release(); await holder; }
    if (barrierError) { await Promise.allSettled(queuedWriters); throw barrierError; }
    await expectStatus(queuedWriters[0], 200);
    assert.equal((await expectStatus(queuedWriters[1], 409)).code, 'MEMBERSHIP_TRANSITION_UNAVAILABLE');
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: participant.id } })).active, false);
    assert.equal(await db.permissionPilotMembershipAudit.count({ where: { companyId: companies[0].id } }), 1);
    await expectStatus(call(lifecycle, 'POST', token, reactivate), 409);
    await expectStatus(call(modulePath, 'POST', developerToken, { code: 'crm', enable: true }), 200);
    const reactivated = await expectStatus(applyTransition(reactivate, await previewTransition(reactivate)), 200);
    assert.equal(reactivated.state, 'active');
    await expectStatus(call(listPath, 'GET', pilotToken), 401);
    await expectStatus(call(summaryPath, 'GET', pilotToken), 401);
    await expectStatus(call(detailPath(own.id), 'GET', pilotToken), 401);
    pilotToken = await login(participant);
    await expectStatus(call(listPath, 'GET', pilotToken), 200);
    await expectStatus(call(modulePath, 'POST', developerToken, { code: 'crm', enable: false }), 200);
    const activeWithDisabledModule = await db.user.findUniqueOrThrow({ where: { id: participant.id }, select: { active: true, tokenVersion: true } });
    assert.deepEqual(activeWithDisabledModule, { active: true, tokenVersion: 2 });
    await expectStatus(call(listPath, 'GET', pilotToken), 403);
    await expectStatus(call(summaryPath, 'GET', pilotToken), 403);
    await expectStatus(call(detailPath(own.id), 'GET', pilotToken), 403);
    await expectStatus(call(modulePath, 'POST', developerToken, { code: 'crm', enable: true }), 200);
    await expectStatus(call(listPath, 'GET', pilotToken), 200);
    const revoke = selection('revoke', 2);
    const revoked = await expectStatus(applyTransition(revoke, await previewTransition(revoke)), 200);
    assert.equal(revoked.state, 'revoked');
    assert.equal(await db.permissionPilotCrmAccount.count({ where: { userId: participant.id, companyId: companies[0].id } }), 0);
    await expectStatus(call(listPath, 'GET', pilotToken), 401);
    await expectStatus(call(summaryPath, 'GET', pilotToken), 401);
    await expectStatus(call(detailPath(own.id), 'GET', pilotToken), 401);
    await expectStatus(call('/api/auth/login', 'POST', null, { username: participant.username, password }), 401);
    await expectStatus(call(lifecycle, 'POST', token, selection('reactivate', 3)), 409);
    const after = await expectStatus(call(lifecycle, 'GET', token), 200);
    assert.equal(after.members.find(row => row.id === participant.id).state, 'revoked');
    assert.equal(after.members.find(row => row.id === participant.id).version, 3);
    assert.deepEqual(after.audit.map(event => event.action), ['revoke', 'reactivate', 'suspend']);
    assert(after.audit.every(event => event.actorName === admin.username && event.targetName === participant.username));
    // Make the DB reject only the fixture's audit row, after the revoke has
    // attempted the binding delete and session invalidation. All must roll back.
    const rollbackActor = await create('pilot_rollback', 'crm_read_pilot_local', 0);
    await db.permissionPilotCrmAccount.create({ data: { userId: rollbackActor.id, companyId: companies[0].id, roleId, revision: version.revision } });
    const rollbackToken = await login(rollbackActor);
    const rollbackChange = { targetId: rollbackActor.id, action: 'revoke', expectedVersion: 0 };
    const rollbackPreview = await previewTransition(rollbackChange);
    const rollbackBindingBefore = await db.permissionPilotCrmAccount.findUniqueOrThrow({ where: { companyId_userId: { companyId: companies[0].id, userId: rollbackActor.id } }, select: { roleId: true, revision: true } });
    const rollbackCompanyAuditCount = await db.permissionPilotMembershipAudit.count({ where: { companyId: companies[0].id } });
    await db.$executeRaw`ALTER TABLE permission_crm_pilot_membership_audit ADD CONSTRAINT local_audit_failure_fixture CHECK (left(target_name, 15) <> 'pilot_rollback_')`;
    try {
      await expectStatus(applyTransition(rollbackChange, rollbackPreview), 500);
      const unchanged = await db.user.findUniqueOrThrow({ where: { id: rollbackActor.id }, select: { active: true, tokenVersion: true } });
      assert.deepEqual(unchanged, { active: true, tokenVersion: 0 });
      const rollbackBindingAfter = await db.permissionPilotCrmAccount.findUniqueOrThrow({ where: { companyId_userId: { companyId: companies[0].id, userId: rollbackActor.id } }, select: { roleId: true, revision: true } });
      assert.deepEqual(rollbackBindingAfter, rollbackBindingBefore);
      assert.equal(await db.permissionPilotMembershipAudit.count({ where: { companyId: companies[0].id } }), rollbackCompanyAuditCount);
      assert.equal(await db.permissionPilotMembershipAudit.count({ where: { companyId: companies[0].id, targetId: rollbackActor.id } }), 0);
      await expectStatus(call(listPath, 'GET', rollbackToken), 200);
    } finally {
      await db.$executeRaw`ALTER TABLE permission_crm_pilot_membership_audit DROP CONSTRAINT local_audit_failure_fixture`;
    }
    // A missing enrollment also stays closed if removed outside the UI; this is a separate fixture.
    const removed = await create('pilot_crm_out_of_band', 'crm_read_pilot_local', 0);
    await db.permissionPilotCrmAccount.create({ data: { userId: removed.id, companyId: companies[0].id, roleId, revision: version.revision } });
    const removedToken = await login(removed);
    await expectStatus(call(listPath, 'GET', removedToken), 200);
    await db.permissionPilotCrmAccount.delete({ where: { companyId_userId: { companyId: companies[0].id, userId: removed.id } } });
    await expectStatus(call(listPath, 'GET', removedToken), 403);
    await expectStatus(call(summaryPath, 'GET', removedToken), 403);
    await expectStatus(call(detailPath(own.id), 'GET', removedToken), 403);
    await expectStatus(call('/api/search?q=Own', 'GET', removedToken), 403);
    const legacy = await expectStatus(call(listPath, 'GET', token), 200);
    assert.equal(legacy.pilot, undefined);
    assert.equal(legacy.opportunities.find(row => row.id === own.id).notes, 'Private note fixture');
    assert.deepEqual(legacy.opportunities.map(row => row.id).sort(), [own.id, peer.id, closed.id].sort());
    assert.deepEqual(await expectStatus(call(summaryPath, 'GET', token), 200), { summary: { ...companyCounts, openExpected: 123 } });
    const legacyDetail = await expectStatus(call(detailPath(own.id), 'GET', token), 200);
    assert.equal(legacyDetail.pilot, undefined);
    assert.equal(legacyDetail.opportunity.notes, 'Private note fixture');
    console.log('Local CRM pilot passed: scoped list and counts, independent amount projection, legacy denial, scoped detail, no writes or reports/exports, and authorized, audited lifecycle transitions without fallback.');
  } else {
    const participant = await create('pilot_crm_disabled', 'crm_read_pilot_local', 0);
    await expectStatus(call('/api/auth/login', 'POST', null, { username: participant.username, password }), 403);
    await expectStatus(call('/api/permissions-v4/crm-pilot', 'GET', token), 404);
  }
  console.log('Local integration passed: tenant and read/write limits, stale preview, isolated version/audit, server comparison, and concurrent last-admin protection.');
} finally {
  await db.$disconnect();
}
