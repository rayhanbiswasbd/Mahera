// Local only. The PHP fixture intercepts both fraud transports, with no live account.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function fraud(page,device,tmp,password) {
  const size = page.viewportSize();
  const find = selector=>page.locator(selector);
  const tap = selector=>find(selector).tap();
  const lookup = find('#fraudLookup [name=phone]');
  const key = find('#fraudSettings [name=apiKey]');
  const result = find('#fraudResult');
  const vendor = /bd\s*courier|courier\.com\.bd|demo-api-key/i;
  const requests = [];
  page.on('request',request=>{
    if (new URL(request.url()).pathname==='/api/admin/fraud') requests.push(request);
  });

  async function layout(name) {
    for (const width of [320,390,1350,size.width]) {
      await page.setViewportSize({width,height:width>=840 ? 900 : size.height});
      const issues = await page.evaluate(async()=>{
        await document.fonts.ready;
        const errors = document.documentElement.scrollWidth>innerWidth+1 ? ['page'] : [];
        for (const el of document.querySelectorAll('#fraudPage button,.fraud-report,.fraud-risk,#orders [data-fraud]')) {
          if (el.clientWidth && el.scrollWidth>el.clientWidth+1) errors.push(el.className||el.id);
        }
        return errors;
      });
      assert.deepEqual(issues,[],device+' '+name+' width '+width+' '+issues);
      if (process.env.MAHERA_SHOTS && [320,1350].includes(width)) {
        await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-fraud-'+name+width+'.png'),scale:'css',fullPage:true});
      }
    }
  }

  async function sample(output) {
    const report = output.locator('.fraud-report');
    await report.waitFor();
    assert.equal(await report.locator('.fraud-carrier').count(),7);
    assert.match(await report.innerText(),/৬২০/);
    assert.match(await report.innerText(),/৮৫\.৪৮%/);
    assert.match(await report.locator('.fraud-risk').innerText(),/নিরাপদ/);
    assert.doesNotMatch(await report.innerHTML(),vendor);
    assert.equal(await report.locator('img[src^=http]').count(),0);
  }

  // A guest deep link must stop at owner authentication.
  await page.goto('/admin/fraud-check');
  await find('#auth').waitFor();
  assert.equal(await find('#fraudSettings').count(),0);
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await tap('#auth button');
  await find('#fraudPage[data-configured=false]').waitFor();
  await page.goto('/admin');
  await find('#dashboard .dash-grid').waitFor();
  await tap('#openMenu');
  await tap('#sidebar [data-nav-group=delivery]');
  await tap('#sidebar [data-view=fraud]');
  await find('#fraudPage[data-configured=false]').waitFor();
  assert.equal(new URL(page.url()).pathname,'/admin/fraud-check');
  assert.equal(await key.getAttribute('type'),'password');
  await layout('setup');
  await key.fill('demo-api-key');
  await tap('#fraudSettings [type=submit]');
  await find('#fraudPage[data-configured=true]').waitFor();
  await page.reload();
  await find('#fraudPage[data-configured=true]').waitFor();
  assert.equal(await key.inputValue(),'');
  assert.doesNotMatch(await find('#fraudPage').innerHTML(),vendor);

  // Standalone search remains explicit, as does checking a list row.
  await lookup.fill('০১৭০০০০০০০৮');
  await page.waitForTimeout(950);
  assert.equal(requests.length,0);
  await lookup.press('Enter');
  await sample(result);
  assert.equal(requests.length,1);
  assert.equal(requests[0].method(),'POST');
  assert.equal(new URL(requests[0].url()).search,'');
  assert.deepEqual(Object.keys(requests[0].postDataJSON()),['phone']);
  await layout('report');
  await lookup.fill('01700000003');
  assert(await result.locator('.fraud-report').isHidden());
  await tap('#fraudLookup [type=submit]');
  await result.filter({hasText:/ইতিহাস নেই/}).waitFor();
  assert.doesNotMatch(await result.innerText(),/৮৫\.৪৮%|নিরাপদ/);

  // A public checkout supplies a genuine list row in disposable storage.
  await page.goto('/muslima-set#order');
  await tap('button[data-fit="2"]');
  await find('#pd-form [name=name]').fill('পরীক্ষা গ্রাহক');
  await find('#pd-form [name=phone]').fill('01700000000');
  await find('#pd-form [name=address]').fill('পরীক্ষার ঠিকানা, ঢাকা');
  await tap('.pd-submit');
  const id = await find('.pd-receipt b').first().innerText();
  // The owner has never queried this checkout number. The server must supply
  // the percentage on the first list load, without a per-row browser request.
  const beforeList = requests.length;
  const order = find('#orders .order').filter({hasText:id});
  const rate = order.locator('[data-fraud]');
  await page.goto('/admin/web-orders');
  await rate.waitFor();
  assert.equal((await rate.innerText()).trim(),'৮৫.৪৮%');
  assert(await rate.evaluate(button=>button.closest('.web-rate') !== null));
  await layout('web-orders');
  await tap('#moreFilters');
  const filters = find('#order-filters');
  const threshold = filters.locator('[name=riskThreshold]');
  assert(await threshold.isDisabled());
  await filters.locator('[name=risk]').selectOption('below');
  await threshold.fill('80');
  await filters.locator('[name=advance]').selectOption('none');
  const apply = async button=>{
    const result = page.waitForResponse('**/api/orders');
    await tap(button);
    const response = await result;
    await response.finished();
    await find('#orders[aria-busy=false]').waitFor();
    return response.json();
  };
  const applySelector = '#order-filters [type=submit]';
  assert.equal((await apply(applySelector)).total,0);
  assert.equal(await rate.count(),0);
  await threshold.fill('90');
  await apply(applySelector);
  await rate.waitFor();
  assert.match(await find('#appliedChecks').innerText(),/৯০%.*অগ্রিম নেই/);
  await layout('risk-filters');
  await tap('#moreFilters');
  await apply('#clearChecks');
  assert(await find('#appliedChecks').isHidden());
  assert(await threshold.isDisabled());
  assert.equal(await filters.locator('[name=risk]').inputValue(),'');
  await rate.waitFor();
  await page.reload();
  await rate.waitFor();
  assert.equal((await rate.innerText()).trim(),'৮৫.৪৮%');
  await page.goto('/admin/all-orders');
  await rate.waitFor();
  assert.match(await rate.innerText(),/সাফল্য ৮৫\.৪৮%/);
  assert.equal(requests.length,beforeList);
  await layout('all-orders');
  await rate.tap();
  await sample(order.locator('.order-report'));
  assert.equal(await order.locator('[data-status]').inputValue(),'new');
  assert.match(await rate.innerText(),/৮৫\.৪৮%/);
  const updated = page.waitForResponse('**/api/status');
  await order.locator('[data-status]').selectOption('confirmed');
  assert((await updated).ok());
  // Wait for the order list refresh before navigating away, especially in WebKit.
  await order.locator('[data-status].state-confirmed').waitFor();
  await page.goto('/admin/orders');
  await rate.waitFor();
  assert.match(await rate.innerText(),/সাফল্য ৮৫\.৪৮%/);

  await page.goto('/admin/new-order');
  const phone = find('#manualForm [name=phone]');
  const initial = requests.length;
  const inline = find('#manualReport');
  await phone.fill('0170000000');
  await page.waitForTimeout(950);
  assert.equal(requests.length,initial);
  assert(await find('#manualFraud').isDisabled());

  // A quick correction checks only the final number, without clicking or blurring.
  await phone.fill('01700000008');
  await phone.fill('+8801700000007');
  await sample(inline);
  assert.equal(requests.length,initial+1);
  assert.deepEqual(requests.at(-1).postDataJSON(),{phone:'01700000007'});
  assert(await find('#manualHistory').isVisible());
  assert(await inline.locator('.fraud-table').isHidden());
  await phone.fill('০১৭০০-০০০০০৭');
  assert.equal(await inline.locator('.fraud-report').count(),1);
  await layout('automatic');
  await tap('#manualReport summary');
  await inline.locator('.fraud-table').waitFor();
  await layout('expanded');
  assert.equal(requests.length,initial+1);

  // Checking immediately cancels the pending timer. A changed number clears the result.
  await phone.fill('01700000003');
  assert(await inline.locator('.fraud-report').isHidden());
  await tap('#manualFraud');
  await inline.filter({hasText:/ইতিহাস নেই/}).waitFor();
  await page.waitForTimeout(950);
  assert.equal(requests.length,initial+2);
  await phone.fill('');
  assert.equal(await inline.textContent(),'');

  // Delay a real fixture response until another number is already showing its own report.
  let release;
  const blocked = new Promise(resolve=>{ release=resolve; });
  await page.route('**/api/admin/fraud',async route=>{
    const response = await route.fetch();
    await blocked;
    await route.fulfill({response});
  },{times:1});
  const pending = page.waitForRequest('**/api/admin/fraud');
  await phone.fill('০১৭০০০০০০০৭');
  const delayed = await pending;
  assert(await find('#manualFraud').isDisabled());
  await phone.fill('01700000003');
  await inline.filter({hasText:/ইতিহাস নেই/}).waitFor();
  release();
  await (await delayed.response()).finished();
  await page.waitForTimeout(100);
  assert.match(await inline.innerText(),/ইতিহাস নেই/);
  assert.doesNotMatch(await inline.innerText(),/নিরাপদ/);
  assert.equal(requests.length,initial+4);

  // Leave the local draft without creating an order. Disconnect before the next device.
  await tap('#openMenu');
  await tap('#sidebar [data-nav-group=delivery]');
  const accept = dialog=>dialog.accept();
  page.once('dialog',accept);
  await tap('#sidebar [data-view=fraud]');
  await find('#fraudPage[data-configured=true]').waitFor();
  // The loopback service fails exactly once for this disposable number. Bring only
  // that job's deadline forward, then let the dashboard perform a real owner poll.
  if (device==='Pixel 7') {
    await page.goto('/muslima-set#order');
    await tap('button[data-fit="2"]');
    await find('#pd-form [name=name]').fill('রিট্রাই টেস্ট');
    await find('#pd-form [name=phone]').fill('01700000997');
    await find('#pd-form [name=address]').fill('পরীক্ষার ঠিকানা, ঢাকা');
    await tap('.pd-submit');
    const failedId = await find('.pd-receipt b').first().innerText();
    await page.goto('/admin/web-orders');
    const target = find('#orders .order').filter({hasText:failedId});
    await target.locator('.fraud-retry').waitFor();
    assert.match(await target.innerText(),/অটো চেক/);
    await layout('queued');
    await page.goto('/admin/fraud-check');
    await find('#fraudPage[data-configured=true]').waitFor();
    assert(/^mahera-ui-mobile-[a-zA-Z0-9_-]+$/.test(path.basename(tmp)));
    assert.equal(path.dirname(tmp),path.resolve(require('node:os').tmpdir()));
    require('node:child_process').execFileSync('php',['-r',
      '$db=new PDO("sqlite:".$argv[1]); $s=$db->prepare("UPDATE web_fraud_retries SET retryAt=? WHERE orderId=?"); $s->execute([time()-1,$argv[2]]); if($s->rowCount()!==1) exit(1);',
      path.join(tmp,'mahera.sqlite'),failedId],{windowsHide:true});
    await page.goto('/admin/web-orders');
    const retryResponse = page.waitForResponse('**/api/admin/fraud-retry');
    await target.locator('[data-state=ready]').waitFor();
    assert.equal((await (await retryResponse).json()).checked,1);
    assert.equal(await target.locator('.fraud-retry').count(),0);
    assert.match(await target.locator('[data-fraud]').innerText(),/৮৫\.৪৮%/);
    await page.goto('/admin/fraud-check');
    await find('#fraudPage[data-configured=true]').waitFor();
    console.log('PASS active dashboard recovers a queued server check and refreshes the order');
  }
  const collapsed = find('details:not([open]):has(#removeFraudKey) > summary');
  if (await collapsed.count()) await collapsed.tap();
  page.once('dialog',accept);
  await tap('#removeFraudKey');
  await find('#fraudPage[data-configured=false]').waitFor();
  page.off('dialog',accept);
  await page.reload();
  await find('#fraudPage[data-configured=false]').waitFor();
  assert.equal(await key.inputValue(),'');
  await page.goto('/admin/new-order');
  await phone.fill('01700000000');
  await find('#manualHistory [data-reuse]').waitFor();
  await inline.filter({hasText:/API কী সেভ/}).waitFor();
  assert.equal(requests.length,initial+4);
  console.log('PASS',device,'threshold, payment filters and reset, automatic web rate across lists, explicit report, automatic manual-order check, debounce, retry, stale results, key removal and unconfigured history');
}
runDevices(fraud).catch(error=>{console.error(error);process.exitCode=1;});
