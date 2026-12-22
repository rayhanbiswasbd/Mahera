'use strict';

// Print is stubbed. Only the disposable local server from mobile.cjs receives data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function invoice(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const dialog = find('#orderTools');
  const paper = find('#invoiceSheet');
  const phoneSize = page.viewportSize();
  const ios = device.startsWith('iPhone');
  const money = value=>(value<0?'−':'')+'৳'+Math.abs(value).toLocaleString('bn-BD');
  await page.goto('/admin/all-orders');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await find('#search').waitFor();
  const {manual,web,unit,brand,fee}=await page.evaluate(async ios=>{
    const {site,revision} = await api('admin/site');
    const product = site.products.find(p=>p.slug==='sanzida-set');
    const line = (i,quantity)=>({slug:product.slug,variant:0,size:product.sizes[i],quantity});
    const unit = product.variants[0].price;
    const requestId = ()=>crypto.randomUUID().replaceAll('-','');
    const base = {revision,zone:'inside',address:'১২, পরীক্ষার ঠিকানা, ঢাকা',phone:'01700000891'};
    const manual = await api('admin/orders',{...base,name:'তানিয়া <img> & তানভীর',requestId:requestId(),
      mode:'approved',discount:110,advance:500,fee:95,items:[line(0,2),line(1,3)],
      transactionId:'PRIVATE-M-'+(ios?1:2),note:'PRIVATE NOTE',branch:'PRIVATE STAFF'});
    const coupon = ios?'PRIVATEIOS':'PRIVATEPIX';
    await api('admin/coupons',{action:'save',code:coupon,kind:'fixed',amount:75,minimum:0,cap:0,
      maxUses:0,startsOn:'',endsOn:'',active:true,version:0});
    const fee = site.insideFee;
    const web = await api('order',{...base,...line(0,2),name:'আফিয়া ইসলাম',coupon,
      requestId:requestId(),total:unit*2-75+fee});
    await api('admin/advance',{id:web.id,amount:250,method:'bkash',verified:true,
      version:0,transactionId:'PRIVATE-W-'+(ios?1:2)});
    await api('status',{id:web.id,status:'delivered'});
    return {manual,web,unit,brand:site.brand,fee};
  },ios);
  await page.reload();
  await page.evaluate(()=>{window.print=()=>window.printCount=(window.printCount||0)+1;});
  const row = id=>find('#orders .order').filter({hasText:id});
  const open = id=>row(id).locator('[data-order-tools]');
  await open(manual.id).waitFor();
  await row(web.id).locator('[data-pick]').check();

  async function checkPdf(name,multi=false) {
    const pdf = await page.pdf({preferCSSPageSize:true});
    const raw = pdf.toString('latin1');
    const pages = raw.match(/\/Type\s*\/Page\b/g);
    assert(multi ? pages.length>1 : pages.length===1);
    const box = /\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/.exec(raw);
    assert(box && Math.abs(+box[1]-595)<2 && Math.abs(+box[2]-842)<2,'A4 PDF');
    if (process.env.MAHERA_SHOTS) fs.writeFileSync(path.join(process.env.MAHERA_SHOTS,name+'.pdf'),pdf);
  }

  for (const [index,id,other,amounts] of [
    [1,manual.id,web.id,[5*unit,-110,95,manual.total,-500,manual.total-500]],
    [2,web.id,manual.id,[2*unit,-75,fee,web.total,-250,web.total-250]]
  ]) {
    await open(id).tap();
    await dialog.waitFor();
    const button = dialog.locator('#printInvoice');
    if (index===1) await button.press('Enter');
    else await button.tap();
    assert.equal(await page.evaluate(()=>window.printCount),index);
    assert.equal(await paper.count(),1);
    assert(await paper.isHidden());
    await page.setViewportSize({width:673,height:1010});
    await page.emulateMedia({media:'print'});
    assert(await paper.isVisible());
    assert(await find('#app').isHidden());
    assert(await dialog.isHidden());
    const text = await paper.innerText();
    for (const shown of [id,brand,'01700000891','পরীক্ষার ঠিকানা',index===1?'তানিয়া <img> & তানভীর':'আফিয়া ইসলাম'])
      assert(text.includes(shown),shown);
    for (const hidden of [other,'PRIVATE','ফ্রড','ব্ল্যাকলিস্ট','বাকি','ডেলিভারি হয়েছে','Delivered'])
      assert(!text.includes(hidden),hidden);
    assert.equal(await paper.locator('img,script,button').count(),0);
    assert.deepEqual(await paper.locator('dd').allTextContents(),amounts.map(money));
    assert.equal(await paper.locator('tbody tr').count(),index===1?2:1);
    assert.deepEqual(await paper.locator('tbody tr').first().locator('td:not(:first-child)').allTextContents(),
      ['২',money(unit),money(2*unit)]);
    await page.evaluate(()=>document.fonts.ready);
    assert(await paper.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if (process.env.MAHERA_SHOTS) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-invoice-'+index+'.png'),scale:'css'
    });
    if (!ios) await checkPdf('invoice-'+index);
    await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
    await page.emulateMedia({media:'screen'});
    await page.setViewportSize(phoneSize);
    assert.equal(await paper.count(),0);
    assert.equal(await find('html.invoice-print').count(),0);
    assert(await dialog.isVisible());
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    assert(await row(web.id).locator('[data-pick]').isChecked());
  }

  // A paid-in-full order, long item names, missing print support and mismatched totals.
  await page.evaluate(()=>{
    const items = Array.from({length:30},(_,i)=>({product:'<b>নমুনা</b> '+i+' পণ্য'.repeat(12),
      variant:'কালো',size:'মাঝারি',quantity:1,unitPrice:100}));
    window.sample={id:'MH-TEST',createdAt:'2026-12-20T20:00:00Z',name:'টেস্ট',address:'ঢাকা',
      phone:'01700000891',manual:{items,advance:3000},fee:0,total:3000,due:0};
  });
  const run = ()=>page.evaluate(()=>printOrderInvoice(window.sample,{brand:'Mahera'}));
  assert(await run());
  assert.equal(await paper.locator('dd').last().textContent(),money(0));
  assert.equal(await paper.locator('tbody b').count(),0);
  assert.match(await paper.locator('.iv-details').textContent(),/২১ ডিসেম্বর/);
  await page.emulateMedia({media:'print'});
  assert(await paper.isVisible());
  if (!ios) await checkPdf('invoice-long',true);
  await page.emulateMedia({media:'screen'});
  await page.keyboard.press('Tab');
  assert.equal(await paper.count(),0);
  await page.evaluate(()=>{window.sample.due=1;});
  assert.equal(await run(),false);
  await page.evaluate(()=>{window.sample.due=0;window.print=()=>{throw Error('unavailable');};});
  assert.equal(await run(),false);
  await page.evaluate(()=>{window.print=undefined;});
  assert.equal(await run(),false);
  assert.equal(await paper.count(),0);
  assert.equal(await find('html.invoice-print').count(),0);
  console.log('PASS',device,'customer invoice, discounts, advances, delivery, print isolation and cleanup');
}
runDevices(invoice).catch(error=>{console.error(error);process.exitCode=1;});
