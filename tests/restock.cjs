'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function restock(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const size = page.viewportSize();
  const open = find('#restock button');
  const modal = find('#restockPlan[open]');
  const rows = modal.locator('tbody tr');
  const qty = n=>rows.nth(n).locator('[data-restock-qty]');
  const extra = modal.locator('#restockExtra');
  const csv = modal.locator('#restockCsv');
  const plan = ()=>rows.locator('[data-restock-qty]').evaluateAll(nodes=>nodes.map(n=>n.value));
  async function layout() {
    for (const width of [320,390,1350,size.width]) {
      await page.setViewportSize({width,height:width>840?900:size.height});
      const issues = await page.evaluate(async()=>{
        await document.fonts.ready;
        const problems = document.documentElement.scrollWidth>innerWidth+1?['page']:[];
        for (const el of document.querySelectorAll('#restock,#restockPlan,#restockPlan .restock-body,#restockPlan input,#restockPlan button')) {
          if (el.clientWidth && el.scrollWidth>el.clientWidth+1) problems.push(el.tagName);
        }
        return problems;
      });
      assert.deepEqual(issues,[],device+' '+width);
      if (process.env.MAHERA_SHOTS && [320,1350].includes(width)) {
        await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-restock-'+width+'.png'),scale:'css'});
      }
    }
  }

  await page.goto('/admin/stock');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await open.waitFor();
  assert(await open.isDisabled());

  // Simulate four tracked SKUs on a real disposable report, including an
  // oversubscribed size, one at the threshold and one from the old catalog.
  const writes = [];
  page.on('request',request=>{
    if (request.method()==='POST' && new URL(request.url()).pathname==='/api/admin/business') writes.push(request.method());
  });
  await page.addInitScript(()=>{
    const fetchReport = window.fetch;
    window.fetch = async (...args)=>{
      const response = await fetchReport(...args);
      if (args[0]!=='/api/admin/business' || args[1]?.method==='POST') return response;
      const report = await response.json();
      const row = (n,available,active=true)=>({
        ...report.stock[n],product:'বোরকা <পরীক্ষা>',size:String(48+n*2),active,tracked:true,
        onHand:available+4,reserved:4,available,threshold:3,low:available<=3
      });
      report.stock = [row(0,-2),row(1,3),row(2,7),row(3,0,false),report.stock[4]];
      return new Response(JSON.stringify(report),{headers:{'Content-Type':'application/json'}});
    };
  });
  await page.reload();
  await open.waitFor();
  const draft = find('#bizEntry [name=note]');
  await draft.fill('খসড়া');
  await open.press('Enter');
  await modal.waitFor();
  assert.equal(await rows.count(),3);
  assert.deepEqual(await plan(),['6','1','0']);
  assert.match(await rows.first().innerText(),/<পরীক্ষা>/);
  await layout();
  await extra.fill('৩');
  assert.deepEqual(await plan(),['8','3','0']);
  await qty(0).fill('২');
  await extra.fill('2');
  assert.deepEqual(await plan(),['২','2','0']);
  await qty(1).fill('0');
  await extra.fill('0');
  assert(await csv.isDisabled());
  await extra.fill('2');
  await qty(0).fill('1.5');
  assert(await csv.isDisabled());
  await qty(0).fill('0');
  assert(await csv.isDisabled());
  await qty(0).fill('12');
  const [download] = await Promise.all([page.waitForEvent('download'),csv.tap()]);
  assert.match(download.suggestedFilename(),/^mahera-restock-\d{4}-\d\d-\d\d\.csv$/);
  const lines = fs.readFileSync(await download.path(),'utf8').trim().split(/\r?\n/);
  assert.equal(lines.length,2);
  assert.match(lines[1].replaceAll('"',''),/48,.*3,7,12$/);
  await page.keyboard.press('Escape');
  await modal.waitFor({state:'hidden'});
  assert.equal(await draft.inputValue(),'খসড়া');
  await open.tap();
  assert.deepEqual(await plan(),['12','0','0']);
  await modal.locator('#restockReset').press('Enter');
  assert.deepEqual(await plan(),['6','1','0']);
  await modal.locator('[data-close]').tap();
  await modal.waitFor({state:'hidden'});
  assert.deepEqual(writes,[]);
  console.log('PASS',device,'low stock, reservations, editable buying plan, download, keyboard, draft isolation');
}

runDevices(restock).catch(error=>{console.error(error);process.exitCode=1;});
