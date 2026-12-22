'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

// HTTP checks cover genuine order dates. Use a fixed reporting day to cover
// both sides of each age boundary, leap day and an undated legacy order.
async function receivables(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const today='2024-03-07';
  const date = n=>new Date(Date.parse(today)-86400000*n).toISOString().slice(0,10);
  const order = (id,n,carrier='Steadfast',due=800)=>({
    id,status:'delivered',date:date(n ?? 60),deliveryDay:n==null?null:date(n),
    cod:1000,paid:900-due,fees:100,due,carrier,product:'স্যাম্পল',note:'Private note',phone:'01700005221'
  });
  const rows = [
    order('FRESH',0), order('SIX',6,''), order('SEVEN',7),
    order('FOURTEEN',14,'',50), order('FIFTEEN',15), order('LEGACY',null),
    order('SETTLED',36,'',0), {...order('REVERSED',15,'',-10),status:'returned'},
    ...Array.from({length:22},(_,i)=>order('OLDER-'+(i+10),i+16,'',20))
  ];
  const writes=[];
  await page.route('**/api/admin/business*',async route=>{
    if (route.request().method()!=='GET') { writes.push('changed'); return route.abort(); }
    const response=await route.fetch();
    const data=await response.json();
    Object.assign(data,{today,from:'2024-03-01',to:today,orders:rows});
    data.summary.due=rows.reduce((sum,row)=>sum+Math.max(0,row.due),0);
    await route.fulfill({response,json:data});
  });
  await page.goto('/admin/payments');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  const age=find('#bizAge'), carrier=find('#bizCarrier'), due=find('#bizDue'), save=find('#dueDownload');
  const ids=()=>find('#bizResults [data-collect]').allTextContents();
  const csv=async()=>{
    const [file]=await Promise.all([page.waitForEvent('download'),save.press('Enter')]);
    assert.equal(file.suggestedFilename(),'mahera-due-2024-03-07.csv');
    const text=fs.readFileSync(await file.path(),'utf8');
    await file.delete();
    assert.equal(text.charCodeAt(0),0xfeff);
    assert.doesNotMatch(text,/Private|01700005221|SETTLED|REVERSED/);
    return text.trim().split('\r\n');
  };
  await age.waitFor();
  await find('#bizEntry [name=reference]').fill('আমার খসড়া');
  await age.selectOption('recent');
  assert.deepEqual(await ids(),['SIX','FRESH']);
  assert.equal(await due.getAttribute('aria-pressed'),'true');
  await age.selectOption('week');
  assert.deepEqual(await ids(),['FOURTEEN','SEVEN']);
  assert.match(await find('#bizOutstanding').innerText(),/৮৫০/);
  const week=await csv();
  assert.equal(week.length,3);
  assert.ok(week[2].includes('"2024-02-29","7","Steadfast","1000","100","100","800"'));
  await carrier.selectOption('unknown');
  assert.deepEqual(await ids(),['FOURTEEN']);
  await carrier.selectOption('booked');
  assert.deepEqual(await ids(),['SEVEN']);
  await age.selectOption('unknown');
  assert.deepEqual(await ids(),['LEGACY']);
  assert.match(await find('#bizResults').innerText(),/তারিখ অজানা/);
  assert.ok((await csv())[1].includes('"LEGACY","",""'));
  await carrier.selectOption('');
  await age.selectOption('older');
  assert.equal((await ids()).length,20);
  const all=await csv();
  assert.equal(all.length,24,'All matching amounts, including the next page');
  assert.ok(all[1].includes('OLDER-31') && all.at(-1).includes('FIFTEEN'));
  await find('#bizResults [data-more]').tap();
  assert.equal((await ids()).length,23);
  await find('#bizSearch').fill('older-৩১');
  assert.deepEqual(await ids(),['OLDER-31']);
  await find('#bizSearch').fill('SETTLED');
  assert.ok(await save.isDisabled());
  await due.press('Enter');
  assert.equal(await age.inputValue(),'');
  await find('#bizSearch').fill('');
  await age.selectOption('week');
  await find('[data-collect="SEVEN"]').tap();
  assert.equal(await find('#bizEntry [name=orderId]').inputValue(),'SEVEN');
  assert.equal(await find('#bizEntry [name=reference]').inputValue(),'আমার খসড়া');
  for (const width of [320,390,768,1350]) {
    await page.setViewportSize({width,height:width>840?900:820});
    await find('#bizOrders').evaluate(el=>el.scrollIntoView({block:'start'}));
    assert.ok(await page.evaluate(async()=>{
      await document.fonts.ready;
      return document.documentElement.scrollWidth<=innerWidth+1 &&
        [...document.querySelectorAll('#bizOrders,.biz-aging,.biz-age-result,#dueDownload')].every(el=>el.scrollWidth<=el.clientWidth+1);
    }),device+' overflow at '+width);
    if (process.env.MAHERA_SHOTS && [320,1350].includes(width)) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-due'+width+'.png'),scale:'css'
    });
  }
  assert.deepEqual(writes,[]);
  console.log('PASS',device,'COD age boundaries, filters, collection draft, CSV across pages and no ledger writes');
}
runDevices(receivables).catch(error=>{console.error(error);process.exitCode=1;});
