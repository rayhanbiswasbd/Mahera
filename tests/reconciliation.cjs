// Disposable server, no external requests or actual courier statements.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function reconciliation(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const size = page.viewportSize();
  const actions = [];
  page.on('request',request=>{
    if (new URL(request.url()).pathname==='/api/admin/reconciliation') actions.push(request.postDataJSON().action);
  });
  async function layout(stage) {
    for (const width of [320,390,1350,size.width]) {
      await page.setViewportSize({width,height:width>840?900:size.height});
      const issues = await page.evaluate(async()=>{
        await document.fonts.ready;
        const problems = document.documentElement.scrollWidth>innerWidth+1?['page']:[];
        for (const el of document.querySelectorAll('#statementDialog,#statementDialog button,#statementDialog table,#reconciliation')) {
          if (el.clientWidth && el.scrollWidth>el.clientWidth+1) problems.push(el.tagName);
        }
        return problems;
      });
      assert.deepEqual(issues,[],device+' '+stage+' '+width);
      if (process.env.MAHERA_SHOTS && [320,1350].includes(width)) {
        await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-reconcile-'+stage+width+'.png'),scale:'css'});
      }
    }
  }

  await page.goto('/muslima-set#order');
  await find('button[data-fit="2"]').tap();
  await find('#pd-form [name=name]').fill('কুরিয়ার যাচাই');
  await find('#pd-form [name=phone]').fill('০১৭০০০০০০০০');
  await find('#pd-form [name=address]').fill('পরীক্ষার ঠিকানা, ঢাকা');
  const checkout = page.waitForResponse('**/api/order');
  await find('.pd-submit').tap();
  const {id,total} = await (await checkout).json();
  await find('.pd-receipt').waitFor();
  await page.goto('/admin/all-orders');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  const order = find('#orders .order').filter({hasText:id});
  await order.locator('[data-invoice]').tap();
  await order.locator('[data-status]').selectOption('delivered');
  await order.locator('[data-start-return]').waitFor({state:'attached'});
  await find('#orders[aria-busy=false]').waitFor();

  await page.goto('/admin/payments');
  const open = find('#reconciliation button');
  const dialog = find('#statementDialog[open]');
  const csv = dialog.locator('textarea');
  const preview = dialog.locator('[data-preview]');
  const confirm = dialog.locator('[data-post]');
  await open.press('Enter');
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await open.tap();
  await csv.fill('invoice,amount,fee\n'+id+',10,0');
  await layout('editor');
  await preview.tap();
  await dialog.locator('tr[data-state=mismatch]').waitFor();
  assert.equal(await confirm.isVisible(),false);
  await dialog.locator('[data-statement-edit]').tap();
  const ref = device.startsWith('iPhone')?'CSV-IOS':'CSV-PIXEL';
  const text = 'invoice,amount,fee,reference\n'+id+','+(total-100)+',১০০,'+ref+'\nUNKNOWN,9,1,"<b>text</b>"';
  await dialog.locator('[type=file]').setInputFiles({name:'receipt.csv',mimeType:'text/csv',buffer:Buffer.from(text)});
  await page.waitForFunction(text=>document.querySelector('#statementDialog textarea').value===text,text);
  await preview.press('Enter');
  await dialog.locator('tr[data-state=ready]').waitFor();
  assert.match(await dialog.locator('tr[data-state=unknown]').innerText(),/<b>text<\/b>/);
  assert.deepEqual(actions,['preview','preview']);
  await layout('preview');
  await confirm.press('Enter');
  await dialog.waitFor({state:'detached'});
  await find('#bizHistory').getByText(ref,{exact:false}).waitFor();
  await open.tap();
  await csv.fill(text);
  await preview.tap();
  await dialog.locator('tr[data-state=settled]').waitFor();
  assert.equal(await confirm.isVisible(),false);
  await dialog.locator('[data-dismiss]').tap();
  await dialog.waitFor({state:'detached'});
  assert.deepEqual(actions,['preview','preview','confirm','preview']);
}

runDevices(reconciliation).catch(error=>{console.error(error);process.exitCode=1;});
