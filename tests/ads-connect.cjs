'use strict';

const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {runDevices}=require('./mobile.cjs');

async function adsConnect(page,device,tmp,password) {
  const f=s=>page.locator(s).first();
  const tap=s=>f(s).tap();
  const secret='abcdef0123456789abcdef0123456789';
  const code='demo-login-code-1234567890';
  let connects=0;
  const changes=[], sync=[];
  await page.goto('/admin/facebook-ads');
  const origin=new URL(page.url()).origin;
  // Intercept only the browser redirect. The disposable PHP router fakes the token exchange and Meta writes.
  await page.route('https://www.facebook.com/**',route=>{
    const url=new URL(route.request().url());
    assert.equal(url.pathname,'/v26.0/dialog/oauth');
    assert.equal(url.searchParams.get('redirect_uri'),origin+'/admin/facebook-ads');
    assert.equal(url.searchParams.get('config_id'),connects++===0?'222222222222222':'333333333333333');
    assert(!url.href.includes(secret));
    const state=url.searchParams.get('state');
    assert(state);
    const back=origin+'/admin/facebook-ads?'+new URLSearchParams({code,state});
    return route.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(back)+')</script>'});
  });
  page.on('request',req=>{
    if (req.method()!=='POST') return;
    if (req.url().endsWith('/api/admin/ads-controls')) changes.push(req.postDataJSON().action);
    if (req.url().endsWith('/api/admin/ads-sync')) sync.push(req.postDataJSON().action);
  });
  await f('#auth').waitFor();
  if (await f('#auth [name=key]').count()) {
    await f('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await f('#auth [name=repeat]').fill(password);
  }
  await f('#auth [name=password]').fill(password);
  await tap('#auth button');
  const portrait=page.viewportSize();
  async function layout(stage) {
    for (const width of [320,390,768,1350]) {
      await page.setViewportSize({width,height:875});
      const issues=await page.evaluate(async()=>{
        await document.fonts.ready;
        const broken=[];
        if (document.documentElement.scrollWidth>innerWidth+1) broken.push('body');
        for (const el of document.querySelectorAll('#faConnect,#facebookAds dialog[open],.ac-account,#facebookAds button,.ac-content article')) {
          if (el.clientWidth && el.scrollWidth>el.clientWidth+2) broken.push(el.className||el.tagName);
        }
        return broken;
      });
      assert.deepEqual(issues,[],device+' '+stage+' '+width);
      if (process.env.MAHERA_SHOTS && [390,1350].includes(width)) {
        await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-'+stage+'-'+width+'.png'),scale:'css'});
      }
    }
    await page.setViewportSize(portrait);
  }
  await f('[data-ac=setup]').press('Enter');
  const field=name=>f('#acSetup [name='+name+']');
  assert.equal(await field('appSecret').getAttribute('type'),'password');
  assert.equal(await field('appSecret').inputValue(),'');
  assert.equal(await field('redirectUri').inputValue(),origin+'/admin/facebook-ads');
  await field('appId').fill('111111111111111');
  await field('configId').fill('222222222222222');
  if (!await field('manageConfigId').isVisible()) await f('#acSetup summary').press('Enter');
  await field('manageConfigId').fill('333333333333333');
  await layout('ads-setup');
  await field('redirectUri').tap();
  assert(await field('redirectUri').evaluate(input=>input.selectionStart===0 && input.selectionEnd===input.value.length));
  await field('appSecret').fill(secret);
  await f('#acSetup [type=submit]').scrollIntoViewIfNeeded();
  await tap('#acSetup [type=submit]');
  await f('#acSetup').waitFor({state:'detached'});
  await f('[data-ac=start]').waitFor();
  assert(!await f('#acManage').isChecked());
  assert(!await f('#acSync').isChecked());
  assert.deepEqual(sync,[]);
  async function authorize(manage) {
    if (manage) await f('#acManage').check();
    await tap('[data-ac=start]');
    await f('[data-ac=link]').waitFor();
    assert.equal(page.url(),origin+'/admin/facebook-ads');
    assert.match(await f('.ac-picker').innerText(),/123456789012345/);
    if (!manage) await layout('ads-choose');
    await tap('[data-ac=link]');
    await f('.fa-account .ac-again').waitFor();
    assert.equal(await page.locator('.fa-account').count(),1);
    assert(!await page.evaluate(([s,c])=>[s,c].some(value=>
      JSON.stringify([sessionStorage,localStorage]).includes(value) || document.body.innerHTML.includes(value)),[secret,code]));
  }
  await authorize(false);
  assert.equal(await page.locator('.ac-manage').count(),0);
  assert.deepEqual(changes,[]);
  page.once('dialog',d=>d.accept());
  await authorize(true);
  assert.equal(connects,2);
  await f('.ac-manage').waitFor();
  await f('#acSync').press('Space');
  await f('#faConnect .ac-msg').filter({hasText:'আপডেট চালু'}).waitFor();
  await page.reload();
  await f('.ac-manage').waitFor();
  // A due browser tick should request a read. The server still owns the lease and actual schedule.
  await page.evaluate(async()=>{
    const original=window.fetch;
    window.fetch=async (url,opts)=>{
      const response=await original(url,opts);
      if (url!=='/api/admin/ads-sync' || opts?.method==='POST') return response;
      const state=await response.json();
      return new Response(JSON.stringify({...state,nextAt:'2000-01-01T00:00:00Z'}));
    };
    try {await queueAdsSync();} finally {window.fetch=original;}
  });
  assert.deepEqual(sync,['configure','tick']);
  await f('.ac-manage').waitFor();
  assert(await f('#acSync').isChecked());
  await layout('ads-connected');
  await f('.ac-manage').press('Enter');
  await f('[data-op=status]').waitFor();
  assert.deepEqual(changes,['list']);
  await layout('ads-controls');
  await tap('[data-op=status]');
  await f('#acConsent').waitFor();
  assert(await f('[data-op=confirm]').isDisabled());
  assert.deepEqual(changes,['list','preview']);
  await layout('ads-preview');
  await tap('.ac-preview [data-op=list]');
  await f('.ac-budget input').waitFor();
  assert(!changes.includes('confirm'),'Canceling preview does not change Meta');
  const amount=device==='Pixel 7'?'13.50':'14.50';
  await f('.ac-budget input').fill(amount.replace(/[0-9]/g,n=>'০১২৩৪৫৬৭৮৯'[n]));
  await tap('[data-op=budget]');
  await f('#acConsent').waitFor();
  assert((await f('.ac-preview').innerText()).includes(amount));
  await f('#acConsent').check();
  await f('[data-op=confirm]').press('Enter');
  await f('.ac-dialog .ac-msg').filter({hasText:'পরিবর্তন গ্রহণ'}).waitFor();
  assert.equal(changes.filter(v=>v==='confirm').length,1);
  await f('[data-op=status]').waitFor();
  assert.equal(await f('.ac-budget input').getAttribute('placeholder'),amount);
  await page.keyboard.press('Escape');
  await f('.ac-dialog').waitFor({state:'hidden'});
  await tap('#acSync');
  await f('#faConnect .ac-msg').filter({hasText:'আপডেট বন্ধ'}).waitFor();
  assert.deepEqual(sync,['configure','tick','configure']);
  page.once('dialog',d=>d.accept());
  await tap('[data-ads=disconnect]');
  await f('.fa-account').waitFor({state:'detached'});
  console.log('PASS Ads Login callback, picker, permissions, sync toggle, budget confirmation, keyboard, small screens and disconnect');
}

runDevices(adsConnect).catch(error=>{console.error(error);process.exitCode=1;});
