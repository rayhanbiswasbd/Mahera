'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function manualPrice(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const form = find('#manualForm');
  const field = name=>form.locator('[name='+name+']');
  const submit = form.locator('button[type=submit]');
  const lines = form.locator('[data-line]');
  const pick = form.locator('[data-pick="sanzida-set"]');
  const price = n=>lines.nth(n).locator('input[data-price]');
  const money = amount=>'৳'+amount.toLocaleString('bn-BD');
  const screen = page.viewportSize();

  await page.goto('/admin/new-order');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await form.waitFor();
  const product = await page.evaluate(async()=>(await api('admin/site')).site.products.find(p=>p.slug==='sanzida-set'));
  const [full,other] = product.variants;
  const size = product.sizes[0];
  await pick.tap();
  await lines.first().locator('[data-size]').selectOption(size);
  assert.equal(await price(0).inputValue(),String(full.price));
  await lines.first().locator('[data-price-step="1"]').press('Enter');
  assert.equal(await find('#manualSubtotal').innerText(),money(full.price+1));
  await lines.first().locator('[data-price-step="-1"]').tap();
  assert.equal(await price(0).inputValue(),String(full.price));
  for (const value of ['','0','1000001','15.5']) {
    await price(0).fill(value);
    assert(await submit.isDisabled(),'Invalid price '+value);
    assert.equal(await find('#manualDue').innerText(),'—');
    assert.equal(await price(0).getAttribute('aria-invalid'),'true');
  }
  for (const value of ['1','1000000']) {
    await price(0).fill(value);
    assert(await submit.isEnabled());
    assert.equal(await find('#manualSubtotal').innerText(),money(Number(value)));
    const step = value==='1' ? '-1' : '1';
    assert(await lines.first().locator('[data-price-step="'+step+'"]').isDisabled());
  }
  await lines.first().locator('[data-price-reset]').tap();
  assert.equal(await price(0).inputValue(),String(full.price));
  assert(await lines.first().locator('[data-price-reset]').isHidden());
  assert.equal(await lines.first().locator('.mo-price-info span').textContent(),'');
  await price(0).fill('২৪৫০');
  await lines.first().locator('[data-qty]').fill('2');
  assert.equal(await find('#manualSubtotal').innerText(),money(4900));

  // A repeated SKU can be collapsed only when both selling prices agree.
  await pick.tap();
  await lines.nth(1).locator('[data-size]').selectOption(size);
  assert(await submit.isDisabled());
  await price(1).fill('2450');
  assert(await submit.isEnabled());
  await pick.tap();
  await price(2).fill('1800');
  await lines.nth(2).locator('[data-variant]').selectOption('1');
  assert.equal(await price(2).inputValue(),String(other.price));
  await price(2).fill('1555');
  await lines.nth(2).locator('[data-price-reset]').tap();
  assert.equal(await price(2).inputValue(),String(other.price));
  await field('fee').fill('80');
  await field('discount').fill('100');
  const total = 3*2450+other.price+80-100;
  await field('advance').fill(String(total+1));
  assert(await submit.isDisabled());
  await field('advance').fill('500');
  assert.equal(await find('#manualTotal').innerText(),money(total));
  assert.equal(await find('#manualDue').innerText(),money(total-500));

  for (const width of [320,375,390,430,768,841,1024,1280,1350]) {
    await page.setViewportSize({width,height:850});
    const bad = await page.evaluate(async()=>{
      await document.fonts.ready;
      return [...document.querySelectorAll('html,#manualForm,#manualLines,[data-line],.mo-line-inputs,[data-price]')]
        .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.id || el.className || el.tagName);
    });
    assert.deepEqual(bad,[],device+' price controls overflow at '+width);
    if (process.env.MAHERA_SHOTS && [320,390,1350].includes(width)) {
      await lines.first().evaluate(line=>line.scrollIntoView({block:'center',behavior:'instant'}));
      await lines.first().screenshot({
        path:path.join(process.env.MAHERA_SHOTS,device+'-manual-price-'+width+'.png'),scale:'css'
      });
    }
  }
  await page.setViewportSize(screen);
  await field('name').fill('নমুনা ক্রেতা');
  await field('address').fill('মিরপুর, ঢাকা');
  await field('phone').fill(device.startsWith('iPhone')?'01700000701':'01700000702');
  const sent = page.waitForResponse('**/api/admin/orders');
  await submit.tap();
  const response = await sent;
  assert.deepEqual(response.request().postDataJSON().items,[
    {slug:product.slug,variant:0,size,quantity:3,priceOverride:2450},
    {slug:product.slug,variant:1,size:'',quantity:1}
  ]);
  const receipt = await response.json();
  assert.equal(receipt.total,total);
  assert.equal(receipt.due,total-500);
  await find('#orders .order').filter({hasText:receipt.id}).waitFor();
  const saved = await page.evaluate(async id=>(await api('orders',{q:id})).orders[0],receipt.id);
  assert.equal(saved.unitPrice,2450);
  assert.equal(saved.total,total);
  assert.equal(saved.due,total-500);
  assert.deepEqual(saved.manual.items.map(line=>[line.unitPrice,line.quantity]),[[2450,3],[other.price,1]]);
  console.log('PASS',device,'manual price controls, Bengali digits, grouping, package reset, totals and saved receipt');
}

runDevices(manualPrice).catch(error=>{console.error(error);process.exitCode=1;});
