const assert = require('node:assert/strict');
const { pbkdf2Sync } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { chromium } = require('playwright-core');

const base = 'http://127.0.0.1:3187';
const password = 'dummy-local-sources';
assert.equal(process.env.DATABASE_URL, 'postgresql://fixture@127.0.0.1:5707/ct_sources_dummy');
const db = new PrismaClient();
const route = (id) => `/api/users/${id}/permission-sources`;
const headers = { 'Content-Type': 'application/json' };
async function login(username) {
  const r = await fetch(base + '/api/auth/login', { method: 'POST', headers, body: JSON.stringify({ username, password }) });
  assert.equal(r.status, 200, username);
  return r.headers.get('set-cookie').split(';')[0];
}
async function request(path, cookie, status = 200, opts = {}) {
  const r = await fetch(base + path, { ...opts, headers: { ...(cookie ? { cookie } : {}), ...opts.headers } });
  assert.equal(r.status, status, `${path}: ${r.status === status ? '' : await r.text()}`);
  if (path.includes('/permission-sources') && r.status !== 405) assert.equal(r.headers.get('cache-control'), 'private, no-store');
  return r.headers.get('content-type')?.includes('application/json') ? r.json() : {};
}
async function digest() {
  return JSON.stringify(await Promise.all([
    db.user.findMany({ orderBy: { id: 'asc' }, select: { id: true, companyId: true, role: true, active: true, tokenVersion: true } }),
    db.userPermission.findMany({ orderBy: [{ userId: 'asc' }, { permKey: 'asc' }] }),
    db.auditLog.findMany({ where: { entityType: { not: 'auth' } }, orderBy: { id: 'asc' } }),
    db.companyModule.findMany({ orderBy: { id: 'asc' } }),
  ]));
}
async function seed() {
  const admin = await db.user.findUniqueOrThrow({ where: { username: 'sourcesadmin' } });
  const plan = await db.plan.findUniqueOrThrow({ where: { code: 'pro' } });
  const otherCompany = await db.company.create({ data: { name: 'شركة الاختبار الأخرى' } });
  await db.subscription.create({ data: { companyId: otherCompany.id, planId: plan.id, status: 'active' } });
  await db.companyModule.create({ data: { companyId: otherCompany.id, code: 'contracting', status: 'disabled' } });
  const salt = '52843041b6de9174d38111d91f1479a4';
  const passwordHash = pbkdf2Sync(password, Buffer.from(salt, 'hex'), 200000, 32, 'sha256').toString('hex');
  const mk = (companyId, username, role, fullName) => db.user.create({ data: { companyId, username, role, fullName, salt, passwordHash } });
  const staff = await mk(admin.companyId, 'sourcesstaff', 'secretary', 'موظف اختبار الصلاحيات');
  const other = await mk(otherCompany.id, 'sourcesother', 'admin', 'مدير الشركة الأخرى');
  const platform = await mk(null, 'sourcesdev', 'developer', 'حساب منصة تجريبي');
  await db.userPermission.createMany({ data: [
    { userId: staff.id, permKey: 'screen_opportunities', allowed: false },
    { userId: staff.id, permKey: 'action_view_financial', allowed: true },
    { userId: admin.id, permKey: 'screen_opportunities', allowed: false },
  ] });
  return { admin, staff, other, platform };
}
async function checkBrowser() {
  const browser = await chromium.launch({ executablePath: process.env.LOCAL_CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, hasTouch: true });
    const writes = [];
    page.on('request', (r) => { if (/\/api\//.test(r.url()) && !r.url().endsWith('/api/auth/login') && r.method() !== 'GET') writes.push(r.method()); });
    if (process.env.MOUNTED_VIEW === '1') {
      const r = await page.request.post(base + '/api/auth/login', { data: { username: 'sourcesadmin', password } });
      assert.equal(r.status(), 200);
      await page.goto(base + '/permission-sources-local-fixture', { waitUntil: 'domcontentloaded', timeout: 45000 });
    } else {
      await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.locator('#username').fill('sourcesadmin', { timeout: 30000 });
      await page.locator('#password').fill(password);
      await page.getByRole('button', { name: 'دخول', exact: true }).click();
      await page.getByRole('button', { name: /التطبيقات/ }).click({ timeout: 30000 });
      await page.getByRole('button', { name: 'الإعدادات العامة', exact: true }).click();
      await page.getByRole('navigation', { name: 'مجالات الإعدادات' }).getByRole('button', { name: /المستخدمون/ }).click();
      await page.getByRole('region', { name: 'إدارة المستخدمين والصلاحيات' }).getByRole('button', { name: 'ضبط' }).click({ timeout: 25000 });
    }
    const dialog = page.getByRole('dialog', { name: 'مصادر الصلاحيات' });
    const entry = dialog.locator('[data-permission-key="screen_opportunities"]');
    const buttons = page.getByRole('button', { name: 'مصادر الصلاحيات', exact: true });
    const staffButton = () => buttons.and(page.locator('tr').filter({ hasText: 'sourcesstaff' }).getByRole('button'));
    await staffButton().click();
    await entry.getByText('غير مسموح', { exact: true }).waitFor();
    await entry.getByText('تخصيص للمستخدم', { exact: true }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: /حفظ/ }).count(), 0);
    assert.equal(await dialog.getByRole('switch').count(), 0);
    await dialog.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished.catch(() => undefined))));
    await page.screenshot({ path: '/downloads/ct-permission-sources-desktop.png', animations: 'disabled' });
    const simulate = dialog.getByRole('button', { name: 'محاكاة أثر الصلاحيات', exact: true });
    const summary = dialog.locator('[data-whatif-summary]');
    await simulate.click();
    await entry.locator('select').selectOption('allow');
    await entry.locator('[data-whatif-effect="gained"]').waitFor();
    assert.match(await summary.textContent(), /سماح جديد: 1/);
    assert.equal(await entry.getByText('غير مسموح', { exact: true }).count(), 1);
    await dialog.getByRole('checkbox', { name: 'عرض المقترحات فقط' }).check();
    assert.equal(await dialog.locator('[data-permission-key]').count(), 1);
    assert.equal(await dialog.getByRole('button', { name: /حفظ/ }).count(), 0);
    await page.screenshot({ path: '/downloads/ct-permission-whatif-desktop.png', animations: 'disabled' });
    await dialog.getByRole('button', { name: 'مسح المقترحات' }).click();
    assert.match(await summary.textContent(), /سماح جديد: 0/);
    assert.equal(await entry.locator('select').inputValue(), 'unchanged');
    await page.keyboard.press('Escape');
    await staffButton().filter({ visible: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'مصادر الصلاحيات');
    await buttons.and(page.locator('tr').filter({ hasText: 'sourcesadmin' }).getByRole('button')).click();
    await entry.getByText('استثناء الدور الإداري', { exact: true }).waitFor();
    await entry.getByText('منع محفوظ غير مطبّق هنا', { exact: true }).waitFor();
    await page.mouse.click(5, 5);
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.closest('tr')?.textContent.includes('sourcesadmin'));
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOpener = buttons.and(page.locator('[data-slot="card"]').filter({ hasText: 'sourcesstaff' }).getByRole('button'));
    await mobileOpener.tap();
    await entry.getByText('غير مسموح', { exact: true }).waitFor();
    assert.equal(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().width <= innerWidth), true);
    await dialog.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished.catch(() => undefined))));
    await page.screenshot({ path: '/downloads/ct-permission-sources-mobile.png', animations: 'disabled' });
    await simulate.tap();
    await entry.locator('select').selectOption('allow');
    await dialog.getByRole('checkbox', { name: 'عرض المقترحات فقط' }).check();
    await entry.locator('[data-whatif-effect="gained"]').waitFor();
    await page.screenshot({ path: '/downloads/ct-permission-whatif-mobile.png', animations: 'disabled' });
    await dialog.getByRole('button', { name: 'الخروج من المحاكاة' }).tap();
    assert.equal(await dialog.locator('select').count(), 0);
    const close = dialog.getByRole('button', { name: 'إغلاق', exact: true });
    const list = dialog.getByRole('region', { name: 'قائمة مصادر الصلاحيات' });
    const topBefore = await close.boundingBox();
    assert.ok(topBefore.width >= 44 && topBefore.height >= 44);
    await list.evaluate((e) => { e.scrollTop = e.scrollHeight; });
    assert.ok(await list.evaluate((e) => e.scrollTop > 0 && e.scrollTop + e.clientHeight >= e.scrollHeight - 1));
    assert.deepEqual(await close.boundingBox(), topBefore);
    await page.screenshot({ path: '/downloads/ct-permission-sources-mobile-scrolled.png', animations: 'disabled' });
    await close.tap();
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.closest('[data-slot="card"]')?.textContent.includes('sourcesstaff'));
    await mobileOpener.tap();
    await close.waitFor();
    await simulate.tap();
    assert.equal(await entry.locator('select').inputValue(), 'unchanged');
    await dialog.getByRole('button', { name: 'الخروج من المحاكاة' }).tap();
    await close.focus();
    await page.keyboard.press('Tab');
    assert.equal(await list.evaluate(e => e === document.activeElement), true);
    await page.keyboard.press('Tab');
    assert.equal(await simulate.evaluate(e => e === document.activeElement), true);
    await page.keyboard.press('Tab');
    assert.equal(await close.evaluate(e => e === document.activeElement), true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(writes, []);
  } finally { await browser.close(); }
}
(async () => {
  const { admin, staff, other, platform } = await seed();
  const before = await digest();
  const a = await login(admin.username), s = await login(staff.username), o = await login(other.username), d = await login(platform.username);
  const legacyPath = `/api/users/${staff.id}/permissions`;
  const legacy = await request(legacyPath, a);
  const me = await request('/api/auth/me', s);
  assert.equal(me.perms.screen_opportunities, false);
  assert.equal(me.perms.action_view_financial, true);
  assert.equal(me.perms.screen_fiscal_close, true);
  await request('/api/opportunities', s, 403);
  await request(route(staff.id), null, 401);
  await request(route(staff.id), s, 403);
  await request(route(staff.id), d, 403);
  await request(route(staff.id), o, 404);
  await request(route(other.id), a, 404);
  await request(route(2147483646), a, 404);
  await request(route('1.5'), a, 400);
  await request(route(staff.id), a, 409, { headers: { 'X-Expected-Company-Id': String(other.companyId) } });
  await request(route(staff.id), a, 405, { method: 'PUT' });
  const sources = await request(route(staff.id), a);
  assert.deepEqual(sources.activity, { accounting: true, crm: true, contracting: 'active' });
  assert.deepEqual(Object.fromEntries(sources.entries.map((row) => [row.key, row.allowed])), me.perms);
  assert.deepEqual(Object.keys(sources.user).sort(), ['active', 'fullName', 'id', 'role', 'username']);
  const row = (key) => sources.entries.find((x) => x.key === key);
  assert.equal(row('screen_opportunities').source, 'explicit');
  assert.equal(row('action_view_financial').source, 'explicit');
  assert.equal(row('screen_fiscal_close').source, 'default');
  assert.equal(row('report_customers_balances').source, 'default');
  assert.equal(row('report_customers_balances').allowed, false);
  const adminSources = await request(route(admin.id), a);
  assert.deepEqual(Object.fromEntries(adminSources.entries.map((entry) => [entry.key, entry.allowed])), (await request('/api/auth/me', a)).perms);
  assert.deepEqual(adminSources.entries.filter((entry) => entry.source !== 'bypass'), []);
  const bypass = adminSources.entries.find((entry) => entry.key === 'screen_opportunities');
  assert.equal(bypass.stored, false);
  assert.equal(bypass.allowed, true);
  assert.deepEqual((await request(route(other.id), o)).activity, { accounting: true, crm: false, contracting: 'archive' });
  console.log(JSON.stringify({ api: 'PASS', keys: sources.entries.length, boundaries: ['anonymous', 'ordinary', 'platform', 'other company', 'missing', 'invalid', 'changed company', 'non-GET'], sourceParity: true }));
  assert.deepEqual(await request(legacyPath, a), legacy);
  assert.deepEqual((await request('/api/auth/me', s)).perms, me.perms);
  await request('/api/opportunities', s, 403);
  assert.equal(await digest(), before);
  console.log(JSON.stringify({ legacyGetUnchanged: true, apiDigestUnchanged: true }));
  if (process.env.WITHOUT_BROWSER === '1') return;
  await checkBrowser();
  assert.equal(await digest(), before);
  console.log(JSON.stringify({ browser: 'PASS', actualUsersView: true, fullSettingsShell: process.env.MOUNTED_VIEW !== '1', rtlDesktopMobile: true, whatIfDesktopMobile: true, whatIfResetAndScope: true, touchCloseAfterFullScroll: true, escapeBackdropFocus: true, oldBehaviorUnchanged: true, noWrites: true }));
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
