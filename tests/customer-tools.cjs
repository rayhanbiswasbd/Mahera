// Local SQLite, test order and offline transport only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function customerTools(page,device,tmp,password) {
  const find = query=>page.locator(query);
  const size = page.viewportSize();
  const phone = device.startsWith('iPhone')?'01700000441':'01700000442';
  const note = 'আবার কল করুন <টেস্ট>';
  const reason = 'বারবার ফেরত <test>';
  async function layout(step) {
    for (const width of [320,1350,size.width]) {
      await page.setViewportSize({width,height:width>=840?900:size.height});
      const issues = await page.evaluate(async()=>{
        await document.fonts.ready;
        const bad = document.documentElement.scrollWidth>innerWidth+1?['page']:[];
        for (const el of document.querySelectorAll('#customerDialog,#customerDialog form,.customer-action,#clientSearch')) {
          if (el.clientWidth && el.scrollWidth>el.clientWidth+1) bad.push(el.className||el.id);
        }
        return bad;
      });
      assert.deepEqual(issues,[],device+' '+step+' '+width+' '+issues);
      if (process.env.MAHERA_SHOTS && width!==size.width) {
        await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-customer-'+step+width+'.png'),scale:'css'});
      }
    }
  }

  await page.goto('/muslima-set#order');
  await find('button[data-fit="2"]').tap();
  await find('#pd-form [name=name]').fill('কাস্টমার যাচাই');
  await find('#pd-form [name=phone]').fill(phone);
  await find('#pd-form [name=address]').fill('পরীক্ষার ঠিকানা, ঢাকা');
  const checkout = page.waitForResponse('**/api/order');
  await find('.pd-submit').tap();
  const {id} = await (await checkout).json();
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
  const trigger = row.locator('[data-customer-tools]');
  await trigger.press('Enter');
  await find('#customerDialog [name=outcome]').selectOption('callback');
  await find('#customerDialog [name=followUp]').fill('2098-05-01');
  await find('#customerDialog [name=note]').fill(note);
  await layout('call');
  await find('[data-action=call] button').tap();
  await trigger.filter({hasText:'১'}).waitFor();
  await trigger.tap();
  assert((await find('[data-calls]').innerText()).includes(note));
  await find('#customerDialog summary').tap();
  await find('#customerDialog [name=reason]').fill(reason);
  await find('[data-action=block] button').tap();
  await row.locator('.customer-action.customer-blocked').waitFor();
  await layout('order');
  await page.goto('/admin/all-orders');
  await row.locator('.ct-blocked').waitFor();
  assert.equal(await row.locator('[data-book]').count(),0);
  await page.emulateMedia({media:'print'});
  for (const selector of ['.customer-action','.ct-blocked']) {
    assert.equal(await row.locator(selector).evaluate(el=>getComputedStyle(el).display),'none');
  }
  await page.emulateMedia({media:'screen'});
  await page.goto('/admin/new-order');
  await find('#manual input[name=phone]').fill(phone);
  await find('#manualHistory .customer-blocked').waitFor();
  await page.goto('/admin/customers');
  await find('[data-block-filter]').tap();
  const client = find('#clientRows [data-client]').filter({hasText:phone});
  await client.locator('.customer-blocked').waitFor();
  await find('[data-block-filter][aria-pressed=true]').waitFor();
  await layout('directory');
  await client.tap();
  const memo = find('#clientNote textarea');
  await memo.fill('খসড়া নোট');
  await find('[data-profile-tools]').tap();
  assert((await find('#customerDialog [data-action=unblock]').innerText()).includes(reason));
  await layout('history');
  await page.keyboard.press('Escape');
  await find('#customerDialog').waitFor({state:'detached'});
  await find('[data-profile-tools]').press('Enter');
  page.once('dialog',dialog=>dialog.accept());
  await find('[data-action=unblock] button').tap();
  await find('#customerDialog').waitFor({state:'detached'});
  assert.equal(await memo.inputValue(),'খসড়া নোট');
  assert.equal(await find('[data-profile-tools].customer-blocked').count(),0);
  await memo.fill('');
  await find('[data-client-back]').tap();
  await find('#clientRows .insight-empty').waitFor();
  await page.goto('/admin/web-orders');
  await trigger.filter({hasText:'১'}).waitFor();
  assert.equal(await row.locator('.customer-action.customer-blocked').count(),0);
}

runDevices(customerTools).catch(error=>{console.error(error);process.exitCode=1;});
