'use strict';

// Shared by inventory, supplier and budget tests. runDevices owns a disposable SQLite store.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function fixture(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  await page.goto('/admin/stock');
  await find('#auth').waitFor();
  const fresh = await find('#auth [name=key]').count();
  if (fresh) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await find('#inventoryValue').waitFor();
  if (fresh) {
    assert.match(await find('#inventoryValue strong').innerText(),/—/);
    await page.evaluate(async()=>{
      const {stock,today,categories} = await api('admin/business');
      const [a,b,c] = stock.filter(item=>item.slug==='sanzida-set' && item.size);
      const post = body=>api('admin/business',{date:today,requestId:crypto.randomUUID().replaceAll('-',''),note:'PRIVATE',...body});
      const buy = (sku,quantity,unitCost,supplier='=Test, "A"')=>post({
        kind:'purchase',sku,quantity,unitCost,supplier,reference:'PRIVATE REFERENCE'
      });
      const voidEntry = entryId=>post({kind:'void',entryId});
      await buy(a.sku,1,100);
      await buy(a.sku,1,150);
      await voidEntry((await buy(a.sku,10,900,'VOID')).id);
      await buy(b.sku,1,220,'<b>Vendor B</b>');
      await buy(b.sku,1,200,'<b>Vendor B</b>');
      await post({kind:'adjustment',sku:c.sku,quantity:1,unitCost:70});
      await post({kind:'expense',category:categories[0],amount:200});
      await post({kind:'expense',category:categories[0],amount:300});
      await post({kind:'expense',category:categories[1],amount:500});
      await voidEntry((await post({kind:'expense',category:categories[0],amount:700})).id);
    });
    await page.reload();
    await find('#inventoryValue').waitFor();
  }
  const writes = [];
  page.on('request',r=>{
    if (r.method()==='POST' && new URL(r.url()).pathname==='/api/admin/business') writes.push(r.method());
  });
  async function download(button,match) {
    const [file] = await Promise.all([page.waitForEvent('download'),button.press('Enter')]);
    assert.match(file.suggestedFilename(),match);
    const csv = fs.readFileSync(await file.path(),'utf8');
    assert.equal(csv.charCodeAt(0),0xfeff);
    assert.doesNotMatch(csv,/PRIVATE|REFERENCE|VOID/);
    await file.delete();
    return csv.trim().split(/\r?\n/);
  }
  async function layout(root,label) {
    const size = page.viewportSize();
    for (const width of [320,390,768,1350]) {
      await page.setViewportSize({width,height:width===320?650:900});
      await page.evaluate(()=>document.fonts.ready);
      const ok = await root.evaluate(el=>document.documentElement.scrollWidth<=innerWidth+1 &&
        el.scrollWidth<=el.clientWidth+1 && [...el.querySelectorAll('button, .iv-body,.restock-body,.sp-group')].every(
          node=>node.scrollWidth<=node.clientWidth+1));
      assert(ok,label+' fits '+width);
      if (process.env.MAHERA_SHOTS && [320,1350].includes(width)) {
        await root.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-'+label+'-'+width+'.png'),scale:'css'});
      }
    }
    await page.setViewportSize(size);
  }
  return {find,download,layout,writes};
}

async function inventory(page,device,tmp,password) {
  const {find,download,layout,writes} = await fixture(page,device,tmp,password);
  const open = find('#inventoryValue button');
  const dialog = find('#inventoryDialog');
  const filter = find('#inventoryFilter');
  const search = find('#inventorySearch');
  const rows = find('#inventoryRows tbody tr');
  assert.equal(await find('#inventoryValue strong').innerText(),'৳৭৪০');
  const note = find('#bizEntry [name=note]');
  await note.fill('খসড়া');
  await open.press('Enter');
  await dialog.waitFor();
  assert.equal(await rows.count(),3);
  assert.match(await rows.first().innerText(),/৳৪২০/);
  assert.match(await rows.first().innerText(),/৳২০ কমেছে/);
  assert.match(await find('#inventoryTotals').textContent(),/৳৭৪০/);
  assert.doesNotMatch(await dialog.innerText(),/Vendor B|PRIVATE|VOID/);
  await layout(dialog,'inventory');
  await filter.selectOption('up');
  assert.equal(await rows.count(),1);
  assert.match(await rows.first().innerText(),/৳৫০ বেড়েছে/);
  const csv = await download(find('#inventoryCsv'),/^mahera-stock-value-.*\.csv$/);
  assert.equal(csv.length,2);
  assert.doesNotMatch(csv.join(','),/Test|Vendor/);
  assert.match(csv[1],/"250".*"100".*"150","50"/);
  await filter.selectOption('down');
  assert.equal(await rows.count(),1);
  await filter.selectOption('review');
  assert(await find('#inventoryCsv').isDisabled());
  await filter.selectOption('untracked');
  assert(await rows.count()>0);
  assert.match(await find('#inventoryTotals').innerText(),/—/);
  await filter.selectOption('tracked');
  await search.fill('sanzida-set');
  assert.equal(await rows.count(),3);
  await search.fill('never-matches');
  assert(await find('#inventoryCsv').isDisabled());
  await search.fill('');
  await filter.focus();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  assert(await open.evaluate(el=>el===document.activeElement));
  assert.equal(await note.inputValue(),'খসড়া');
  // Isolate unknown returned costs and shortages from the real fixture's ledger.
  await page.evaluate(()=>{
    const host=document.createElement('div');
    document.getElementById('inventoryValue').remove();
    host.innerHTML='<div class="biz-layout"></div>';
    document.getElementById('business').append(host);
    const sample={slug:'fixture',product:'=TEXT',variant:'Size',size:'48',active:true,tracked:true,
      reserved:0,unknownCost:1,shortage:0,latestPurchase:null,previousPurchase:null};
    mountInventory(host,{today:'2026-01-01',stock:[
      {...sample,onHand:2,available:2,fifoValue:90},
      {...sample,onHand:1,available:1,fifoValue:0},
      {...sample,unknownCost:0,shortage:2,onHand:-2,available:-2,fifoValue:0}
    ]});
  });
  assert.equal(await find('#inventoryValue strong').innerText(),'৳৯০');
  await open.tap();
  await filter.selectOption('review');
  assert.equal(await rows.count(),3);
  assert.match(await rows.nth(0).innerText(),/৯০/);
  assert.match(await rows.nth(1).innerText(),/দাম অজানা/);
  assert.match(await rows.nth(2).innerText(),/ঘাটতি/);
  assert.equal(await rows.nth(1).locator('td b').innerText(),'—');
  assert.equal(await rows.nth(2).locator('td b').innerText(),'—');
  const notes = await download(find('#inventoryCsv'),/^mahera-stock-value-.*\.csv$/);
  assert.equal(notes.length,4);
  assert.match(notes[1],/"'=TEXT"/);
  await page.emulateMedia({media:'print'});
  assert(await dialog.isHidden());
  await page.emulateMedia({media:'screen'});
  await dialog.locator('[data-close]').tap();
  await dialog.waitFor({state:'detached'});
  assert.deepEqual(writes,[]);
  console.log('PASS',device,'current FIFO, both price directions, untracked and empty states, CSV, keyboard and preserved draft');
}

module.exports = {fixture};
if (require.main===module) runDevices(inventory).catch(error=>{console.error(error);process.exitCode=1;});
