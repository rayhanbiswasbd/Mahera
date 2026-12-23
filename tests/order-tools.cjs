'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function orderTools(page, device, tmp, password) {
  const find = selector=>page.locator(selector);
  const dialog = find('#orderTools');
  const shot = async name=>{
    if (process.env.MAHERA_SHOTS) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-order-'+name+'.png'),scale:'css'
    });
  };
  const fits = async ()=>{
    assert(await dialog.evaluate(node=>{
      const rect = node.getBoundingClientRect();
      const pane = node.querySelector('.ot-body');
      return rect.left>=0 && rect.right<=innerWidth && rect.bottom<=innerHeight+1 &&
        pane.scrollWidth<=pane.clientWidth+1 && node.scrollWidth<=node.clientWidth+1;
    }), 'order detail must fit');
  };
  await page.goto('/admin/all-orders');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await find('#orders').waitFor();
  const id = await page.evaluate(async ()=>{
    const {site,revision} = await api('admin/site');
    const product = site.products.find(p=>p.slug==='sanzida-set');
    const data = {revision,requestId:crypto.randomUUID().replaceAll('-',''),slug:product.slug,variant:0,
      quantity:2,size:product.sizes[0],name:'তাসনিম আক্তার',phone:'01700000689',zone:'inside',
      address:'পরীক্ষা রোড, ঢাকা <b>PRIVATE</b>',total:product.variants[0].price*2+site.insideFee};
    const {id} = await api('order',data);
    await api('admin/review',{action:'on_hold',rows:[{id,status:'new',version:0}]});
    return id;
  });
  await page.reload();
  const row = find('#orders .order').filter({hasText:id});
  const open = row.locator('[data-order-tools]');
  await open.waitFor();
  const viewport = page.viewportSize();
  const customer = row.locator('.order-customer');
  for (const width of [1280,1051,841,641,320]) {
    await page.setViewportSize({width,height:800});
    const fitsRow = await customer.evaluate(async cell=>{
      await document.fonts.ready;
      const [details,calls] = cell.querySelectorAll('.order-shortcuts button');
      const a = details.getBoundingClientRect(), b = calls.getBoundingClientRect();
      const bounds = cell.getBoundingClientRect();
      return Math.abs(a.top-b.top)<1 && a.right<b.left && a.left>=bounds.left && b.right<=bounds.right+1 &&
        [details,calls].every(el=>el.scrollWidth<=el.clientWidth+1) &&
        (innerWidth>840 ? a.height<=36 : Math.min(a.height,b.height)>=44);
    });
    assert(fitsRow,device+' customer shortcuts must share one row at '+width);
  }
  await page.setViewportSize(viewport);
  await row.locator('[data-pick]').check();
  if (!await find('#orders [data-pick]:not(:checked)').count()) {
    await find('#courierActions[open] [data-ca=close]').tap();
  }
  await find('#search [name=q]').fill('অসমাপ্ত');
  await page.evaluate(()=>{
    // Never touch the system clipboard from tests.
    window.copies = [];
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{
      if (window.denyCopy) throw Error('denied');
      window.copies.push(value);
    }}});
  });
  const writes = [];
  page.on('request', req=>{
    const route = new URL(req.url()).pathname;
    if (req.method()==='POST' && !['/api/orders','/api/admin/order-history','/api/steadfast/poll','/api/admin/fraud-retry'].includes(route)) writes.push(route);
  });
  await open.press('Enter');
  await find('#otDetails').waitFor();
  assert.equal(await dialog.getAttribute('aria-labelledby'),'otTitle');
  assert.match(await dialog.innerText(),/স্থগিত/);
  assert.match(await dialog.innerText(),/<b>PRIVATE<\/b>/);
  assert.equal(await find('.ot-contact b').count(),0);
  await fits();
  await shot('details');
  assert.equal(await page.evaluate(()=>window.copies.length),0);
  await find('#otCopyId').tap();
  assert.equal(await page.evaluate(()=>window.copies.pop()),id);
  assert.match(await find('#otCopyNote').innerText(),/নম্বর কপি হয়েছে/);
  const tab = id=>dialog.locator('[aria-controls="'+id+'"]');
  await tab('otHistory').press('Enter');
  await find('#otHistory').waitFor();
  const rows = await find('.ot-history li').allTextContents();
  assert.equal(rows.length,2);
  assert.match(rows[0],/যাচাই চলছে → স্থগিত/);
  assert.match(rows[1],/অর্ডার তৈরি/);
  await fits();
  await shot('history');
  await tab('otMessage').tap();
  assert.equal(await page.evaluate(()=>window.copies.length),0);
  for (const kind of ['status','track','contact']) {
    await find('#otTemplate').selectOption(kind);
    const preview = await find('#otText').inputValue();
    assert(preview.includes(id));
    assert.doesNotMatch(preview,/01700000689|তাসনিম|PRIVATE|স্থগিত|127\.0\.0\.1|https?:\/\//);
    if (kind==='status') assert.match(preview,/অর্ডার পেয়েছি/);
    if (kind==='track') assert.match(preview,/ট্র্যাকিং/);
    await find('#otCopy').tap();
    assert.equal(await page.evaluate(()=>window.copies.at(-1)),preview);
    assert.match(await find('#otFeedback').innerText(),/কপি হয়েছে/);
  }
  await page.evaluate(()=>window.denyCopy=true);
  await find('#otCopy').tap();
  assert.match(await find('#otFeedback').innerText(),/নির্বাচন/);
  assert(await find('#otText').evaluate(t=>t.selectionStart===0 && t.selectionEnd===t.value.length));
  await page.setViewportSize({width:320,height:568});
  await fits();
  await shot('compact');
  await find('#otCopyId').tap();
  assert.equal(await page.evaluate(()=>getSelection().toString()),id);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  assert(await open.evaluate(b=>b===document.activeElement));
  assert.equal(await find('#search [name=q]').inputValue(),'অসমাপ্ত');
  assert(await row.locator('[data-pick]').isChecked());
  assert.deepEqual(writes,[]);

  // Update after the list was loaded. Opening the order must re-read its real status.
  await page.evaluate(id=>api('status',{id,status:'delivered'}),id);
  await open.tap();
  await find('#otDetails').waitFor();
  assert.match(await dialog.innerText(),/ডেলিভারি হয়েছে/);
  assert.doesNotMatch(await dialog.innerText(),/বাকি/);
  await fits();
  await page.setViewportSize({width:1280,height:850});
  await fits();
  await shot('wide');
  await tab('otHistory').tap();
  assert.equal(await find('.ot-history li').count(),3);
  await dialog.locator('header button').tap();
  await dialog.waitFor({state:'detached'});
  assert.deepEqual(writes,['/api/status']);
  console.log('PASS',device,'real status refresh, private history, three customer templates, clipboard fallback, width, keyboard and focus');
}

runDevices(orderTools).catch(error=>{console.error(error);process.exitCode=1;});
