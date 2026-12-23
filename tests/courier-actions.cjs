'use strict';

// Both profiles use the disposable SQLite shop and fake Steadfast transport in runDevices.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function courierActions(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const dialog = find('#courierActions[open]');
  const action = name=>dialog.locator('[data-ca="'+name+'"]');
  const selected = find('#orders [data-pick]:checked');
  const pick = id=>find('#orders .order').filter({hasText:id}).locator('[data-pick]');
  const phone = device.startsWith('iPhone') ? '01700000761' : '01700000762';
  const portrait = page.viewportSize();
  await page.goto('/admin/web-orders');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await find('#orders[aria-busy=false]').waitFor();
  const {web,paid,manual} = await page.evaluate(async phone=>{
    const {site,revision} = await api('admin/site');
    const p = site.products.find(p=>p.slug==='sanzida-set');
    const buyer = {phone,revision,name:'পরীক্ষা গ্রাহক',address:'মিরপুর, ঢাকা',zone:'inside'};
    const line = {slug:p.slug,variant:0,size:p.sizes[0],quantity:1};
    const requestId = ()=>crypto.randomUUID().replaceAll('-','');
    const checkout = ()=>api('order',{...buyer,...line,requestId:requestId(),total:p.variants[0].price+site.insideFee});
    const web = await checkout(), paid = await checkout(), held = await checkout();
    await api('admin/advance',{id:paid.id,version:0,verified:true,amount:200,method:'bkash',transactionId:'TEST-'+paid.id});
    await api('admin/review',{action:'on_hold',rows:[{id:held.id,status:'new',version:0}]});
    const create = ()=>api('admin/orders',{...buyer,requestId:requestId(),mode:'approved',items:[line],fee:80,discount:50,advance:300});
    const manual = await create(), closed = await create();
    await api('status',{id:closed.id,status:'delivered'});
    return {web,paid,manual};
  },phone);

  const visit = async (route,count)=>{
    await page.goto('/admin/'+route);
    await find('#orders[aria-busy=false]').waitFor();
    const query = find('#search [name=q]');
    await query.fill(phone);
    const searched = page.waitForResponse(r=>r.url().endsWith('/api/orders') && r.request().postDataJSON()?.q===phone);
    await query.press('Enter');
    assert((await searched).ok());
    await find('#orders[aria-busy=false]').waitFor();
    assert.equal(await find('#orders [data-pick]').count(),count);
  };
  const layout = async (width,height,name)=>{
    await page.setViewportSize({width,height});
    await dialog.waitFor();
    assert(await dialog.evaluate(async el=>{
      await document.fonts.ready;
      const r=el.getBoundingClientRect();
      return r.left>=-1 && r.right<=innerWidth+1 && r.top>=-1 && r.bottom<=innerHeight+1 &&
        [el,...el.querySelectorAll('button')].every(n=>n.scrollWidth<=n.clientWidth+1);
    }),device+' popup overflow '+width);
    if (process.env.MAHERA_SHOTS) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-courier-'+name+'.png'),scale:'css'
    });
  };
  const bookings = [], checks = [];
  page.on('request',r=>{
    if (r.url().endsWith('/api/steadfast/book')) bookings.push(r.postDataJSON());
    if (r.url().endsWith('/api/steadfast/status')) checks.push(r.postDataJSON());
  });
  await visit('web-orders',2);
  await find('[data-mobile-all]').tap();
  await action('setup').waitFor();
  await action('close').tap();
  await page.evaluate(()=>api('steadfast',{apiKey:'fake-api-key',secretKey:'fake-secret-key'}));
  await visit('web-orders',2);
  await find('[data-mobile-all]').tap();
  await layout(portrait.width,portrait.height,'web');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await selected.count(),2);
  await pick(web.id).uncheck();
  await pick(web.id).check();
  await dialog.waitFor();
  await action('close').tap();
  await find('#courierOpen').tap();
  await layout(320,568,'narrow');
  await action('book').tap();
  await find('#courierConfirm').waitFor();
  await layout(320,568,'preview');
  await action('back').tap();
  assert.deepEqual(bookings,[]);
  assert.deepEqual(checks,[]);
  // A lost reply must stop the batch without silently retrying or sending the next order.
  const result = find('#courierResult');
  const offline = route=>route.abort('failed');
  await page.route('**/api/steadfast/book',offline);
  await action('book').tap();
  await find('#courierConfirm').tap();
  await result.waitFor();
  assert.match(await result.innerText(),/বাকি ১টি/);
  assert.equal(bookings.length,1);
  assert(!fs.existsSync(path.join(tmp,'bookings.jsonl')) ||
    !fs.readFileSync(path.join(tmp,'bookings.jsonl'),'utf8').includes(phone));
  await page.unroute('**/api/steadfast/book',offline);
  bookings.length = 0;
  await action('close').tap();
  await find('[data-mobile-all]').tap();
  await action('book').tap();
  await find('#courierConfirm').tap();
  await result.waitFor();
  for (const order of [web,paid]) assert((await result.innerText()).includes(order.id));
  assert.equal(bookings.length,2);
  assert.deepEqual(bookings.find(row=>row.id===paid.id),{id:paid.id,status:'new',version:1});
  assert.deepEqual(bookings.find(row=>row.id===web.id),{id:web.id,status:'new',version:0});
  await action('close').tap();

  await page.setViewportSize({width:1360,height:900});
  await visit('all-orders',5);
  await pick(manual.id).check();
  assert(await dialog.isHidden());
  await find('#courierOpen').click();
  await action('all').click();
  assert.equal(await selected.count(),5);
  await layout(1360,900,'mixed');
  await action('book').click();
  await find('#courierConfirm').click();
  await result.waitFor();
  assert((await result.innerText()).includes(manual.id));
  assert.deepEqual(bookings.map(r=>r.id).slice(2),[manual.id]);
  await action('close').click();
  await find('[data-all]').check();
  assert(await action('book').isDisabled());
  await action('sync').click();
  await result.waitFor();
  assert.deepEqual(checks.map(r=>r.id).sort(),[web.id,paid.id,manual.id].sort());
  assert.equal(bookings.length,3);

  const sent = fs.readFileSync(path.join(tmp,'bookings.jsonl'),'utf8').trim().split('\n')
    .map(line=>JSON.parse(line)).filter(row=>row.recipient_phone===phone);
  assert.equal(sent.length,3);
  assert.deepEqual(Object.fromEntries(sent.map(row=>[row.invoice,row.cod_amount])),
    {[web.id]:web.total,[paid.id]:paid.total-200,[manual.id]:manual.total-300});
  await page.evaluate(()=>api('steadfast',{action:'disconnect'}));
}

runDevices(courierActions).catch(error=>{console.error(error);process.exitCode=1;});
