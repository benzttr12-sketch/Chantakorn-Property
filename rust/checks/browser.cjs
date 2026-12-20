// Only loopback, fresh accounts and a disposable database. Never inherit site credentials.
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync, statSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright-core');

const bin = './target/debug/chantakorn';
const origin = 'http://127.0.0.1:3512';
const password = randomUUID();
const adminEmail = 'operator@example.invalid';
const photo = 'public/images/singhanakhon_land.jpg';
const title = 'ที่ดินทดสอบ หาดใหญ่';
const area = '1 ไร่ 3 งาน 95 ตร.ว.';
const phone = '0000000000';
const dir = mkdtempSync(join(tmpdir(), 'chantakorn-'));
const env = { BIND: '127.0.0.1:3512', SITE_ORIGIN: origin, CATALOG: 'local',
  DATABASE_PATH: join(dir, 'test.db') };
let server, browser;
async function start() {
  server = spawn(bin, [], { env, stdio: 'inherit' });
  for (let i = 0; i < 80 && server.exitCode == null; i++) {
    const res = await fetch(origin + '/health').catch(() => null);
    if (res?.ok && (await res.json()).service === 'chantakorn-rust') return;
    await delay(100);
  }
  throw Error('Rust did not start');
}
async function stop() {
  if (!server || server.exitCode != null || server.signalCode) return;
  const ended = once(server, 'exit');
  server.kill('SIGINT');
  await ended;
}
async function visit(page, path, code = 200) {
  const response = await page.goto(origin + path);
  assert.equal(response.status(), code, path + ' returned ' + response.status());
}
async function submit(page, form, values, target, button = 'button:not([name])') {
  for (const [name, value] of Object.entries(values)) {
    const field = form.locator('[name="' + name + '"]');
    if (name === 'photos') await field.setInputFiles(value);
    else if (typeof value === 'boolean') await field.setChecked(value);
    else if (await field.evaluate(e => e.tagName === 'SELECT')) await field.selectOption(value);
    else await field.fill(value);
  }
  const [res] = await Promise.all([page.waitForNavigation(), form.locator(button).click()]);
  assert.equal(res.status(), 200, page.url() + ' ' + (await page.locator('body').innerText()).slice(0,240));
  assert.equal(new URL(page.url()).pathname, target);
}
async function fits(page) {
  await page.evaluate(() => document.fonts.ready);
  const excess = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert(excess <= 1, page.url() + ' horizontal overflow ' + excess);
}
async function login(page) {
  await visit(page, '/login');
  await submit(page, page.locator('form'), {email:adminEmail,password}, '/profile');
  await visit(page, '/admin');
}
async function run() {
  execFileSync(bin, ['init-admin'], { env: {...env, ADMIN_EMAIL:adminEmail, ADMIN_PASSWORD:password} });
  await start();
  browser = await chromium.launch({channel:'chrome'});
  const admin = await browser.newPage({viewport:{width:1440,height:900}});
  const mobile = await browser.newPage({viewport:{width:375,height:810}, isMobile:true, hasTouch:true});
  for (const page of [admin,mobile]) page.setDefaultTimeout(10000);
  const member = { email:'visitor@example.invalid', password:randomUUID() };
  await visit(mobile, '/register/');
  await submit(mobile, mobile.locator('form'), {...member,name:'ทดสอบ'}, '/profile');
  await submit(mobile, mobile.locator('form[action="/profile"]'), {name:'สมาชิกทดสอบ',phone}, '/profile');
  await submit(mobile, mobile.locator('form[action="/logout"]'), {}, '/');
  await visit(mobile, '/login');
  await submit(mobile, mobile.locator('form'), member, '/profile');
  assert.equal(await mobile.locator('[name=name]').inputValue(), 'สมาชิกทดสอบ');
  await visit(mobile, '/admin', 403);
  console.log('PASS accounts, profile persistence and member permissions');
  await login(admin);
  await visit(admin, '/admin/users');
  const userForm = admin.locator('form').filter({hasText:member.email});
  await submit(admin,userForm,{role:'AGENT'},'/admin/users');
  await visit(mobile,'/admin');
  await visit(mobile,'/admin/inquiries');
  for (const path of ['users','settings','properties/new','portfolio']) await visit(mobile,'/admin/'+path,403);
  await submit(admin,userForm,{role:'USER'},'/admin/users');
  await visit(mobile,'/admin',403);
  const agent = 'นายหน้าทดสอบ';
  for (const [key,page,fields] of [
    ['agents','/about',{name:agent,phone}],
    ['settings','/contact',{title:'ข้อมูลติดต่อทดสอบ'}],
    ['reviews','/',{title:'รีวิวทดสอบ'}],
    ['portfolio','/portfolio',{title:'ผลงานทดสอบ',completedOn:'2026-01-02'}],
    ['work-phases',null,{title:'ขั้นตอนทดสอบ'}]
  ]) {
    const path = '/admin/'+key;
    await visit(admin,path);
    if(key!=='agents') fields.description = 'ข้อมูลจำลอง';
    await submit(admin,admin.locator('form').first(),{...fields,published:true},path);
    if(page){
      await visit(mobile,page);
      assert((await mobile.locator('body').innerText()).includes(fields.title || fields.name));
    } else assert.equal(await admin.locator('form').nth(1).locator('[name=title]').inputValue(),fields.title);
  }
  await visit(admin,'/admin/valuation');
  await visit(admin,'/admin/profile');
  await visit(mobile,'/valuation');
  await submit(mobile,mobile.locator('form'),{value:'1,000,000',ratio:'60',rate:'12',years:'1'},'/valuation');
  const result = await mobile.locator('body').innerText();
  for(const n of ['600,000','6,000','72,000','672,000']) assert(result.includes(n));
  await visit(mobile,'/valuation?value=1000&ratio=101&years=1&rate=10',400);
  console.log('PASS role changes, agent restrictions, team, settings, reviews, portfolio and work phases');
  await visit(admin, '/admin/properties/new');
  await admin.locator('[name=agent_id]').selectOption({label:agent});
  const land = { district:'หาดใหญ่', rai:'๑',ngan:'๓',wah:'๙๕' };
  await submit(admin, admin.locator('form'), {...land,title,price:'๘.๕ ล้านบาท',internal_notes:'STAFF_ONLY',
    description:'สำหรับการทดสอบเท่านั้น',photos:photo}, '/admin/properties');
  const edit = await admin.locator('a[href*="new?id="]').getAttribute('href');
  await visit(mobile, '/properties');
  assert.equal(await mobile.locator('.card').count(),0);
  await visit(admin, edit);
  assert.equal(await admin.locator('[name=wah]').inputValue(), '95');
  await submit(admin, admin.locator('form'), {published:true,featured:true}, '/admin/properties');
  await visit(mobile, '/');
  await fits(mobile);
  await submit(mobile, mobile.locator('form.search'), {searchQuery:'หาดใหญ่',maxPrice:'8500000'}, '/properties');
  await fits(mobile);
  const card = mobile.locator('a.card').first();
  assert((await card.innerText()).includes(area));
  assert((await card.innerText()).includes('8,500,000'));
  const detail = await card.getAttribute('href');
  await visit(mobile, detail);
  await fits(mobile);
  assert((await mobile.locator('body').innerText()).includes(agent));
  await visit(admin,'/admin/automation');
  assert((await admin.locator('textarea').first().inputValue()).includes(detail));
  assert(!(await mobile.content()).includes('STAFF_ONLY'));
  const id = await mobile.locator('form[action="/favorites"] [name=id]').inputValue();
  const request = admin.request;
  const headers = { origin };
  const ai = '/api/ai/';
  for(const path of ['/api/properties/'+id+'/image','/api/line/property-image?id='+id]){
    const res = await request.get(origin+path,{maxRedirects:0});
    assert.equal(res.status(),307);
    assert.equal(res.headers().location,await mobile.locator('.gallery img').getAttribute('src'));
  }
  const faq = await request.post(origin+ai+'faq',{headers,data:{category:'all'}});
  assert((await faq.json()).faqs.length > 0);
  const market = await request.post(origin+ai+'market-intelligence',{headers,data:{query:'หาดใหญ่'}});
  assert((await market.json()).answer.includes('8,500,000'));
  const caption = await request.post(origin+ai+'generate-property-description',
    {headers,data:{price:8500000,landSize:795,propertyType:'land',district:'หาดใหญ่'}});
  assert((await caption.json()).socialCaption.includes(area));
  console.log('PASS calculator, media redirects, FAQ, listing statistics and captions');
  assert(await mobile.locator('.gallery img').first().evaluate(async img => {await img.decode(); return img.naturalWidth>0;}));
  await mobile.locator('details').filter({has:mobile.locator('a[download]')}).locator('summary').click();
  const [download] = await Promise.all([mobile.waitForEvent('download'),mobile.locator('a[download]').first().click()]);
  assert(statSync(await download.path()).size > 500);
  console.log('PASS drafts, Thai input, publication, search, mobile layout, photo and download');
  for (const path of ['/favorites','/compare']) {
    await visit(mobile, detail);
    await submit(mobile, mobile.locator('form[action="'+path+'"]'), {}, path);
    assert((await mobile.locator('a.card').innerText()).includes(title));
  }
  await visit(mobile,detail);
  await submit(mobile,mobile.locator('form[action="/contact"]'),{name:'นัดดู',phone},'/contact');
  await visit(mobile,'/contact');
  await submit(mobile,mobile.locator('form'),{name:'สอบถาม',phone,message:'รายละเอียดเพิ่มเติม'},'/contact');
  await visit(mobile,'/sell');
  await fits(mobile);
  await submit(mobile,mobile.locator('form'),{...land,expected_price:'8,500,000',name:'ผู้ฝากขาย',phone,photos:photo},'/contact');
  assert((await mobile.locator('body').innerText()).includes('บันทึกคำขอเรียบร้อยแล้ว'));
  await visit(admin,'/admin/inquiries');
  assert.equal(await admin.locator('article').count(),3);
  const lead = admin.locator('article').filter({hasText:'ผู้ฝากขาย'});
  assert((await lead.innerText()).includes(area));
  const file = await lead.locator('img').getAttribute('src');
  assert.equal((await admin.request.get(origin+file)).status(),200);
  assert.equal((await mobile.request.get(origin+file)).status(),403);
  await submit(admin,lead.locator('form'),{status:'contacted'},'/admin/inquiries');
  console.log('PASS favorites, comparison, appointment, inquiry, consignment, private media and follow-up');
  await stop();
  await start();
  await visit(admin,'/admin',403);
  await login(admin);
  await visit(admin,'/admin/inquiries');
  assert.equal(await lead.locator('select').inputValue(),'contacted');
  await visit(mobile,detail);
  await visit(admin,edit);
  await admin.locator('details summary').click();
  await submit(admin,admin.locator('form'),{},'/admin/properties','button[name=remove]');
  await visit(mobile,detail,404);
  console.log('PASS restart, session expiry, data retention and withdrawal');
}
run().catch(error => { console.error(error); process.exitCode=1; }).finally(async () => {
  await browser?.close();
  await stop();
  rmSync(dir,{recursive:true,force:true});
});
