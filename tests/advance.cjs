// Run with the disposable mobile harness and local courier fixtures only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function advance(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const size = page.viewportSize();
  const ref = device.startsWith('iPhone') ? 'IOS-437' : 'PIX-516';
  const writes = [];
  page.on('request',request=>{
    if (new URL(request.url()).pathname==='/api/admin/advance') writes.push(request.postDataJSON());
  });
  const money = value=>'৳'+value.toLocaleString('bn-BD');

  async function layout(step) {
    for (const width of [320,390,1350,size.width]) {
      await page.setViewportSize({width,height:width>=840 ? 900 : size.height});
      const clipped = await page.evaluate(async()=>{
        await document.fonts.ready;
        const issues = document.documentElement.scrollWidth>innerWidth+1 ? ['page'] : [];
        for (const el of document.querySelectorAll('#advanceDialog,#advanceForm button,#orders [data-advance],.advance-due,.advance-paid')) {
          if (el.clientWidth && el.scrollWidth>el.clientWidth+1) issues.push(el.id||el.className);
        }
        return issues;
      });
      assert.deepEqual(clipped,[],device+' '+step+' '+width+' '+clipped);
      if (process.env.MAHERA_SHOTS && [320,1350].includes(width)) {
        await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-advance-'+step+width+'.png'),scale:'css'});
      }
    }
  }

  await page.goto('/muslima-set#order');
  await find('button[data-fit="2"]').tap();
  await find('#pd-form [name=name]').fill('অগ্রিম যাচাই');
  await find('#pd-form [name=phone]').fill('০১৭০০০০০০০০');
  await find('#pd-form [name=address]').fill('পরীক্ষার ঠিকানা, ঢাকা');
  const checkout = page.waitForResponse('**/api/order');
  await find('.pd-submit').tap();
  const {id,total} = await (await checkout).json();
  await find('.pd-receipt').waitFor();
  await page.goto('/admin/web-orders');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  const row = find('#orders .order').filter({hasText:id});
  const trigger = row.locator('[data-advance]');
  const form = find('#advanceForm');
  const amount = form.locator('[name=amount]');
  const method = form.locator('[name=method]');
  const transaction = form.locator('[name=transactionId]');
  const verified = form.locator('[name=verified]');
  const save = form.locator('[type=submit]');
  const balance = form.locator('output');
  const paid = row.locator('.advance-paid');
  const due = row.locator('.advance-due');
  async function update(button,remaining) {
    const posted = page.waitForResponse('**/api/admin/advance');
    const refreshed = page.waitForResponse('**/api/orders');
    await button.tap();
    assert.equal((await (await posted).json()).due,remaining);
    await (await refreshed).finished();
    await find('#orders[aria-busy=false]').waitFor();
    await find('#advanceDialog[open]').waitFor({state:'detached'});
  }
  await trigger.press('Enter');
  await amount.waitFor();
  await amount.press('Escape');
  await find('#advanceDialog[open]').waitFor({state:'detached'});
  assert.equal(writes.length,0);
  await trigger.tap();
  await amount.fill(String(total+1));
  await method.selectOption('bkash');
  await transaction.fill('xy');
  assert(!await amount.evaluate(input=>input.checkValidity()));
  assert(!await transaction.evaluate(input=>input.checkValidity()));
  assert(await save.isDisabled());
  await transaction.fill(ref.toLowerCase());
  await verified.check();
  await amount.fill('৫০০');
  assert(!await verified.isChecked());
  assert.equal(await balance.innerText(),money(total-500));
  await verified.check();
  await layout('verify');
  await update(save,total-500);
  assert.deepEqual(writes[0],{id,version:0,amount:500,method:'bkash',transactionId:ref,verified:true});
  await page.goto('/admin/all-orders');
  await paid.waitFor();
  assert((await paid.innerText()).includes(money(500)));
  assert((await due.innerText()).includes(money(total-500)));
  assert(!(await row.innerText()).includes(ref));
  await layout('paid');
  await row.locator('[data-sticker]').tap();
  await find('#stickerPrint:enabled').waitFor();
  const label = await find('#stickerSheets').textContent();
  assert(label.includes('Advance') && !label.includes(ref));
  // The printable sheets are hidden on screen. Read the print DOM, not its visible innerText.
  assert.equal(await find('#stickerSheets .sl-due').textContent(),'Due৳'+(total-500).toLocaleString('en-US'));
  await find('#stickerClose').tap();

  await trigger.tap();
  assert.equal(await transaction.inputValue(),ref);
  assert(await save.isDisabled());
  await amount.fill(String(total));
  await method.selectOption('nagad');
  await transaction.fill('NG-'+ref);
  await verified.check();
  assert.equal(await balance.innerText(),money(0));
  await layout('correct');
  await update(save,0);
  assert.equal(writes[1].version,1);
  assert((await due.innerText()).includes(money(0)));
  await page.reload();
  await trigger.tap();
  assert.equal(await method.inputValue(),'nagad');
  page.once('dialog',dialog=>dialog.dismiss());
  await form.locator('[data-void]').tap();
  assert.equal(writes.length,2);
  page.once('dialog',dialog=>dialog.accept());
  await update(form.locator('[data-void]'),total);
  assert.deepEqual(writes[2],{id,action:'void',version:2});
  assert.equal(await paid.count(),0);
  assert((await due.innerText()).includes(money(total)));
  assert.equal(writes.length,3);
  console.log('PASS',device,'web advance, explicit verification, keyboard cancel, sticker COD, correction and confirmed void');
}
runDevices(advance).catch(error=>{console.error(error);process.exitCode=1;});
