'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {runDevices}=require('./mobile.cjs');

async function campaigns(page,device,tmp,password) {
  const f=s=>page.locator(s);
  await page.goto('/admin/campaigns');
  await f('#auth').waitFor();
  const setup=await f('#auth [name=key]').count();
  if (setup) {
    await f('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await f('#auth [name=repeat]').fill(password);
  }
  await f('#auth [name=password]').fill(password);
  await Promise.all([page.waitForResponse('**/api/admin/fraud-retry').then(r=>r.finished()),f('#auth button').tap()]);
  await f('.cr-empty').waitFor();
  const accountId='123456789012345';
  const ads=body=>page.evaluate(body=>api('admin/facebook-ads',body),{accountId,...body});
  const connect=await ads({action:'connect',version:'',accessToken:'verified-token-demo'});
  const {accounts:[account]}=await ads({action:'rate',bdtRate:'120',version:connect.accounts[0].version});
  if (setup) {
    await page.evaluate(async ()=>{
      const {site,revision}=await api('site');
      const p=site.products[0],v=p.variants[0];
      const {stock,today}=await api('admin/business');
      const item=stock.find(line=>line.slug===p.slug && line.variant===v.name && line.size===(v.needsSize?p.sizes[0]:''));
      await api('admin/business',{kind:'purchase',date:today,requestId:'67890123456789012345678901234567',
        sku:item.sku,quantity:3,unitCost:400,supplier:'Fixture'});
      const order=await api('order',{requestId:'12345678901234567890123456789012',revision,slug:p.slug,
        variant:0,size:v.needsSize?p.sizes[0]:'',quantity:3,zone:'outside',total:v.price*3+site.outsideFee,
        name:'Private buyer',address:'Private address',phone:'01700000000',
        utm:{id:'123456789012345678',source:'facebook',campaign:'Demo'}});
      await api('status',{id:order.id,status:'delivered'});
    });
  }
  await page.reload();
  await f('#campaignFilter').waitFor();
  assert.equal(await f('[data-cr-range="7"]').getAttribute('aria-pressed'),'true');

  await f('.cr-watch summary').press('Enter');
  await f('#crLimits [name=budget]').fill('১০');
  await f('#crLimits [name=minRoas]').fill('4.4');
  await f('#crLimits [name=maxCpo]').fill('5');
  await f('#crLimits button').tap();
  await f('#crSaved').filter({hasText:'সীমা সেভ হয়েছে'}).waitFor();
  assert.match(await f('#crWarnings').innerText(),/দৈনিক বাজেট ছাড়িয়েছে/);
  await f('.cr-watch summary').press('Enter');
  await f('#campaignFilter [type=submit]').press('Enter');
  await f('.cr-row').first().waitFor();
  assert.equal(await f('.cr-row').count(),3);
  assert.deepEqual(await f('.cr-stats strong').allInnerTexts(),['৭০ USD','১২','২৮০ USD','৪×','৫.৮৩ USD']);
  assert.match(await f('.cr-summary .cr-shop').innerText(),/ডেলিভারি ১/);
  assert.equal(await f('.cr-row reach').count(),0);
  assert.match(await f('#crWarnings').innerText(),/১টি ক্যাম্পেইন/);
  await f('.cr-row .cr-profit summary').first().press('Enter');
  assert.match(await f('.cr-row .cr-profit').first().innerText(),/১,২০০/);
  await f('.cr-row .cr-profit summary').first().press('Enter');
  await f('.cr-watch summary').press('Enter');
  for (const width of [320,390,768,1024,1350]) {
    await page.setViewportSize({width,height:960});
    await page.evaluate(()=>{scrollTo(0,0);return document.fonts.ready;});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
      [...document.querySelectorAll('.cr-row, .cr-summary, #campaignFilter, .cr-controls')].every(el=>el.scrollWidth<=el.clientWidth+1) &&
      [...document.querySelectorAll('#campaignFilter input,.cr-controls input')].every(el=>parseFloat(getComputedStyle(el).fontSize)>=16)),
      device+' layout '+width);
    if (process.env.MAHERA_SHOTS && [390,1350].includes(width)) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-campaigns-'+width+'.png'),scale:'css'
    });
  }
  await f('.cr-controls select').selectOption('cpo');
  assert.match(await f('.cr-row h3').first().innerText(),/ঈদ/);
  await f('.cr-controls input').fill('reach');
  assert.equal(await f('.cr-row').count(),1);
  assert.equal(await f('.cr-row h3').innerText(),'Demo <Reach>');
  await f('.cr-controls input').fill('123456789012345678');
  const [csv]=await Promise.all([page.waitForEvent('download'),f('#crCsv').tap()]);
  const report=fs.readFileSync(await csv.path(),'utf8');
  assert.match(report,/123456789012345678/);
  assert.doesNotMatch(report,/Private|token-demo|Reach|123456789012345679/);
  await csv.delete();
  await f('.cr-controls input').fill('missing');
  assert(await f('#crCsv').isDisabled());
  await f('[data-cr-range="1"]').tap();
  assert.equal(await f('.cr-row').count(),0);
  assert.equal(await f('#campaignFilter [name=from]').inputValue(),await f('#campaignFilter [name=to]').inputValue());
  await page.goto('/admin/notifications');
  await f('#alertCampaigns').waitFor();
  assert.match(await f('#alertCampaigns').innerText(),/দৈনিক বাজেট ছাড়িয়েছে/);
  await f('#alertCampaigns [data-view=campaigns]').tap();
  await f('#campaignFilter').waitFor();
  assert.equal(await f('#crLimits [name=budget]').inputValue(),'10');
  await ads({action:'disconnect',version:account.version});
}

runDevices(campaigns).catch(error=>{console.error(error);process.exitCode=1;});
