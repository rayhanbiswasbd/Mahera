'use strict';

// Temporary local receipts only. Both profiles share the same disposable shop.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function selectedSummary(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const panel = find('#selectedSummary');
  const pick = id=>find('#orders .order').filter({hasText:id}).locator('[data-pick]');
  const money = n=>'৳'+n.toLocaleString('bn-BD');
  const amounts = async (...expected)=>{
    assert.deepEqual(await panel.locator('dd').allTextContents(),expected.map(money));
  };
  const ios = device.startsWith('iPhone');
  const phone = ios ? '01700000663' : '01700000664';
  await page.goto('/admin/all-orders');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await find('#orders[aria-busy=false]').waitFor();

  const {manual,web,closed,voided} = await page.evaluate(async phone=>{
    const {site,revision} = await api('admin/site');
    const product = site.products.find(p=>p.slug==='sanzida-set');
    const line = (n,q)=>({slug:product.slug,variant:0,size:product.sizes[n],quantity:q});
    const requestId = ()=>crypto.randomUUID().replaceAll('-','');
    const buyer = {phone,revision,name:'PRIVATE NAME',address:'PRIVATE ADDRESS',zone:'outside'};
    const create = (q,advance)=>api('admin/orders',{...buyer,requestId:requestId(),mode:'approved',
      items:q?[line(0,q)]:[line(0,2),line(1,3)],fee:90,discount:70,advance,note:'PRIVATE NOTE'});
    const manual = await create(0,300);
    const closed = await create(1,100);
    await api('status',{id:closed.id,status:'delivered'});
    const checkout = ()=>api('order',{...buyer,zone:'inside',requestId:requestId(),...line(0,2),
      total:2*product.variants[0].price+site.insideFee});
    const web = await checkout();
    const voided = await checkout();
    for (const {id,total} of [web,voided]) {
      await api('admin/advance',{id,version:0,verified:true,amount:total,method:'bkash',
        transactionId:'PRIVATE-'+id});
    }
    await api('admin/advance',{id:voided.id,version:1,action:'void'});
    return {manual,web,closed,voided};
  },phone);

  const visit = async (route,count)=>{
    await page.goto('/admin/'+route);
    await find('#orders[aria-busy=false]').waitFor();
    const query = find('#search [name=q]');
    await query.fill(phone);
    const pending = page.waitForResponse(r=>r.url().endsWith('/api/orders') &&
      r.request().postDataJSON()?.q===phone);
    await query.press('Enter');
    assert((await pending).ok());
    await find('#orders[aria-busy=false]').waitFor();
    assert.equal(await find('#orders [data-pick]').count(),count);
    assert.equal(await panel.count(),1);
    assert(await panel.isHidden());
  };
  const writes = [];
  page.on('request',req=>{
    const url = new URL(req.url()).pathname;
    if (req.method()==='POST' && !['/api/orders','/api/steadfast/poll','/api/admin/fraud-retry'].includes(url)) writes.push(url);
  });
  await visit('all-orders',4);
  await pick(manual.id).press('Space');
  await amounts(manual.total,300,manual.total-300);
  assert.match(await panel.innerText(),/১টি অর্ডার · ৫ পিস/);
  assert(await pick(manual.id).evaluate(el=>el===document.activeElement));
  await pick(closed.id).check();
  await amounts(manual.total+closed.total,400,manual.total-300);
  assert.equal(await panel.locator('.ss-warning').count(),0);
  assert.match(await panel.innerText(),/১টি অর্ডার COD/);
  await pick(web.id).check();
  await amounts(manual.total+closed.total+web.total,400+web.total,manual.total-300);
  assert.match(await panel.innerText(),/১টি নম্বরে একাধিক চলতি অর্ডার/);
  const all = find('[data-mobile-all]');
  await all.tap();
  await find('#courierActions[open] [data-ca=close]').tap();
  assert(await all.isChecked());
  await amounts(manual.total+closed.total+web.total+voided.total,400+web.total,manual.total-300+voided.total);
  const text = await panel.innerText();
  assert.match(text,/৪টি অর্ডার · ১০ পিস/);
  assert.match(text,/ঢাকার ভেতরে ২টি · বাইরে ২টি/);
  assert.match(text,/১টি নম্বরে একাধিক চলতি অর্ডার/);
  assert.doesNotMatch(text,/PRIVATE|MH-|0170000/);

  for (const width of [320,390,768,1350]) {
    await page.setViewportSize({width,height:800});
    const fits = await panel.evaluate(async root=>{
      await document.fonts.ready;
      return document.documentElement.scrollWidth <= innerWidth+1 &&
        [root,...root.querySelectorAll('dd,dt,p,strong')].every(n=>n.scrollWidth<=n.clientWidth+1);
    });
    assert(fits,device+' selected summary overflow at '+width);
    if (process.env.MAHERA_SHOTS && [320,1350].includes(width)) {
      await panel.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-selected-'+width+'.png'),scale:'css'});
    }
  }
  await page.emulateMedia({media:'print'});
  assert(await panel.isHidden());
  await page.emulateMedia({media:'screen'});
  assert(await panel.isVisible());
  await find('[data-all]').uncheck();
  assert(await panel.isHidden());
  assert.equal(await panel.textContent(),'');
  await pick(closed.id).check();
  await amounts(closed.total,100,0);
  await find('#pageSize').selectOption('50');
  await find('#orders[aria-busy=false]').waitFor();
  assert(await panel.isHidden());
  assert.equal(await find('#orders [data-pick]:checked').count(),0);

  await visit('web-orders',2);
  await pick(web.id).check();
  await amounts(web.total,web.total,0);
  await pick(voided.id).check();
  await amounts(web.total+voided.total,web.total,voided.total);
  await visit('orders',1);
  await pick(manual.id).check();
  await amounts(manual.total,300,manual.total-300);
  assert.deepEqual(writes,[]);
  console.log('PASS',device,'page selection, zones, multi-item receipts, active duplicate warning, advance, void, COD, print and reset');
}

runDevices(selectedSummary).catch(error=>{console.error(error);process.exitCode=1;});
