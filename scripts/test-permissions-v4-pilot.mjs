import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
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
  const [token, otherToken, reviewerToken, raceFirstToken, raceSecondToken] = await Promise.all([admin, other, reviewer, raceFirst, raceSecond].map(login));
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
  const demotions = await Promise.all([
    call(`/api/users/${raceFirst.id}`, 'PATCH', raceFirstToken, { role: 'secretary' }),
    call(`/api/users/${raceSecond.id}`, 'PATCH', raceSecondToken, { role: 'secretary' }),
  ]);
  assert.deepEqual(demotions.map(x => x.status).sort(), [200, 409]);
  assert.equal(await db.user.count({ where: { companyId: companies[2].id, role: 'admin', active: true } }), 1);
  if (process.env.PERMISSIONS_V4_LOCAL_CRM_PILOT === '1') {
    const participant = await create('pilot_crm_participant', 'crm_read_pilot_local', 0);
    let pilotToken = await login(participant);
    await expectStatus(call('/api/opportunities', 'GET', pilotToken), 403);
    await expectStatus(call(`/api/users/${participant.id}`, 'PATCH', token, { role: 'secretary' }), 404);
    const version = await db.permissionPilotRole.findUniqueOrThrow({ where: { companyId_id: { companyId: companies[0].id, id: roleId } } });
    await db.permissionPilotCrmAccount.create({ data: { userId: participant.id, companyId: companies[0].id, roleId, revision: version.revision } });
    const [own, peer, foreign] = await Promise.all([
      db.opportunity.create({ data: { companyId: companies[0].id, createdBy: participant.id, opportunityNumber: 'V4-OWN', name: 'Own CRM opportunity', expectedAmount: 123, notes: 'Private note fixture' } }),
      db.opportunity.create({ data: { companyId: companies[0].id, createdBy: admin.id, opportunityNumber: 'V4-PEER', name: 'Peer CRM opportunity', expectedAmount: 456 } }),
      db.opportunity.create({ data: { companyId: companies[1].id, createdBy: participant.id, opportunityNumber: 'V4-FOREIGN', name: 'Foreign CRM opportunity', expectedAmount: 789 } }),
    ]);
    const listPath = '/api/opportunities';
    await expectStatus(call('/api/auth/me', 'GET', pilotToken), 200);
    const listResponse = await call(listPath, 'GET', pilotToken);
    assert.equal(listResponse.headers.get('cache-control'), 'private, no-store');
    const list = await expectStatus(listResponse, 200);
    assert.deepEqual(list.opportunities.map(row => row.id), [own.id]);
    assert.equal(list.pilot.amountVisible, false);
    assert.equal(Object.hasOwn(list.opportunities[0], 'expectedAmount'), false);
    assert.equal(Object.hasOwn(list.opportunities[0], 'quotation'), false);
    assert.equal(Object.hasOwn(list.opportunities[0], 'notes'), false);
    assert.equal(Object.hasOwn(list.opportunities[0], 'lostReason'), false);
    assert.deepEqual((await expectStatus(call(`${listPath}?q=Private`, 'GET', pilotToken), 200)).opportunities, []);
    assert.deepEqual((await expectStatus(call(`${listPath}?q=Peer`, 'GET', pilotToken), 200)).opportunities, []);
    assert.deepEqual((await expectStatus(call(`${listPath}?q=Foreign`, 'GET', pilotToken), 200)).opportunities, []);
    for (const [path, method] of [[`${listPath}/summary`, 'GET'], [`${listPath}/${peer.id}`, 'GET'], [`${listPath}/${foreign.id}`, 'GET'], [`${listPath}/${own.id}/quotation`, 'POST'], [listPath, 'POST'], [`${listPath}/${own.id}`, 'PATCH'], ['/api/reports/leads', 'GET'], ['/api/reports/export', 'POST'], ['/api/quotes', 'GET'], ['/api/quotes', 'POST'], ['/api/search?q=Own', 'GET'], ['/api/backup', 'GET']]) {
      await expectStatus(call(path, method, pilotToken, method === 'GET' ? undefined : path === '/api/reports/export' ? { report: 'leads' } : { name: 'Dummy change' }), 403);
    }
    const fieldRole = { name: 'Local coordinator with amount', grants: [...role.grants, { ...role.grants[0], field: 'expectedAmount' }] };
    const savedFieldRole = (await expectStatus(save(fieldRole, await preview(fieldRole)), 200)).role;
    await db.permissionPilotCrmAccount.update({ where: { companyId_userId: { companyId: companies[0].id, userId: participant.id } }, data: { roleId: savedFieldRole.id, revision: 1 } });
    const fieldList = await expectStatus(call(listPath, 'GET', pilotToken), 200);
    assert.deepEqual(fieldList.opportunities.map(row => row.id), [own.id]);
    assert.equal(Number(fieldList.opportunities[0].expectedAmount), 123);
    await db.companyModule.update({ where: { companyId_code: { companyId: companies[0].id, code: 'crm' } }, data: { status: 'disabled' } });
    await expectStatus(call(listPath, 'GET', pilotToken), 403);
    await db.companyModule.update({ where: { companyId_code: { companyId: companies[0].id, code: 'crm' } }, data: { status: 'active' } });
    await db.userPermission.create({ data: { userId: participant.id, permKey: 'screen_opportunities', allowed: false } });
    await expectStatus(call(listPath, 'GET', pilotToken), 403);
    await db.userPermission.delete({ where: { userId_permKey: { userId: participant.id, permKey: 'screen_opportunities' } } });
    await db.user.update({ where: { id: participant.id }, data: { active: false, tokenVersion: { increment: 1 } } });
    await expectStatus(call(listPath, 'GET', pilotToken), 401);
    await db.user.update({ where: { id: participant.id }, data: { active: true } });
    await expectStatus(call(listPath, 'GET', pilotToken), 401);
    pilotToken = await login(participant);
    await expectStatus(call(listPath, 'GET', pilotToken), 200);
    await db.permissionPilotCrmAccount.delete({ where: { companyId_userId: { companyId: companies[0].id, userId: participant.id } } });
    await expectStatus(call(listPath, 'GET', pilotToken), 403);
    await expectStatus(call('/api/search?q=Own', 'GET', pilotToken), 403);
    const legacy = await expectStatus(call(listPath, 'GET', token), 200);
    assert.equal(legacy.pilot, undefined);
    assert.equal(legacy.opportunities.find(row => row.id === own.id).notes, 'Private note fixture');
    assert.deepEqual(legacy.opportunities.map(row => row.id).sort(), [own.id, peer.id].sort());
    console.log('Local CRM pilot passed: own rows only, independent amount projection, legacy denial, no writes/detail or reports/exports, and no fallback after suspension or revocation.');
  } else {
    const participant = await create('pilot_crm_disabled', 'crm_read_pilot_local', 0);
    await expectStatus(call('/api/auth/login', 'POST', null, { username: participant.username, password }), 403);
  }
  console.log('Local integration passed: tenant and read/write limits, stale preview, isolated version/audit, server comparison, and concurrent last-admin protection.');
} finally {
  await db.$disconnect();
}
