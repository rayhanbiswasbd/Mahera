'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {runDevices}=require('./mobile.cjs');

async function facebookAds(page,device,tmp,password) {
  const f=s=>page.locator(s).first();
  const tap=s=>f(s).tap();
  const account='#facebookAds .fa-account';
  const form='#facebookAds form';
  const token=form+' input[name=accessToken]';
  const id=form+' input[name=accountId]';
  await page.goto('/admin/facebook-ads');
  await f('#auth').waitFor();
  if(await f('#auth [name=key]').count()){
    await f('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await f('#auth [name=repeat]').fill(password);
  }
  await f('#auth [name=password]').fill(password);
  await tap('#auth button');
  await f(form).waitFor();
  const writes=[];
  page.on('request',r=>{
    if(r.method()==='POST' && r.url().endsWith('/api/admin/facebook-ads')) writes.push(r.postDataJSON().action);
  });
  async function layout(stage) {
    for (const width of [320,390,768,1024,1350]) {
      await page.setViewportSize({width,height:850});
      const issues=await page.evaluate(async()=>{
        await document.fonts.ready;
        const broken=[];
        if(document.documentElement.scrollWidth>innerWidth+1) broken.push('page');
        for (const el of document.querySelectorAll('#facebookAds button,#facebookAds input,#facebookAds article,#facebookAds strong')) {
          if(el.clientWidth && el.scrollWidth>el.clientWidth+2) broken.push(el.localName);
          if(el.localName==='input' && el.clientWidth && parseFloat(getComputedStyle(el).fontSize)<16) broken.push('zoom');
        }
        const daily=document.querySelector('#faDaily');
        if(daily) {
          if(daily.scrollWidth>daily.clientWidth+1) broken.push('daily panel');
          for(const el of daily.querySelectorAll('button,select,input')) {
            if(!el.clientWidth) continue;
            if(el.offsetHeight<44 || el.scrollWidth>el.clientWidth+2) broken.push('daily control '+el.textContent.trim());
          }
          daily.scrollIntoView({block:'center',behavior:'instant'});
        }
        return broken;
      });
      assert.deepEqual(issues,[],device+' '+stage+' at '+width+' '+issues.join(','));
      if(process.env.MAHERA_SHOTS && [390,1350].includes(width)) {
        await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-'+stage+'-'+width+'.png'),scale:'css'});
      }
    }
  }
  async function save(value){
    await f(id).fill(value);
    await f(token).fill('verified-token-demo');
    await f(token).press('Enter');
    await f(form).waitFor({state:'hidden'});
    assert.equal(await f(token).inputValue(),'');
  }
  assert.equal(await f(token).getAttribute('type'),'password');
  assert.equal(await f(form).getAttribute('method'),'post');
  await layout('ads-add');
  await f('.fa-help summary').press('Enter');
  await f('.fa-help ol').waitFor();
  assert.match(await f('.fa-help ol').innerText(),/ads_read/);
  await f('.fa-help summary').press('Enter');
  await f(id).fill('bad-id');
  await f(token).fill('verified-token-demo');
  await tap(form+' [type=submit]');
  await f('.fa-error').waitFor();
  assert.deepEqual(writes,[]);
  await save('act_123456789012345');
  await f(account).waitFor();
  assert.match(await f(account).innerText(),/১২৬\.৫০ USD/);
  await page.reload();
  await f(account).waitFor();
  await page.evaluate(()=>window.scrollTo(0,0));
  await layout('ads-account');

  await page.goto('/admin');
  const daily=f('#dashboard #faDaily.fa-daily');
  const days=daily.locator('[data-fa-day]');
  const adsLink='#faDaily [data-view=facebookAds]';
  await daily.waitFor();
  assert.equal(await days.count(),7);
  const dates=await days.evaluateAll(controls=>controls.map(el=>el.dataset.faDay));
  assert.equal(dates[0],await f('.sidebar-date time').getAttribute('datetime'));
  for(let i=1;i<dates.length;i++) assert.equal(Date.parse(dates[i-1])-Date.parse(dates[i]),86400000);
  assert.equal(await days.first().getAttribute('aria-pressed'),'true');
  assert.match(await daily.locator('.fd-net').innerText(),/রেট দিন/);
  await days.nth(1).press('Enter');
  assert.equal(await days.nth(1).getAttribute('aria-pressed'),'true');
  assert.equal(await days.first().getAttribute('aria-pressed'),'false');
  await days.first().press('Enter');
  assert.equal(await days.first().getAttribute('aria-pressed'),'true');
  assert.equal(await days.nth(1).getAttribute('aria-pressed'),'false');
  assert.deepEqual(writes,['connect'],'Reading or selecting a day must not sync with Meta');
  await tap(adsLink);
  await f('[data-fa-rate]').fill('120');
  await tap('[data-ads=rate]');
  await page.locator('.fa-status').filter({hasText:'রেট সেভ'}).waitFor();
  await tap('[data-ads=dashboard]');
  await daily.waitFor();
  const net=await daily.locator('.fd-net').innerText();
  assert.match(net,/ক্ষতি/);
  assert.match(net,/১,২৩০/);
  const results=await daily.innerText();
  for(const metric of ['ক্লিক','কেনাকাটা','কথোপকথন']) assert(results.includes(metric),metric);
  await layout('ads-daily');
  await tap('#faSync');
  await daily.locator('.fd-status').filter({hasText:'আপডেট হয়েছে'}).waitFor();
  assert.match(await daily.locator('.fd-net').innerText(),/১,২৩০/);
  await page.goto('/admin/facebook-ads');
  await f(account).waitFor();
  await tap('[data-ads=refresh]');
  await page.locator('.fa-status').filter({hasText:'আপডেট হয়েছে'}).waitFor();
  await tap('[data-ads=renew]');
  assert(await f(id).evaluate(el=>el.readOnly));
  await f(token).fill('replaced-token-demo');
  await tap(form+' [type=submit]');
  await f(form).waitFor({state:'hidden'});
  await tap('#faAdd');
  await save('1002');
  assert.equal(await page.locator(account).count(),2);
  assert.match(await f(account).innerText(),/Demo <Retail>/);
  assert.match(await f(account).innerText(),/তথ্য নেই/);
  await layout('ads-multi');
  assert(!await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('token-demo')));
  await tap('#faAdd');
  await tap('#faCancel');
  page.once('dialog',dlg=>dlg.dismiss());
  await tap('[data-ads=disconnect]');
  assert.equal(await page.locator(account).count(),2);
  for (let i=2;i>0;i--) {
    page.once('dialog',dlg=>dlg.accept());
    await tap('[data-ads=disconnect]');
    await page.waitForFunction(n=>document.querySelectorAll('.fa-account').length===n,i-1);
  }
  await f(form).waitFor();
  assert.deepEqual(writes,['connect','rate','refresh','refresh','connect','connect','disconnect','disconnect']);
  await page.reload();
  await f(form).waitFor();
  assert.equal(await page.locator(account).count(),0);
  assert.equal(await page.locator('#sidebar [data-view=facebookAds]').getAttribute('aria-current'),'page');
  await page.goto('/admin');
  await daily.waitFor();
  await tap(adsLink);
  await f(form).waitFor();
  assert.equal(await page.locator(account).count(),0);
  console.log('PASS Ads daily metrics, keyboard date selection, BDT conversion, loss, manual sync and disconnected setup');
  console.log('PASS Ads isolated connect, report, refresh, renew, multiple, cancel, remove and responsive layout');
}
runDevices(facebookAds).catch(error=>{console.error(error);process.exitCode=1});
