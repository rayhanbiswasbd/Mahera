// Exercise the actual checkout, owner console and public lookup on one disposable order.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function commerce(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const tap = selector=>find(selector).tap();
  const fill = (selector,value)=>find(selector).fill(value);
  const code = device.startsWith('iPhone') ? 'TESTIOS' : 'TESTDROID';
  const type = code==='TESTIOS' ? 'return' : 'exchange';
  const size = page.viewportSize();
  async function layout(label) {
    for (const width of [320,375,840,1024,1350,size.width]) {
      await page.setViewportSize({width,height:width>=840 ? 900 : size.height});
      const issues = await page.evaluate(async()=>{
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const list = document.documentElement.scrollWidth>innerWidth+1 ? ['page'] : [];
        for (const el of document.querySelectorAll('#returns button,#coupons button,#trackingForm button,.pd-coupon button')) {
          if (el.clientWidth && el.scrollWidth>el.clientWidth+2) list.push(el.innerText);
        }
        return list;
      });
      assert.deepEqual(issues,[],label+' width '+width+' '+issues);
      if (process.env.MAHERA_SHOTS && [320,1350,size.width].includes(width)) {
        await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-'+label+width+'.png'),scale:'css'});
      }
    }
  }
  await page.goto('/admin');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await fill('#auth [name=key]',fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await fill('#auth [name=repeat]',password);
  }
  await fill('#auth [name=password]',password);
  await tap('#auth button');
  await tap('#dashboard [data-view=coupons]');
  await fill('#couponForm [name=code]',code);
  await fill('#couponForm [name=amount]','10');
  await fill('#couponForm [name=maxUses]','2');
  await tap('#couponForm [type=submit]');
  await find('.coupon-item[data-code='+code+']').waitFor();
  await layout('coupons');
  const card = find('.coupon-item[data-code='+code+']');
  await card.locator('[data-coupon-toggle]').tap();
  await card.locator('[data-coupon-toggle]').filter({hasText:'চালু করুন'}).waitFor();
  await card.locator('[data-coupon-toggle]').tap();
  await card.locator('[data-coupon-toggle]').filter({hasText:'বন্ধ করুন'}).waitFor();
  await page.goto('/');
  await tap('#menu-button');
  await tap('#mobile-panel .panel-track');
  await find('#trackingForm[aria-busy=false]').waitFor();
  await page.goto('/muslima-set#order');
  await tap('button[data-fit="2"]');
  await fill('#pd-coupon',code.toLowerCase());
  await find('#pd-coupon').press('Enter');
  await find('#pd-discount:not([hidden])').waitFor();
  assert.equal(await find('#pd-total').innerText(),'৳২,২০৫');
  await tap('#pd-plus');
  await page.waitForFunction(()=>document.getElementById('pd-total').textContent==='৳৪,৪১০');
  await tap('#pd-apply');
  assert.equal(await find('#pd-total').innerText(),'৳৪,৯০০');
  await fill('#pd-coupon',code);
  await tap('#pd-apply');
  await find('#pd-discount:not([hidden])').waitFor();
  await find('#pd-coupon').evaluate(el=>el.scrollIntoView({block:'center'}));
  await layout('checkout');
  assert.equal(await find('#pd-coupon').inputValue(),code);
  assert.equal(await find('#pd-total').innerText(),'৳৪,৪১০');
  await fill('#pd-form [name=name]','পরীক্ষা গ্রাহক');
  await fill('#pd-form [name=phone]','০১৭০০০০০০০০');
  await fill('#pd-form [name=address]','ব্যক্তিগত ঠিকানা, ঢাকা');
  await tap('.pd-submit');
  const id = await find('.pd-receipt b').first().innerText();
  assert.match(await find('.pd-receipt').innerText(),/৪,৪১০/);
  await tap('.pd-track-order');
  async function track() {
    await find('#trackingForm[aria-busy=false]').waitFor();
    assert.equal(await find('#trackingForm [name=id]').inputValue(),id);
    assert.equal(await find('#trackingForm [name=phone]').inputValue(),'');
    await fill('#trackingForm [name=phone]','০১৭০০০০০০০০');
    await tap('#trackingForm [type=submit]');
    await find('#trackingResult:not([hidden])').waitFor();
    assert.equal(await find('#trackingTotal').innerText(),'৳৪,৪১০');
    assert(!page.url().includes(id) && !page.url().includes('?'));
    assert(!/ব্যক্তিগত|DUMMY|01700000000/.test(await find('#trackingResult').innerText()));
  }
  await track();
  await layout('tracking');
  await tap('#trackingReset');
  assert.equal(await find('#trackingId').textContent(),'');
  await page.goto('/admin/all-orders');
  const row = find('#orders .order').filter({hasText:id});
  await row.locator('[data-invoice]').tap();
  assert((await row.locator('.order-meta').innerText()).includes(code));
  await row.locator('[data-sticker]').tap();
  await find('#stickerPrint:enabled').waitFor();
  const bill = await find('#stickerSheets').textContent();
  assert.match(bill,/Discount/);
  assert.match(bill,/4,?410/);
  await tap('#stickerClose');
  await row.locator('[data-status]').selectOption('delivered');
  await row.locator('[data-start-return]').waitFor({state:'attached'});
  await row.locator('[data-invoice]').tap();
  await row.locator('[data-start-return]').tap();
  const form = find('#returnCreate');
  await form.locator('[name=type]').selectOption(type);
  await form.locator('[name=reason]').fill('ব্যক্তিগত কারণ');
  if (type==='exchange') await form.locator('[name=replacement]').fill('বড় সাইজ');
  await layout('request');
  await form.locator('button[type=submit]').tap();
  const ticket = find('#returns .rt-case').filter({hasText:id});
  await ticket.locator('[data-next=approved]').tap();
  await ticket.locator('[data-next=received]').tap();
  await ticket.locator('[name=refund]').fill(type==='exchange'?'0':'4410');
  await ticket.locator('[name=reference]').fill('DUMMY-123');
  await layout('received');
  page.once('dialog',dialog=>dialog.accept());
  await ticket.locator('[data-next=completed]').tap();
  await ticket.locator('text=DUMMY-123').waitFor();
  await page.goto('/order/track');
  await track();
  assert.equal(await find('#serviceType').innerText(),type==='exchange'?'এক্সচেঞ্জ':'রিটার্ন');
  assert.equal(await find('#serviceState').innerText(),'সম্পন্ন হয়েছে');
  await layout('tracked');
  console.log('PASS',device,'coupon, quantity change, net total, tracking, sticker, '+type+' workflow, final private tracking');
}
runDevices(commerce).catch(error=>{console.error(error);process.exitCode=1;});
