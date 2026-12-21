const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
(async () => {
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
 try {
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  const scope='http://127.0.0.1:3178';
  await page.route('**/*',route=>{const url=new URL(route.request().url());return url.origin===scope?route.continue():route.abort();});
  await page.goto(scope,{waitUntil:'domcontentloaded',timeout:90000});
  await page.locator('#username').fill('r3fixture',{timeout:35000});
  await page.locator('#password').fill('dummy-local-profile');
  await page.getByRole('button',{name:'دخول',exact:true}).click();
  async function companyPanel() {
   await page.getByRole('button',{name:/التطبيقات/}).click({timeout:45000});
   await page.getByRole('button',{name:'الإعدادات العامة',exact:true}).click();
   await page.getByText('أرقام تسجيل الشركة',{exact:true}).waitFor({timeout:30000});
  }
  await companyPanel();
  const cr=page.getByLabel('رقم السجل التجاري (اختياري)',{exact:true});
  const civil=page.getByLabel('الرقم المدني للجهة (اختياري)',{exact:true});
  assert.equal(await civil.getAttribute('aria-describedby'),'company-id-businessCivilNumber-hint');
  assert.equal(await page.locator('#company-id-businessCivilNumber-hint').isVisible(),true);
  const tax=page.getByLabel('رقم التسجيل الضريبي (اختياري)',{exact:true});
  const save=page.getByRole('button',{name:'حفظ الإعدادات',exact:true});
  assert.equal(await cr.inputValue(),''); assert.equal(await civil.inputValue(),''); assert.equal(await tax.inputValue(),'');
  assert.equal(await save.isDisabled(),true);
  await cr.fill('0007-A'); await civil.fill('١٢٣٤٥٦'); await tax.fill('TX/07');
  const put=page.waitForResponse((r)=>r.url().endsWith('/api/company-profile-identifiers') && r.request().method()==='PUT');
  await save.click(); const response=await put; assert.equal(response.status(),200);
  assert.equal((await response.json()).written,3);
  await page.reload({waitUntil:'domcontentloaded'}); await companyPanel();
  assert.equal(await cr.inputValue(),'0007-A'); assert.equal(await civil.inputValue(),'١٢٣٤٥٦'); assert.equal(await tax.inputValue(),'TX/07');
  const card=page.locator('[data-slot=card]').filter({hasText:'أرقام تسجيل الشركة'}).last();
  await card.evaluate(e=>window.scrollBy(0,e.getBoundingClientRect().top-105)); await page.screenshot({path:process.env.SMOKE_DIR+'/desktop.png'});
  await page.setViewportSize({width:390,height:844}); await card.evaluate(e=>window.scrollBy(0,e.getBoundingClientRect().top-105));
  assert.equal(await card.evaluate(e=>e.getBoundingClientRect().width<=window.innerWidth),true);
  await page.screenshot({path:process.env.SMOKE_DIR+'/mobile.png'});
  console.log(JSON.stringify({optimizedRootLogin:true,actualApplicationMenuNavigation:true,blankDefaults:true,save200:true,persistedAfterReload:true,mobileFits:true}));
 } finally { await browser.close(); }
})().catch(e=>{console.error(e.message);process.exitCode=1;});
