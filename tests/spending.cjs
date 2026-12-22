'use strict';

const assert = require('node:assert/strict');
const {runDevices} = require('./mobile.cjs');
const {fixture} = require('./inventory.cjs');

async function spending(page,device,tmp,password) {
  const {find,download,layout,writes} = await fixture(page,device,tmp,password);
  const panel = find('#spending');
  const heading = find('#spending > summary');
  const groups = panel.locator('.sp-group');
  const csv = find('#spendingCsv');

  for (const route of ['purchases','expenses']) {
    const purchase = route==='purchases';
    await page.goto('/admin/'+route);
    await heading.waitFor();
    const draft = find('#bizEntry [name=note]');
    await draft.fill('খসড়া');
    await heading.press('Enter');
    await csv.waitFor();
    assert.equal(await groups.count(),2);
    assert.doesNotMatch(await panel.innerText(),/PRIVATE|VOID/);
    const first = groups.first();
    if (purchase) {
      assert.match(await first.innerText(),/<b>Vendor B<\/b>/);
      assert.equal(await first.locator('summary span:first-child b b').count(),0);
      assert.match(await first.innerText(),/২ পিস/);
      assert.equal(await first.locator('strong').innerText(),'৳৪২০');
      assert.equal(await groups.last().locator('strong').innerText(),'৳২৫০');
    } else {
      assert.deepEqual(await groups.locator('strong').allTextContents(),['৳৫০০','৳৫০০']);
      for (const bar of await groups.locator('.sp-bar').allTextContents()) assert.match(bar,/৫০%/);
    }
    for (const group of await groups.all()) {
      await group.locator('summary').tap();
      await group.locator('ul').waitFor();
    }
    assert.equal(await panel.locator('li').count(),purchase?4:3);
    assert.doesNotMatch(await panel.innerText(),/PRIVATE|VOID/);
    await layout(panel,route);
    assert.equal(await draft.inputValue(),'খসড়া');
    const output = await download(csv,purchase?/^mahera-suppliers-.*\.csv$/:/^mahera-expenses-.*\.csv$/);
    assert.equal(output.length,3);
    if (purchase) {
      assert.match(output[2],/"'=Test, ""A"{3}/);
      assert.match(output[1],/"2","2","420"/);
    } else {
      assert.doesNotMatch(output.join(''),/Vendor|Test/);
      assert.match(output[1],/"500","50"$/);
    }
    await draft.fill('');
    page.once('dialog',d=>d.accept());
    await find('#bizRange [name=from]').fill('2000-01-01');
    await find('#bizRange [name=to]').fill('2000-01-01');
    await find('#bizRange [type=submit]').press('Enter');
    await panel.locator('.sp-empty').waitFor({state:'attached'});
    await heading.tap();
    assert(await panel.locator('.sp-empty').isVisible());
    assert.equal(await csv.count(),0);
  }
  assert.deepEqual(writes,[]);
  console.log('PASS',device,'suppliers, category shares, voided records, line items, provider label escaping and CSV, draft preservation and empty range');
}
runDevices(spending).catch(error=>{console.error(error);process.exitCode=1;});
