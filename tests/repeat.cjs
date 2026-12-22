'use strict';

// All catalogue changes, orders and simulated fraud responses live in runDevices' disposable fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function repeat(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const screen = page.viewportSize();
  const form = find('#manualForm');
  const field = name=>form.locator('[name='+name+']');
  const submit = form.locator('[type=submit]');
  const lines = form.locator('[data-line]');
  const row = id=>find('#orders .order').filter({hasText:id});
  await page.goto('/admin/all-orders');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await find('#orders[aria-busy=false]').waitFor();

  const data = await page.evaluate(async ios=>{
    const {site,revision} = await api('admin/site');
    const original = structuredClone(site);
    const requestId = ()=>crypto.randomUUID().replaceAll('-','');
    const product = site.products.find(p=>p.slug==='sanzida-set');
    const hidden = site.products.find(p=>p.slug==='afiya-set');
    const changed = site.products.find(p=>p.slug==='muslima-set');
    const line = (p,index,quantity)=>({slug:p.slug,variant:0,size:p.sizes[index],quantity});
    const code = ios ? 'REPEATIOS' : 'REPEATANDROID';
    const buyer = {name:'রুবি আক্তার',address:'বাড়ি ১২, সিলেট',phone:ios?'01700000007':'01700000008',zone:'outside'};
    await api('admin/coupons',{action:'save',code,kind:'fixed',amount:35,minimum:0,cap:0,
      maxUses:1,startsOn:'',endsOn:'',active:true,version:0});
    const web = await api('order',{...buyer,revision,requestId:requestId(),...line(product,1,2),coupon:code,
      total:2*product.variants[0].price+site.outsideFee-35});
    await api('admin/advance',{id:web.id,version:0,amount:90,method:'bkash',transactionId:code+'-WEB',verified:true});
    const source = {revision,requestId:requestId(),mode:'approved',discount:100,advance:200,
      fee:30,note:'PRIVATE NOTE',email:'internal@example.com',payment:'বিকাশ',source:'Facebook',
      branch:'PRIVATE BRANCH',transactionId:code+'-SHOP',...buyer};
    const manual = await api('admin/orders',{...source,items:[
      line(product,1,3),{slug:product.slug,variant:1,size:'',quantity:2},
      line(hidden,0,1),line(product,0,1),line(changed,0,1)
    ]});
    const unavailable = await api('order',{...buyer,revision,requestId:requestId(),...line(hidden,0,1),
      address:'a'.repeat(495),total:hidden.variants[0].price+site.outsideFee});
    site.outsideFee = 125;
    hidden.active = false;
    changed.variants[0].name += ' ২';
    product.sizes.shift();
    product.variants[0].price += 70;
    product.variants.reverse();
    const next = await api('admin/site',{site,revision});
    await api('admin/fraud-key',{apiKey:'demo-api-key'});
    return {original,buyer,web:web.id,manual:manual.id,unavailable:unavailable.id,requestId:source.requestId,
      revision:next.revision,fee:site.outsideFee,product};
  },device.startsWith('iPhone'));
  await page.goto('/admin/web-orders');
  await row(data.web).waitFor();
  // Simulate a concurrent catalogue edit while this order list stays open.
  data.fee += 15;
  data.revision = await page.evaluate(async fee=>{
    const current = await api('admin/site');
    current.site.outsideFee = fee;
    return (await api('admin/site',current)).revision;
  },data.fee);
  const fraud = [], created = [];
  page.on('request',req=>{
    const route = new URL(req.url()).pathname;
    if (route==='/api/admin/fraud') fraud.push(req.postDataJSON());
    if (route==='/api/admin/orders') created.push(req.postDataJSON());
  });

  async function open(id) {
    await row(id).locator('[data-order-tools]').press('Enter');
    await find('#repeatOrder').press('Enter');
    await form.locator('.mo-repeat').waitFor();
    assert.equal(new URL(page.url()).pathname,'/admin/new-order');
    for (const [key,value] of Object.entries(data.buyer)) {
      if (id!==data.unavailable || key!=='address') assert.equal(await field(key).inputValue(),value);
    }
    for (const key of ['email','note','transactionId','branch','source']) assert.equal(await field(key).inputValue(),'');
    for (const key of ['advance','discount']) assert.equal(await field(key).inputValue(),'0');
    assert.equal(await field('payment').inputValue(),'ক্যাশ অন ডেলিভারি');
    assert.equal(await field('fee').inputValue(),String(data.fee));
    assert.equal(await form.locator('[data-mode=manual]').getAttribute('aria-pressed'),'true');
    await form.locator('#manualHistory [data-reuse]').waitFor();
  }
  async function leave(discard) {
    await find('#openMenu').tap();
    const answer = page.waitForEvent('dialog').then(async dialog=>{
      assert.equal(dialog.type(),'confirm');
      if (discard) await dialog.accept();
      else await dialog.dismiss();
    });
    await find('#sidebar [data-view=dashboard]').tap();
    await answer;
    if (discard) await find('#dashboard').waitFor();
    else {
      if (await find('#closeMenu').isVisible()) await find('#closeMenu').tap();
      await form.waitFor();
    }
  }
  const price = index=>data.product.variants[index].price;
  const due = value=>'৳'+value.toLocaleString('bn-BD');
  await open(data.web);
  assert.equal(await lines.count(),1);
  assert.equal(await lines.locator('[data-variant]').inputValue(),'1');
  assert.equal(await lines.locator('[data-size]').inputValue(),data.product.sizes[0]);
  assert.equal(await lines.locator('[data-qty]').inputValue(),'2');
  assert.equal(await find('#manualDue').innerText(),due(2*price(1)+data.fee));
  assert.equal(await form.locator('.mo-skipped').count(),0);
  await leave(false);
  // Exceed the normal 750ms debounce. Only an explicit action may check the prefilled number.
  await page.waitForTimeout(900);
  assert.deepEqual(fraud,[]);
  assert.deepEqual(created,[]);
  await find('#manualFraud').tap();
  await find('#manualReport .fraud-report').waitFor();
  assert.deepEqual(fraud,[{phone:data.buyer.phone}]);
  await leave(true);
  await page.goto('/admin/all-orders');
  await open(data.unavailable);
  assert.equal(await lines.count(),0);
  assert(await submit.isDisabled());
  assert.equal((await field('address').inputValue()).length,495);
  assert(await field('address').evaluate(el=>el.validity.customError));
  await field('address').fill(data.buyer.address);
  assert(await field('address').evaluate(el=>el.validity.valid));
  await leave(true);

  await page.goto('/admin/all-orders');
  await open(data.manual);
  await find('#manualHistory [data-reuse]').tap();
  assert(await field('address').evaluate(el=>el.validity.customError));
  await field('address').fill(data.buyer.address);
  assert(await field('address').evaluate(el=>el.validity.valid));
  assert.equal(await lines.count(),2);
  assert.equal(await lines.nth(1).locator('[data-variant]').inputValue(),'0');
  assert.equal(await lines.nth(1).locator('[data-size]').count(),0);
  const total = 3*price(1)+2*price(0)+data.fee;
  assert.equal(await find('#manualDue').innerText(),due(total));
  const skipped = form.locator('.mo-skipped');
  assert.equal(await skipped.locator('li').count(),3);
  for (const reason of ['বিক্রির জন্য নেই','প্যাকেজ মেলেনি','সাইজ মেলেনি']) assert((await skipped.innerText()).includes(reason));
  for (const width of [320,390,1350,screen.width]) {
    await page.setViewportSize({width,height:width>840?900:screen.height});
    const clipped = await page.evaluate(async()=>{
      await document.fonts.ready;
      window.scrollTo({top:0,behavior:'instant'});
      return [...document.querySelectorAll('html,#manualForm,.mo-repeat,.mo-skipped,.mo-line-inputs')]
        .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.id || el.className || el.tagName);
    });
    assert.deepEqual(clipped,[],device+' '+width);
    if (process.env.MAHERA_SHOTS && [320,1350].includes(width)) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-repeat-'+width+'.png'),scale:'css',fullPage:true
    });
  }
  await submit.tap();
  assert.deepEqual(created,[]);
  assert.equal(fraud.length,1);
  await skipped.locator('input').press('Space');
  const saved = page.waitForResponse('**/api/admin/orders');
  await submit.tap();
  const receipt = await (await saved).json();
  assert.equal(receipt.total,total);
  assert.equal(receipt.due,total);
  assert.notEqual(receipt.id,data.manual);
  await row(receipt.id).waitFor();
  assert.equal(created.length,1);
  assert.notEqual(created[0].requestId,data.requestId);
  assert.deepEqual(created[0],{...data.buyer,requestId:created[0].requestId,revision:data.revision,
    discount:0,advance:0,fee:data.fee,mode:'manual',email:'',note:'',source:'',branch:'',transactionId:'',
    payment:'ক্যাশ অন ডেলিভারি',items:[
      {slug:data.product.slug,variant:1,size:data.product.sizes[0],quantity:3},
      {slug:data.product.slug,variant:0,size:'',quantity:2}
    ]});
  await page.goBack();
  await form.waitFor();
  assert.equal(await field('phone').inputValue(),'');
  assert.equal(await form.locator('.mo-repeat').count(),0);
  await page.evaluate(({original,revision})=>api('admin/site',{site:original,revision}),data);
  console.log('PASS',device,'fresh repeat pricing, skipped items, draft guard, explicit fraud check and new receipt');
}
runDevices(repeat).catch(error=>{console.error(error);process.exitCode=1;});
