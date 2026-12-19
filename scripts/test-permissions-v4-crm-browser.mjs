import assert from 'node:assert/strict';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
// Run sequentially on the dedicated disposable pilot DB and the loopback Next dev server.
const dbUrl = 'postgresql://contrack@127.0.0.1:5433/contrack_permissions_pilot';
assert.equal(process.env.DATABASE_URL, dbUrl);
assert.equal(process.env.DIRECT_URL, dbUrl);
for (const flag of ['NEXT_PUBLIC_PERMISSIONS_V4_PREVIEW', 'PERMISSIONS_V4_LOCAL_ROLE_PILOT', 'PERMISSIONS_V4_LOCAL_CRM_PILOT']) {
  assert.equal(process.env[flag], '1', `${flag} must be enabled for this disposable test`);
}
const screenshots = process.env.CONTRACK_PILOT_SCREENSHOT_DIR;
const capture = async (page, name) => {
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: join(screenshots, `contrack-v4-crm-${name}.png`) });
};
const db = new PrismaClient();
const base = 'http://127.0.0.1:3174';
const useHarness = process.env.CONTRACK_PILOT_BROWSER_HARNESS === '1';
const fixtureDir = new URL('../src/app/v4-crm-browser-check/', import.meta.url);
const entry = useHarness ? `${base}/v4-crm-browser-check` : `${base}/`;
let fixtureInstalled = false;
const legacyUi = 'nav, [aria-label="التطبيقات — كل الوحدات"], [aria-label="بحث شامل (Ctrl+K)"]';
const checkNoLegacyFlash = async page => assert.equal(await page.evaluate(() => window.crmLegacyShellObserved), false);
const openPilotPage = async (page, fixture, password) => {
  await page.evaluateOnNewDocument(selector => {
    window.crmLegacyShellObserved = false;
    new MutationObserver(records => {
      if (document.querySelector(selector) || records.some(record => [...record.addedNodes].some(node => node instanceof Element && (node.matches(selector) || node.querySelector(selector))))) {
        window.crmLegacyShellObserved = true;
      }
    }).observe(document, { attributes: true, subtree: true, childList: true });
  }, legacyUi);
  if (useHarness) await page.setCookie({ name: 'ctrk_session', value: fixture.token, domain: '127.0.0.1' });
  await page.goto(entry, { waitUntil: 'domcontentloaded' });
  if (!useHarness) {
    await page.waitForSelector('#username');
    await page.type('#username', fixture.username);
    await page.type('#password', password);
    const login = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/login' && response.status() === 200);
    await page.click('form button[type="submit"]');
    await login;
  }
};
const salt = randomBytes(16).toString('hex'), password = randomBytes(15).toString('base64url'), tag = randomBytes(4).toString('hex');
const passwordHash = pbkdf2Sync(password, Buffer.from(salt, 'hex'), 200000, 32, 'sha256').toString('hex');
let browser;
try {
  if (useHarness) {
    await mkdir(fixtureDir); // Refuse if any folder or file already uses this name.
    fixtureInstalled = true;
    await copyFile(new URL('./fixtures/permissions-v4-crm-page.tsx', import.meta.url), new URL('page.tsx', fixtureDir));
  }
  const company = await db.company.create({ data: { name: 'شركة الاختبار المحلية', modules: { create: [{ code: 'crm', status: 'active' }] } } });
  const create = (kind, role) => db.user.create({ data: { username: `summary_${kind}_${tag}`, role, companyId: company.id, salt, passwordHash } });
  const admin = await create('admin', 'admin');
  const users = [];
  for (const amount of [false, true]) {
    const mode = amount ? 'amount' : 'counts';
    const user = await create(mode, 'crm_read_pilot_local');
    const role = await db.permissionPilotRole.create({ data: { companyId: company.id, name: `Dummy ${mode}`, nameKey: `summary-${mode}` } });
    const read = { entity: 'opportunities', operation: 'read', scope: 'own' };
    await db.permissionPilotVersion.create({ data: { companyId: company.id, roleId: role.id, revision: 1, name: role.name, grants: amount ? [read, { ...read, field: 'expectedAmount' }] : [read], actorId: admin.id, actorName: admin.username, change: {} } });
    await db.permissionPilotCrmAccount.create({ data: { companyId: company.id, userId: user.id, roleId: role.id, revision: 1 } });
    await db.opportunity.createMany({ data: [
      { companyId: company.id, createdBy: user.id, opportunityNumber: `OPP-${amount ? '101' : '001'}`, name: 'توسعة مستودع الشويخ', expectedAmount: 15500, expectedCloseDate: '2027-01-14', source: 'زيارة', notes: 'PRIVATE-FIXTURE-NOTE' },
      { companyId: company.id, createdBy: user.id, opportunityNumber: `OPP-${amount ? '102' : '002'}`, name: 'عقد صيانة لمبنى إداري', stage: 'مقبولة', expectedAmount: 1300 },
    ] });
    let token;
    if (useHarness) {
      const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: user.username, password }) });
      assert.equal(response.status, 200);
      ({ token } = await response.json());
    }
    users.push({ token, username: user.username, mode, amount, userId: user.id, roleId: role.id });
  }
  await db.opportunity.create({ data: { companyId: company.id, createdBy: admin.id, opportunityNumber: 'OPP-103', name: 'فرصة أخرى خارج النطاق', expectedAmount: 87000 } });
  const room = 'main[aria-label="مساحة تجربة فرص البيع"]';
  const root = '[aria-label="تجربة فرص البيع"]';
  const summary = '[aria-label="ملخص الفرص المسموح بها"]';
  for (const fixture of users) {
    const { mode, amount } = fixture;
    browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
    const page = await browser.newPage();
    await page.setViewport(amount ? { width: 375, height: 820, isMobile: true, hasTouch: true } : { width: 1280, height: 800 });
    await openPilotPage(page, fixture, password);
    await page.waitForSelector(`${room} ${root} li`);
    await checkNoLegacyFlash(page);
    if (!useHarness) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector(`${room} ${root} li`);
      assert.equal(await page.$('#username'), null);
      await checkNoLegacyFlash(page);
    }
    assert.equal(await page.$eval(`${room} > header button`, button => button.innerText), 'تسجيل الخروج');
    await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('معدل التحويل:'), {}, summary);
    const text = await page.$eval(root, node => node.innerText);
    const stats = await page.$eval(summary, node => node.innerText);
    assert(text.includes('توسعة مستودع الشويخ') && text.includes('عقد صيانة لمبنى إداري'));
    assert(!text.includes('فرصة أخرى') && !text.includes('فرصة جديدة'));
    assert(stats.includes('جديدة: 1') && stats.includes('مقبولة: 1') && stats.includes('معدل التحويل: 100%'));
    assert.equal(stats.includes('المبلغ المتوقع للفرص المفتوحة:'), amount);
    if (amount) assert.match(stats, /15[٬,]?500/);
    if (!amount) assert(!text.includes('المبلغ المتوقع:'));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.click('[aria-label="عرض تفاصيل توسعة مستودع الشويخ"]');
    const panel = '[aria-label="تفاصيل الفرصة"]';
    await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('2027-01-14'), {}, panel);
    const detail = await page.$eval(panel, node => node.innerText);
    assert(detail.includes('توسعة مستودع الشويخ') && detail.includes('زيارة') && !detail.includes('PRIVATE-FIXTURE-NOTE'));
    assert.equal(detail.includes('المبلغ المتوقع'), amount);
    assert(!detail.includes('التعديل') && !detail.includes('عرض سعر'));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await capture(page, `shell-${mode}`);
    await page.$eval(panel, element => [...element.querySelectorAll('button')].find(button => button.textContent === 'إغلاق التفاصيل').click());
    await page.type('input[placeholder="اسم الفرصة"]', 'خارج النطاق');
    await page.waitForFunction(() => document.body.innerText.includes('لا توجد فرص في النطاق المسموح'));
    assert.equal(await page.$eval(summary, node => node.innerText), stats);
    await page.click(`${room} > header button`);
    await page.waitForSelector(useHarness ? '[data-crm-fixture-signed-out="true"]' : 'input[placeholder="username"]');
    assert.equal(await page.evaluate(async () => (await fetch('/api/auth/me')).status), 401);
    await browser.close();
    browser = undefined;
  }
  const reader = users.find(user => user.amount);
  const ownRole = users.find(user => !user.amount);
  const wide = await db.permissionPilotRole.create({ data: { companyId: company.id, name: 'Dummy wide', nameKey: 'summary-wide' } });
  const wideGrant = { entity: 'opportunities', operation: 'read', scope: 'company' };
  await db.permissionPilotVersion.create({ data: { companyId: company.id, roleId: wide.id, revision: 1, name: wide.name, grants: [wideGrant, { ...wideGrant, field: 'expectedAmount' }], actorId: admin.id, actorName: admin.username, change: {} } });
  const binding = { companyId_userId: { companyId: company.id, userId: reader.userId } };
  await db.permissionPilotCrmAccount.update({ where: binding, data: { roleId: wide.id } });
  browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
  const page = await browser.newPage();
  await page.setViewport({ width: 375, height: 820, isMobile: true, hasTouch: true });
  await openPilotPage(page, reader, password);
  await page.waitForFunction(() => document.body.innerText.includes('فرصة أخرى خارج النطاق') && document.body.innerText.includes('المبلغ المتوقع للفرص المفتوحة:'));
  // Let a company-wide list response finish while holding the overlapping summary
  // request. Narrow the fixture binding before the summary reaches the server.
  await page.setRequestInterception(true);
  let holdFirstSummary = true;
  let failNextSummary = false;
  let failNextDetail = false;
  let waitHeld;
  const summaryHeld = new Promise(resolve => { waitHeld = resolve; });
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    const isSummary = path === '/api/opportunities/summary';
    const isDetail = /^\/api\/opportunities\/[1-9]\d*$/.test(path);
    if (isSummary && holdFirstSummary) {
      holdFirstSummary = false;
      waitHeld(request);
    } else if (isSummary && failNextSummary) {
      failNextSummary = false;
      void request.respond({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Synthetic summary outage' }) });
    } else if (isDetail && failNextDetail) {
      failNextDetail = false;
      void request.respond({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Synthetic detail outage' }) });
    } else void request.continue().catch(() => {});
  });
  const wideListWhileHeld = page.waitForResponse(response => new URL(response.url()).pathname === '/api/opportunities' && response.status() === 200);
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  const heldSummary = await summaryHeld;
  const stillWide = await (await wideListWhileHeld).json();
  assert.equal(stillWide.pilot.scope, 'company');
  assert(stillWide.opportunities.some(row => row.name === 'فرصة أخرى خارج النطاق'));
  await page.waitForFunction(() => document.body.innerText.includes('جارٍ التحقق من صلاحية عرض فرص البيع') && !document.body.innerText.includes('فرصة أخرى خارج النطاق'));
  await db.permissionPilotCrmAccount.update({ where: binding, data: { roleId: ownRole.roleId } });
  const narrowedSummary = page.waitForResponse(response => new URL(response.url()).pathname === '/api/opportunities/summary' && response.status() === 200);
  await heldSummary.continue();
  const different = await (await narrowedSummary).json();
  assert.deepEqual(different.pilot, { readOnly: true, scope: 'own', amountVisible: false });
  await page.waitForSelector(`${root} [role="alert"]`);
  assert.equal(await page.$$eval(`${root} li`, rows => rows.length), 0);
  assert.equal(await page.$(summary), null);
  const freshOwn = page.waitForResponse(response => new URL(response.url()).pathname === '/api/opportunities' && response.status() === 200);
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await freshOwn;
  await page.waitForFunction(() => document.body.innerText.includes('المبالغ المتوقعة غير ممنوحة.')
    && !document.body.innerText.includes('فرصة أخرى خارج النطاق') && !document.body.innerText.includes('المبلغ المتوقع للفرص المفتوحة:'));
  assert.equal(await page.$$eval(`${root} li`, rows => rows.length), 2);
  failNextSummary = true;
  const outage = page.waitForResponse(response => new URL(response.url()).pathname === '/api/opportunities/summary' && response.status() === 503);
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await outage;
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('الملخص غير متاح الآن.'), {}, summary);
  assert.equal(await page.$$eval(`${root} li`, rows => rows.length), 2);
  assert(!(await page.$eval(summary, node => node.innerText)).includes('معدل التحويل:'));
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('معدل التحويل:'), {}, summary);
  await page.click('[aria-label="عرض تفاصيل توسعة مستودع الشويخ"]');
  await page.waitForFunction(() => document.querySelector('[aria-label="تفاصيل الفرصة"]')?.textContent.includes('2027-01-14'));
  await page.setOfflineMode(true);
  await page.waitForFunction(() => !navigator.onLine);
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => document.querySelector('[aria-label="تفاصيل الفرصة"]')?.textContent.includes('جارٍ التحقق من صلاحية عرض التفاصيل'));
  assert(!(await page.$eval('[aria-label="تفاصيل الفرصة"]', node => node.innerText)).includes('2027-01-14'));
  await page.setOfflineMode(false);
  await page.waitForFunction(() => document.querySelector('[aria-label="تفاصيل الفرصة"]')?.textContent.includes('2027-01-14'));

  const detailPanel = '[aria-label="تفاصيل الفرصة"]';
  const secondDetail = '[aria-label="عرض تفاصيل عقد صيانة لمبنى إداري"]';
  const fixtureSecond = await db.opportunity.findUniqueOrThrow({ where: { companyId_opportunityNumber: { companyId: company.id, opportunityNumber: 'OPP-102' } }, select: { id: true, createdBy: true } });
  assert.equal(fixtureSecond.createdBy, reader.userId);
  const secondPath = `/api/opportunities/${fixtureSecond.id}`;
  await page.setOfflineMode(true);
  await page.waitForFunction(() => !navigator.onLine);
  // Start only a new detail query while offline. The already verified list and
  // summary remain healthy and mounted, so only the detail can become paused.
  await page.click(secondDetail);
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('جارٍ التحقق من صلاحية عرض التفاصيل'), {}, detailPanel);
  assert.equal(await page.$$eval(`${root} li`, rows => rows.length), 2);
  assert((await page.$eval(summary, node => node.innerText)).includes('معدل التحويل:'));
  assert(!(await page.$eval(detailPanel, node => node.innerText)).includes('2027-01-14'));
  const firstSecondResponse = page.waitForResponse(response => new URL(response.url()).pathname === secondPath && response.status() === 200);
  await page.setOfflineMode(false);
  assert.equal((await (await firstSecondResponse).json()).opportunity.id, fixtureSecond.id);
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('عقد صيانة لمبنى إداري'), {}, detailPanel);
  await page.setOfflineMode(true);
  await page.waitForFunction(() => !navigator.onLine);
  // Revalidate the same detail key while list and summary remain healthy. This
  // query still has a previously successful payload, which must not render.
  await page.$eval(detailPanel, element => [...element.querySelectorAll('button')].find(button => button.textContent === 'تحديث التفاصيل').click());
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('جارٍ التحقق من صلاحية عرض التفاصيل'), {}, detailPanel);
  assert.equal(await page.$$eval(`${root} li`, rows => rows.length), 2);
  assert((await page.$eval(summary, node => node.innerText)).includes('معدل التحويل:'));
  assert(!(await page.$eval(detailPanel, node => node.innerText)).includes('عقد صيانة لمبنى إداري'));
  await capture(page, 'same-detail-paused');
  const refreshedSame = page.waitForResponse(response => new URL(response.url()).pathname === secondPath && response.status() === 200);
  await page.setOfflineMode(false);
  assert.equal((await (await refreshedSame).json()).opportunity.id, fixtureSecond.id);
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('عقد صيانة لمبنى إداري'), {}, detailPanel);
  failNextDetail = true;
  const detailOutage = page.waitForResponse(response => /^\/api\/opportunities\/[1-9]\d*$/.test(new URL(response.url()).pathname) && response.status() === 503);
  await page.click('[aria-label="عرض تفاصيل توسعة مستودع الشويخ"]');
  await detailOutage;
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('التفاصيل غير متاحة الآن.'), {}, detailPanel);
  assert.equal(await page.$$eval(`${root} li`, rows => rows.length), 2);
  assert((await page.$eval(summary, node => node.innerText)).includes('معدل التحويل:'));
  assert(!(await page.$eval(detailPanel, node => node.innerText)).includes('2027-01-14'));
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('2027-01-14'), {}, detailPanel);
  await checkNoLegacyFlash(page);
  await db.companyModule.update({ where: { companyId_code: { companyId: company.id, code: 'crm' } }, data: { status: 'disabled' } });
  const denialAfterFocus = page.waitForResponse(response => new URL(response.url()).pathname === '/api/opportunities' && response.status() === 403);
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await denialAfterFocus;
  await page.waitForSelector(`${root} [role="alert"]`);
  assert.equal(await page.$$eval(`${root} li`, rows => rows.length), 0);
  assert.equal(await page.$(summary), null);
  assert(!(await page.$eval('[aria-label="تفاصيل الفرصة"]', node => node.innerText)).includes('2027-01-14'));
  await capture(page, 'shell-denied');
  console.log(`CRM UI passed (${useHarness ? 'local component harness' : 'full home page'}): pilot landing and sign-out, scoped detail, overlapping policy change, non-auth summary and detail failure, isolated detail pause/reconnect, and module denial.`);
} finally {
  try { await browser?.close(); }
  finally {
    try { await db.$disconnect(); }
    finally { if (fixtureInstalled) await rm(fixtureDir, { recursive: true, force: true }); }
  }
}
