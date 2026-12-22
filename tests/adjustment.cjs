// Real owner pages and a fresh SQLite database, isolated by the mobile fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function adjustment(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const size = page.viewportSize();
  const exchange = device.startsWith('Pixel');
  await page.goto('/admin/returns');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await find('#returnLookup').waitFor();
  const {id,sku,other,profit,stock} = await page.evaluate(async exchange=>{
    const requestId = ()=>crypto.randomUUID().replaceAll('-','');
    const catalog = await api('admin/site');
    const product = catalog.site.products.find(p=>p.slug==='sanzida-set');
    const {today,stock} = await api('admin/business');
    const pick = i=>stock.find(item=>item.slug===product.slug && item.size===product.sizes[i]
      && item.variant===product.variants[0].name).sku;
    const sku = pick(0), other = pick(1);
    for (const key of [sku,other]) {
      await api('admin/business',{requestId:requestId(),kind:'purchase',date:today,sku:key,quantity:2,
        unitCost:key===sku?300:250,supplier:'Test'});
    }
    const {id} = await api('admin/orders',{requestId:requestId(),revision:catalog.revision,mode:'approved',
      name:'রিটার্ন পরীক্ষা',phone:'01900000999',address:'Test address, Dhaka',zone:'inside',
      fee:80,discount:0,advance:0,items:[{slug:product.slug,variant:0,size:product.sizes[0],quantity:2}]});
    await api('status',{id,status:'delivered'});
    const post = body=>api('admin/returns',body);
    const ticket = await post({action:'create',orderId:id,orderStatus:'delivered',revision:0,
      type:exchange?'exchange':'return',quantities:[2],reason:'Test',replacement:exchange?'Size change':''});
    await post({action:'update',id:ticket.id,from:'requested',status:'approved'});
    await post({action:'update',id:ticket.id,from:'approved',status:'received'});
    await post({action:'update',id:ticket.id,from:'received',status:'completed',refund:100,reference:'Test reference'});
    const report = await api('admin/business');
    return {id,sku,other,profit:report.summary.profit,stock:report.stock.find(s=>s.sku===sku).onHand};
  },exchange);
  assert.notEqual(profit,null);
  await find('[data-rt-reload]').tap();
  const card = find('.rt-case').filter({hasText:id});
  const summary = card.locator('.rt-account > summary');
  const form = card.locator('.rt-adjust');
  const submit = async selector=>{
    page.once('dialog',dialog=>dialog.accept());
    await form.locator(selector).tap();
  };
  await summary.press('Enter');
  await form.locator('[name=resalable]').fill('1');
  assert.match(await form.innerText(),/ক্ষতিগ্রস্ত ১টি/);
  if (exchange) await form.locator('[name=replacementSku]').selectOption(other);
  await form.locator('[name=expense]').fill('30');
  for (const width of [320,390,1350,size.width]) {
    await page.setViewportSize({width,height:width>=840 ? 900 : size.height});
    const issues = await page.evaluate(async()=>{
      await document.fonts.ready;
      const list = document.documentElement.scrollWidth>innerWidth+1 ? ['page'] : [];
      for (const el of document.querySelectorAll('.rt-adjust button,.rt-adjust input')) {
        if (el.clientWidth && el.scrollWidth>el.clientWidth+2) list.push(el.name||el.textContent);
      }
      return list;
    });
    assert.deepEqual(issues,[],device+' width '+width);
    if (process.env.MAHERA_SHOTS && [320,1350].includes(width)) {
      await form.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-adjustment-'+width+'.png'),scale:'css'});
    }
  }
  await submit('button.primary');
  await summary.locator('.rt-posted').waitFor();
  const report = ()=>page.evaluate(()=>api('admin/business'));
  const posted = await report();
  assert.equal(posted.stock.find(s=>s.sku===sku).onHand,stock+1);
  assert.equal(posted.summary.profit,profit+300-100-30-(exchange?500:0));
  // A write-off may consume the last unit just returned. Its cost
  // must come from that receipt without invalidating the original sale.
  const writtenOff = await page.evaluate(async sku=>{
    const requestId = ()=>crypto.randomUUID().replaceAll('-','');
    const date = (await api('admin/business')).today;
    const {id} = await api('admin/business',{requestId:requestId(),date,kind:'adjustment',sku,
      quantity:-1,note:'Test write-off'});
    const {summary} = await api('admin/business');
    await api('admin/business',{requestId:requestId(),date,kind:'void',entryId:id,note:'Reset fixture'});
    return summary;
  },sku);
  assert.equal(writtenOff.profit,posted.summary.profit-300);
  assert.equal(writtenOff.missing,0);
  await summary.tap();
  await form.locator('[name=note]').fill('ভুল হিসাব');
  await submit('[data-undo]');
  await summary.filter({hasText:'বাকি আছে'}).waitFor();
  await summary.tap();
  await card.locator('.rt-audit summary').tap();
  assert.match(await card.innerText(),/ভুল হিসাব/);
  const undone = await report();
  assert.equal(undone.summary.profit,profit);
  assert.equal(undone.stock.find(s=>s.sku===sku).onHand,stock);
  await page.goto('/admin/profit');
  await find('#bizProfit').waitFor();
  await find('#business [data-view=returns]').tap();
  await find('#returnLookup').waitFor();
  console.log('PASS',device,exchange?'exchange':'return','adjustment, profit, stock, keyboard, undo and audit');
}
runDevices(adjustment).catch(error=>{console.error(error);process.exitCode=1;});
