'use strict';

// Run only in the temporary owner and storefront environment from mobile.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function packing(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const size = page.viewportSize();
  const open = find('#packingList');
  const dialog = find('#packingDialog');
  const sheet = find('#packingSheet');

  await page.goto('/admin/all-orders');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await open.waitFor();
  const ids=await page.evaluate(async device=>{
    const catalog = await api('admin/site');
    const product = catalog.site.products.find(p=>p.slug==='sanzida-set');
    const line = (index,quantity)=>({slug:product.slug,variant:0,size:product.sizes[index],quantity});
    const test = {name:'PRIVATE BUYER',address:'PRIVATE ADDRESS',phone:'01700000890',
      revision:catalog.revision,zone:'inside'};
    const requestId=()=>crypto.randomUUID().replaceAll('-','');
    const create=(extra={})=>api('admin/orders',{...test,requestId:requestId(),mode:'approved',
      discount:0,advance:0,fee:0,note:'PRIVATE NOTE',items:[line(0,2),line(1,3)],...extra});
    const multi=await create();
    const web=await api('order',{...test,requestId:requestId(),...line(0,2),
      total:2*product.variants[0].price+catalog.site.insideFee});
    await api('status',{id:web.id,status:'rts'});
    const pending=await create({mode:'manual'});
    const phone=device==='Pixel 7'?'01700000892':'01700000891';
    const blocked=await create({phone});
    await api('admin/customer-tools',{action:'block',phone,version:0,reason:'PRIVATE REASON'});
    return [multi.id,web.id,pending.id,blocked.id];
  },device);
  await page.reload();
  const pick=id=>find('#orders .order').filter({hasText:id}).locator('[data-pick]');
  await pick(ids[0]).waitFor();
  assert(await open.isDisabled());
  const requests=[];
  page.on('request',req=>{
    const route=new URL(req.url()).pathname;
    if (req.method()==='POST' && !['/api/orders','/api/steadfast/poll','/api/admin/fraud-retry'].includes(route)) requests.push(route);
  });
  await page.evaluate(()=>window.print=()=>window.testPrinted=true);
  const draft = find('#search [name=q]');
  await draft.fill('খসড়া');
  for (const id of ids) await pick(id).check();
  if (!await find('#orders [data-pick]:not(:checked)').count()) {
    await find('#courierActions[open] [data-ca=close]').tap();
  }
  await open.press('Enter');
  await dialog.waitFor();
  assert.match(await dialog.innerText(),/২টি অর্ডার · ৭ পিস/);
  assert.match(await dialog.innerText(),/২টি অর্ডার বাদ/);
  const quantities=await dialog.locator('.pk-group').first().locator('.pk-line strong').allTextContents();
  assert.deepEqual(quantities.sort(),['৩ পিস','৪ পিস']);
  assert.equal(await dialog.locator('.pk-invoice').count(),2);
  const box=dialog.locator('.pk-invoice').filter({hasText:ids[0]}).locator('input');
  await box.press('Space');
  assert(await box.isChecked());
  assert.match(await dialog.locator('[role=status]').innerText(),/২টির মধ্যে ১টি/);
  for (const width of [320,390,1350,size.width]) {
    await page.setViewportSize({width,height:width>=840?900:size.height});
    const clipped=await page.evaluate(async()=>{
      await document.fonts.ready;
      const bad=document.documentElement.scrollWidth>innerWidth+1?['page']:[];
      for (const el of document.querySelectorAll('#packingDialog,.pk-content,.pk-invoice,.pk-line,#packingList')) {
        if (el.clientWidth && el.scrollWidth>el.clientWidth+1) bad.push(el.id||el.className);
      }
      return bad;
    });
    assert.deepEqual(clipped,[],device+' '+width);
    if (process.env.MAHERA_SHOTS && [320,1350].includes(width)) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-packing-'+width+'.png'),scale:'css'
    });
  }
  await dialog.locator('[data-pk-print]').tap();
  assert(await page.evaluate(()=>window.testPrinted));
  await page.emulateMedia({media:'print'});
  assert.equal(await find('html.packing-open').count(),1);
  assert(await find('#app').isHidden());
  assert(await sheet.isVisible());
  assert.equal(await sheet.locator('input:checked').count(),1);
  const printed=await sheet.innerText();
  for(const id of ids.slice(0,2)) assert(printed.includes(id));
  for(const hidden of [...ids.slice(2),'PRIVATE','01700000890','ব্ল্যাকলিস্ট','৳']) assert(!printed.includes(hidden));
  await page.emulateMedia({media:'screen'});
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  assert.equal(await sheet.count(),0);
  assert.equal(await find('html.packing-open').count(),0);
  assert.equal(await draft.inputValue(),'খসড়া');
  for(const id of ids) assert(await pick(id).isChecked());
  await open.tap();
  assert.equal(await dialog.locator('input:checked').count(),0);
  await dialog.locator('[data-pk-close]').tap();
  await dialog.waitFor({state:'detached'});
  for(const id of ids.slice(0,2)) await pick(id).uncheck();
  await open.tap();
  assert.equal(await dialog.locator('[data-pk-print]').count(),0);
  assert.match(await dialog.innerText(),/২টি অর্ডার বাদ/);
  await page.keyboard.press('Escape');
  assert.deepEqual(requests,[]);
  console.log('PASS',device,'web + manual packing, sizes, exclusions, private print, draft and order selection retained');
}
runDevices(packing).catch(error=>{console.error(error);process.exitCode=1;});
