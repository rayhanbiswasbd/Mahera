'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function metaPixel(page,device,tmp,password) {
  const pixelId='123456789012345', token='simulated-capi-token';
  const admin='/admin/meta-pixel', endpoint='/api/admin/meta-pixel';
  const find=selector=>page.locator(selector).first();
  const field=name=>find('#metaPixel [name='+name+']');
  const portrait=page.viewportSize();
  const log=path.join(tmp,'capi.ndjson');
  const calls=()=>fs.existsSync(log)
    ? fs.readFileSync(log,'utf8').split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line))
    : [];
  // The two browsers share one disposable PHP server. Never use an external SDK.
  const before=calls().length;
  const scripts=[];
  await page.route('https://connect.facebook.net/**',route=>{
    scripts.push(route.request().url());
    return route.fulfill({status:200,contentType:'application/javascript',
      headers:{'Access-Control-Allow-Origin':'*'},body:'window.__pixelStubLoaded = true;'});
  });

  async function settings(method,trigger) {
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url().endsWith(endpoint) && r.request().method()===method),
      trigger()
    ]);
    assert.equal(response.status(),200);
    const state=await response.json();
    assert(!Object.hasOwn(state,'accessToken') && !JSON.stringify(state).includes(token));
    await page.waitForFunction(id=>{
      const field=document.querySelector('#metaPixel [name=pixelId]');
      return field && !field.disabled && field.value===id;
    },state.pixelId || '');
    return state;
  }

  await page.goto(admin);
  await find('#auth').waitFor();
  if (await page.locator('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  const initial=await settings('GET',()=>find('#auth button').tap());
  assert(!initial.enabled && !initial.hasToken);
  assert.equal(await field('accessToken').getAttribute('type'),'password');
  await field('pixelId').fill(pixelId);
  await field('accessToken').fill(token);
  await field('enabled').check();
  const saved=await settings('POST',()=>find('#metaPixel [type=submit]').tap());
  assert(saved.enabled && saved.hasToken && saved.pixelId===pixelId);
  await find('#mpDisconnect').waitFor();
  assert.match(await find('#metaPixel .mp-status').innerText(),/সেভ হয়েছে/);
  await field('removeToken').check();
  assert(await field('accessToken').isDisabled());
  await field('removeToken').uncheck();
  assert(await field('accessToken').isEnabled());
  assert.equal(await field('accessToken').inputValue(),'');
  assert(!await page.evaluate(key=>JSON.stringify([localStorage,sessionStorage]).includes(key),token));
  const active=await settings('GET',()=>page.reload());
  assert(active.enabled && active.hasToken && active.pixelId===pixelId);
  assert(await field('enabled').isChecked());
  assert.equal(await field('accessToken').inputValue(),'');
  assert.equal(calls().length,before);
  assert.equal(scripts.length,0);
  for (const width of [320,390,1350]) {
    await page.setViewportSize({width,height:850});
    const overflow=await page.evaluate(async()=>{
      await document.fonts.ready;
      window.scrollTo(0,0);
      const root=document.querySelector('#metaPixel');
      return document.documentElement.scrollWidth>innerWidth+1 || root.scrollWidth>root.clientWidth+1 ||
        [...root.querySelectorAll('button,summary')].some(el=>el.clientWidth && el.scrollWidth>el.clientWidth+2);
    });
    assert(!overflow,device+' Meta settings overflow at '+width);
    if (process.env.MAHERA_SHOTS && width!==320) {
      await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-pixel-'+width+'.png'),scale:'css'});
    }
  }
  const help=find('#metaPixel details summary');
  const wasOpen=await help.evaluate(el=>el.parentElement.open);
  await help.press('Enter');
  assert.notEqual(await help.evaluate(el=>el.parentElement.open),wasOpen);
  await page.setViewportSize(portrait);

  async function order(optIn) {
    const pageResponse=await page.goto(optIn?'/muslima-set?fbclid=Ad_Click-123&private_note=omit#private':'/muslima-set');
    assert.match(pageResponse.headers()['content-security-policy'],/script-src 'self' https:\/\/connect\.facebook\.net/);
    const consent=find('#pd-meta-consent');
    await consent.waitFor();
    assert(!await consent.isChecked() && !await consent.evaluate(el=>el.required));
    assert(!await page.evaluate(()=>typeof window.fbq==='function'));
    if(optIn) {
      await page.setViewportSize({width:320,height:760});
      await consent.scrollIntoViewIfNeeded();
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      if (process.env.MAHERA_SHOTS) await find('.pd-meta').screenshot({
        path:path.join(process.env.MAHERA_SHOTS,device+'-consent-320.png'),scale:'css'
      });
      await page.setViewportSize(portrait);
    }
    assert(!await page.evaluate(key=>document.documentElement.innerHTML.includes(key),token));
    await find('button[data-fit="2"]').tap();
    await find('#pd-plus').tap();
    assert.equal(await find('#pd-count').innerText(),'২');
    for (const [name,value] of Object.entries({name:'পরীক্ষা গ্রাহক',phone:'০১৭০০০০০০০০',address:'পরীক্ষার ঠিকানা, ঢাকা'})) {
      await find('#pd-form [name='+name+']').fill(value);
    }
    await page.locator('input[name=zone]').last().tap();
    if (optIn) await consent.check();
    assert.equal(scripts.length,0,'Checking the consent box is not an order');
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url().endsWith('/api/order') && r.request().method()==='POST'),
      find('.pd-submit').tap()
    ]);
    assert.equal(response.status(),200);
    const result=await response.json();
    assert.equal(await find('.pd-receipt b').textContent(),result.id);
    return {result,body:response.request().postDataJSON()};
  }

  const skipped=await order(false);
  assert(!Object.hasOwn(skipped.result,'metaPurchase'));
  assert.equal(scripts.length,0);
  // A second PHP request waits for the first request's shutdown work to finish.
  const unchanged=await settings('GET',()=>page.goto(admin));
  assert.equal(unchanged.accepted,active.accepted);
  assert.equal(calls().length,before);
  const {result,body}=await order(true);
  assert.equal(result.metaPurchase.pixelId,pixelId);
  const {eventId}=result.metaPurchase;
  assert.match(eventId,/^[0-9a-f]{32}$/);
  await page.waitForFunction(()=>window.__pixelStubLoaded===true);
  assert.equal(scripts.length,1);
  assert.equal(new URL(page.url()).search,'?fbclid=Ad_Click-123');
  assert.equal(new URL(page.url()).hash,'');
  const events=await page.evaluate(()=>window.fbq.queue.map(args=>Array.from(args)));
  const purchase={currency:'BDT',value:result.total,content_type:'product',content_ids:['muslima-set'],num_items:2};
  assert.deepEqual(events.filter(args=>args[0]==='trackSingle' || args[0]==='track'),
    [['trackSingle',pixelId,'Purchase',purchase,{eventID:eventId}]]);
  assert(!JSON.stringify(events).includes(body.phone));
  const retry=await page.request.post('/api/order',{data:body});
  assert.equal(retry.status(),200);
  assert.deepEqual(await retry.json(),{id:result.id,total:result.total});
  await page.reload();
  await find('#pd-meta-consent').waitFor();
  assert(!await find('#pd-meta-consent').isChecked());
  const delivered=await settings('GET',()=>page.goto(admin));
  assert.equal(delivered.accepted,active.accepted+1);
  assert.equal(delivered.failed,active.failed);
  assert(delivered.lastAt);
  const refreshed=await settings('GET',()=>find('#mpRefresh').tap());
  assert.equal(refreshed.accepted,delivered.accepted);
  assert.match(await find('#mpLast').innerText(),/গ্রহণ করেছে/);
  assert.equal(await find('#mpAccepted').innerText(),delivered.accepted.toLocaleString('bn-BD'));
  assert.equal(scripts.length,1);
  const logged=calls().slice(before);
  assert.equal(logged.length,1,'Replay, reload and status refresh must not resend CAPI');
  assert(!JSON.stringify(logged).includes(token));
  const {pixelId:sentPixel,event}=logged[0];
  assert.equal(sentPixel,pixelId);
  assert.equal(event.event_id,eventId);
  assert.equal(event.event_name,'Purchase');
  assert.equal(event.action_source,'website');
  assert.match(event.user_data.fbc,/^fb\.1\.\d{13}\.Ad_Click-123$/);
  assert(!event.event_source_url.includes('?') && !JSON.stringify(logged).includes('private_note'));
  const digest=createHash('sha256').update('8801700000000').digest('hex');
  assert.deepEqual(event.user_data.ph,[digest]);
  assert(!JSON.stringify(event).includes(body.phone));
  for(const [name,value] of Object.entries(purchase)) assert.deepEqual(event.custom_data[name],value);

  const tracked=()=>page.evaluate(()=>window.fbq?.queue.filter(args=>args[0]==='trackSingle').map(args=>Array.from(args))||[]);
  const names=async()=> (await tracked()).map(event=>event[2]);
  const loaded=()=>page.waitForFunction(()=>window.__pixelStubLoaded===true);
  const verifyLayout=async pageName=>{
    for (const width of [320,390,1350]) {
      await page.setViewportSize({width,height:850});
      const fits=await page.evaluate(async()=>{
        await document.fonts.ready;
        return document.documentElement.scrollWidth<=innerWidth+1 &&
          [...document.querySelectorAll('.saved-products,#pd-saved-actions,.measure-choice')].every(el=>el.scrollWidth<=el.clientWidth+1);
      });
      assert(fits,device+' '+pageName+' overflow at '+width);
      if (process.env.MAHERA_SHOTS) await page.screenshot({
        path:path.join(process.env.MAHERA_SHOTS,device+'-'+pageName+'-'+width+'.png'),scale:'css'
      });
    }
    await page.setViewportSize(portrait);
  };
  const home=await page.goto('/?utm_source=facebook&private_note=never');
  assert.match(home.headers()['content-security-policy'],/https:\/\/connect.facebook.net/);
  await find('#measure-no').waitFor();
  await verifyLayout('pixel-consent');
  await find('#measure-no').press('Enter');
  await find('#find-products').tap();
  await find('#product-finder input').fill('No private search');
  await find('#product-finder input').press('Enter');
  await find('#product-finder input').press('Escape');
  assert.equal(scripts.length,1,'No browsing consent, no SDK');
  await find('#measure-change').tap();
  await find('#measure-yes').press('Enter');
  await loaded();
  assert.deepEqual(await names(),['PageView']);
  assert.equal(new URL(page.url()).search,'');
  assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('mahera.utm')).source),'facebook');
  await find('.hero-buttons a[href="#products"]').tap();
  await page.waitForFunction(()=>window.fbq.queue.some(args=>args[3]?.content_name==='Collection'));
  assert.deepEqual(await names(),['PageView','PageView']);
  await find('#find-products').tap();
  const query=find('#product-finder input');
  await query.fill('0 1 7 0 Private text');
  await query.press('Enter');
  await query.fill('muslima-set');
  await page.waitForFunction(()=>window.fbq.queue.filter(args=>args[2]==='Search').length===2);
  await query.press('Escape');
  assert.deepEqual(await names(),['PageView','PageView','Search','Search']);
  const searches=await tracked();
  assert(!JSON.stringify(searches).includes('Private text'));
  assert.deepEqual(searches.at(-1)[3].content_ids,['muslima-set']);
  assert(searches.at(-1)[3].search_string);
  assert.equal(scripts.length,2,'One SDK for PageView, collection and searches');
  await page.goto('/muslima-set');
  await loaded();
  const view=['PageView','ViewContent'];
  assert.deepEqual(await names(),view);
  assert.equal(await find('#pd-meta-consent').isChecked(),false);
  await find('#pd-add-cart').tap();
  assert.deepEqual(await names(),view,'Missing size cannot add an item');
  await find('#pd-wish').tap();
  await find('#pd-wish').tap();
  assert.deepEqual(await names(),[...view,'AddToWishlist'],'Removing a favorite is not another AddToWishlist');
  await find('button[data-fit="2"]').tap();
  await find('#pd-add-cart').tap();
  await find('#pd-add-cart').tap();
  const cart=[...view,'AddToWishlist','AddToCart'];
  assert.deepEqual(await names(),cart,'A repeated click on the same cart entry counts once');
  assert.deepEqual((await tracked()).at(-1)[3].content_ids,['muslima-set']);
  assert.equal((await tracked()).at(-1)[3].num_items,1);
  await find('#pd-saved-actions').evaluate(el=>el.scrollIntoView({block:'center'}));
  await verifyLayout('pixel-cart');
  await find('.pd-top-button').tap();
  await find('#pd-plus').tap();
  await find('#pd-form [name=name]').fill('Private caller');
  await find('.pd-submit').tap();
  assert.deepEqual(await names(),[...cart,'InitiateCheckout'],'Checkout once, no Purchase or fabricated COD payment');
  // Prevent all outbound navigations, while testing both merchant and developer links.
  await page.evaluate(()=>{
    document.addEventListener('click',event=>{ if (event.target.closest('a')) event.preventDefault(); });
    document.querySelector('.developer-credit').click();
    document.querySelector('.pd-ask').click();
  });
  assert.deepEqual(await names(),[...cart,'InitiateCheckout','Contact']);
  assert(!JSON.stringify(await tracked()).includes('Private caller'));
  assert.equal(scripts.length,3);
  await page.goto('/');
  await loaded();
  await find('.saved-products summary').press('Enter');
  await find('[data-resume="muslima-set"]').tap();
  await page.waitForURL('**/muslima-set#order');
  await loaded();
  await find('#pd-count').waitFor();
  assert.equal(await find('#pd-count').innerText(),'১');
  assert(await page.locator('#pd-size input').nth(2).isChecked());
  assert.deepEqual(await names(),[...view,'InitiateCheckout']);
  await find('#measure-change').tap();
  await find('#measure-no').tap();
  await find('#pd-wish').tap();
  assert.deepEqual(await names(),[...view,'InitiateCheckout'],'Revoking browsing stops subsequent events');
  const sdkCount=scripts.length;
  await page.goto('/order/track');
  assert.equal(await page.locator('#measure-yes').count(),0);
  await page.goto('/muslima-set');
  await find('#pd-form').waitFor();
  assert.equal(await find('#pd-meta-consent').isChecked(),false);
  assert.equal(scripts.length,sdkCount);
  assert.equal(calls().length,before+1,'Browsing and an incomplete order cannot send another CAPI event');
  await settings('GET',()=>page.goto(admin));
  console.log('PASS Pixel storefront consent, category navigation, search privacy, real cart, favorites, COD checkout, Contact, revocation and private routes');

  page.once('dialog',dialog=>dialog.accept());
  const removed=await settings('POST',()=>find('#mpDisconnect').tap());
  assert(!removed.enabled && !removed.hasToken);
  const off=await page.goto('/muslima-set');
  assert(!off.headers()['content-security-policy'].includes('facebook'));
  await find('#pd-form').waitFor();
  assert.equal(await page.locator('#pd-meta-consent').count(),0);
  assert.equal(scripts.length,sdkCount);
  console.log('PASS Meta settings, responsive layout, optional consent, matching browser/CAPI purchase, replay and disconnect');
}

runDevices(metaPixel).catch(error=>{console.error(error);process.exitCode=1});
