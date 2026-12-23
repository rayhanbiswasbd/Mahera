'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices,fillOwner} = require('./mobile.cjs');

async function telegram(page,device,tmp,password) {
  const find = id=>page.locator('#telegram'+id);
  const visible = id=>find(id).waitFor();
  const shot = async label=>{
    await page.evaluate(()=>document.fonts.ready);
    const layout = await page.evaluate(()=>{
      const panel = document.querySelector('#telegramPanel');
      return {overflow: document.documentElement.scrollWidth>innerWidth+1 || panel.scrollWidth>panel.clientWidth+1,
        small:[...panel.querySelectorAll('input')].filter(i=>i.clientWidth && parseFloat(getComputedStyle(i).fontSize)<16).map(i=>i.id)};
    });
    assert.deepEqual(layout,{overflow:false,small:[]},device+' '+label+' '+JSON.stringify(layout));
    if (process.env.MAHERA_SHOTS) await find('Panel').screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-telegram-'+label+'.png'),scale:'css'
    });
  };
  const sends = ()=>fs.readFileSync(path.join(tmp,'telegram.ndjson'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  await page.goto('/admin/notifications');
  await fillOwner(page,tmp,password);
  await page.locator('#auth button[type=submit]').tap();
  await visible('Edit');
  assert.ok(await find('Setup').isHidden());
  await find('Edit').press('Enter');
  await visible('Token');
  assert.ok(await find('Token').evaluate(el=>el===document.activeElement));
  await shot('setup');
  const initial = page.viewportSize();
  for (const width of [320,1280]) {
    await page.setViewportSize({width,height:850});
    await shot('setup-'+width);
  }
  await page.setViewportSize(initial);
  const token = '123456789:abcdefghijklmnopqrstuvwxyz_123456789';
  assert.equal(await find('Token').getAttribute('type'),'password');
  await find('Token').fill(token);
  if (device==='Pixel 7') await find('Chat').fill('-1001234567890');
  await find('Chat').press('Enter');
  await visible('Code');
  const verification = sends().at(-1);
  assert.equal(String(verification.chat_id),device==='Pixel 7'?'-1001234567890':'123456789');
  const code = verification.text.match(/<code>([0-9]{6})<\/code>/)[1];
  assert.equal(await find('Token').inputValue(),'');
  await shot('confirm');
  await find('Code').fill(device==='Pixel 7' ? code.replace(/[0-9]/g,n=>'০১২৩৪৫৬৭৮৯'[Number(n)]) : code);
  await find('Code').press('Enter');
  await visible('Test');
  assert.ok((await find('State').textContent()).includes('চালু'));
  assert.equal(await page.evaluate(token=>JSON.stringify([localStorage,sessionStorage,document.body.innerHTML]).includes(token),token),false);
  await find('Test').tap();
  await find('Hint').filter({hasText:'টেস্ট বার্তা পাঠানো হয়েছে'}).waitFor();
  assert.ok(sends().at(-1).text.includes('পরীক্ষামূলক'));
  await page.reload();
  await visible('Toggle');
  await shot('connected');
  const catalog = await (await page.request.get('/api/site')).json();
  const product = catalog.site.products[0], variant = product.variants[0];
  const response = await page.request.post('/api/order',{data:{
    requestId:require('node:crypto').randomBytes(16).toString('hex'),revision:catalog.revision,
    slug:product.slug,variant:0,size:variant.needsSize ? product.sizes[0] : '',quantity:1,
    zone:'outside',total:variant.price+catalog.site.outsideFee,name:'Demo buyer',address:'Demo address',phone:'01700000914'
  }});
  assert.ok(response.ok());
  await page.locator('#alertRefresh').tap();
  await find('Last').filter({hasText:'পাঠানো হয়েছে'}).waitFor();
  assert.ok(sends().at(-1).text.includes((await response.json()).id));
  await find('Toggle').press('Enter');
  await find('State').filter({hasText:'বন্ধ'}).waitFor();
  await find('Toggle').tap();
  await find('State').filter({hasText:'চালু'}).waitFor();
  page.once('dialog',d=>d.dismiss());
  await find('Remove').tap();
  assert.ok(await find('Test').isVisible());
  page.once('dialog',d=>d.accept());
  await find('Remove').tap();
  await visible('Edit');
  await find('Edit').tap();
  await visible('Token');
  assert.equal(await find('Token').inputValue(),'');
  await find('Token').fill(token);
  await find('Send').tap();
  await visible('Code');
  await find('Back').tap();
  await visible('Token');
  assert.equal(await find('Token').inputValue(),'');
  await find('Edit').tap();
  assert.ok(await find('Setup').isHidden());
  console.log('PASS Telegram verification, privacy, test, pause, resume, confirmed removal, keyboard and layouts');
}

runDevices(telegram).catch(err=>{console.error(err); process.exitCode=1;});
