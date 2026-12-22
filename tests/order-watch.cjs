'use strict';

// Exercise the real dashboard and order API on runDevices' temporary store.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

const receipt = number=>'MH-'+String(number).padStart(12,'0');
const bn = value=>value.toLocaleString('bn-BD');

// Two active phone groups, one historical-only repeat and adjacent age boundaries.
// [order number, calendar days old, status, phone suffix, optional follow-up offset]
const fixtures = [
  [1,1,'new',1,0], [2,0,'new',3], [3,1,'confirmed',2,6], [4,2,'confirmed',1,1],
  [5,8,'rts',4,-1], [6,4,'shipped',5,7], [7,5,'shipped',2,6],
  [8,9,'delivered',1], [9,6,'cancelled',3], [10,4,'preorder',2]
];

function seed(tmp,today) {
  assert.match(path.basename(tmp),/^mahera-ui-mobile-[a-zA-Z0-9_-]+$/);
  assert.equal(path.dirname(tmp),path.resolve(os.tmpdir()));
  const rows = fixtures.map(([n,age,status,suffix])=>[receipt(n),age,status,'0170000060'+suffix]);
  execFileSync('php',['-r',`
    $db = new PDO('sqlite:'.$argv[1]);
    $today = new DateTimeImmutable($argv[2],new DateTimeZone('Asia/Dhaka'));
    $put = $db->prepare("INSERT INTO orders
      (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
      VALUES (?,?,'fixture',?,?,'sanzida-set','সানজিদা সেট','সেট','L',1,500,'inside',0,500,'পরীক্ষা ক্রেতা',?,'ঢাকা, বাংলাদেশ')");
    foreach (json_decode($argv[3],true,16,JSON_THROW_ON_ERROR) as [$id,$age,$status,$phone]) {
      $at = $today->modify('-'.$age.' days');
      $put->execute([$id,$id,gmdate('c',$at->getTimestamp()),$status,$phone]);
    }
  `,path.join(tmp,'mahera.sqlite'),today,JSON.stringify(rows)],{windowsHide:true});
}

async function orderWatch(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const panel = find('#orderWatch');
  const queue = key=>panel.locator('[data-work="'+key+'"]');
  const portrait = page.viewportSize();
  const screenshot = async (name,target=page)=>{
    if (process.env.MAHERA_SHOTS) await target.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-watch-'+name+'.png'),scale:'css'
    });
  };
  await page.goto('/admin');
  await find('#auth').waitFor();
  const fresh = await find('#auth [name=key]').count();
  if (fresh) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await panel.waitFor();
  const today = await find('.work-title time').getAttribute('datetime');
  const day = offset=>new Date(Date.parse(today)+offset*86400000).toISOString().slice(0,10);
  if (fresh) {
    assert.equal(await queue('scheduledDay').count(),7);
    for (const value of await panel.locator('button[data-work] strong').allTextContents()) assert.equal(value.trim(),'০');
    seed(tmp,today);
    const schedules = fixtures.filter(row=>row.length===5).map(([n,,,,offset])=>({id:receipt(n),followUp:day(offset)}));
    await page.evaluate(async schedules=>{
      const {orders} = await api('orders',{});
      for (const {id,followUp} of schedules) {
        const {status,version} = orders.find(row=>row.id===id);
        await api('admin/review',{action:'details',rows:[{id,status,version}],followUp,
          printed:false,crossSale:false,tags:'',note:'PRIVATE'});
      }
    },schedules);
    await page.reload();
    await panel.waitFor();
  }
  const writes = [];
  page.on('request',request=>{
    const route = new URL(request.url()).pathname;
    if (request.method()==='POST' && !['/api/orders','/api/steadfast/poll','/api/admin/fraud-retry'].includes(route)) writes.push(route);
  });
  const lists = {waitingReview:[1],waitingDispatch:[4,5],waitingDelivery:[7],samePhone:[1,3,4,7,10]};
  for (const [key,ids] of Object.entries(lists)) {
    assert.equal((await queue(key).locator('strong').innerText()).trim(),bn(ids.length));
  }
  const days = queue('scheduledDay');
  assert.equal(await days.count(),7);
  const counts = [1,1,0,0,0,0,2];
  assert.equal(await days.first().getAttribute('aria-current'),'date');
  assert.match(await panel.innerText(),/৪টি ফলোআপ/);
  for (const [i,count] of counts.entries()) {
    assert.equal(await days.nth(i).getAttribute('data-work-date'),day(i));
    assert.equal((await days.nth(i).locator('strong').innerText()).trim(),bn(count));
  }
  assert.doesNotMatch(await panel.innerText(),/PRIVATE|017000006/);
  for (const width of [320,portrait.width,768,1350]) {
    await page.setViewportSize({width,height:width>840?900:portrait.height});
    await page.evaluate(()=>document.fonts.ready);
    assert(await panel.evaluate(root=>document.documentElement.scrollWidth<=innerWidth+1 &&
      root.scrollWidth<=root.clientWidth+1 && [...root.querySelectorAll('button[data-work]')].every(
        button=>button.scrollWidth<=button.clientWidth+1 && button.offsetHeight>=44)),device+' watch at '+width);
    if (width!==768) await screenshot('home-'+width,panel);
  }
  await page.setViewportSize(portrait);

  async function results(key,ids,act,date) {
    const [response] = await Promise.all([page.waitForResponse('**/api/orders'),act()]);
    assert(response.ok());
    const payload = response.request().postDataJSON();
    assert.equal(payload.work||'',key);
    if (date) assert.equal(payload.workDate,date);
    await find('#orders[aria-busy=false][data-total="'+ids.length+'"]').waitFor();
    assert.equal(new URL(page.url()).pathname,'/admin/all-orders');
    if (key) assert.equal(await find('#workList').inputValue(),key);
    else assert.equal(await find('#workList').count(),0);
    if (date) assert.equal(await find('#workDate').inputValue(),date);
    const visible = await find('#orders [data-invoice]').allTextContents();
    assert.deepEqual([...visible].sort(),ids.map(receipt).sort(),device+' '+key);
    return visible;
  }
  for (const [key,ids] of Object.entries(lists)) {
    const visible = await results(key,ids,()=>key==='waitingReview'?queue(key).press('Enter'):queue(key).tap());
    for (const n of ids) {
      const row = find('#orders .order').filter({hasText:receipt(n)});
      const age = fixtures.find(([number])=>number===n)[1];
      assert.equal(await row.locator('.ow-age').textContent(),bn(age)+' দিন আগে');
    }
    if (key==='samePhone') {
      assert.equal(await find('[name=sort]').inputValue(),'phone');
      assert.deepEqual(visible.slice(0,2).sort(),[receipt(1),receipt(4)]);
      await results('waitingDelivery',lists.waitingDelivery,()=>find('#workList').selectOption('waitingDelivery'));
    }
    await page.goBack();
    await panel.waitFor();
  }

  await page.setViewportSize({width:320,height:680});
  const other = find('#owOtherDay');
  assert(await find('#owDayForm').isHidden());
  await other.press('Enter');
  await find('#owChooseDate').waitFor();
  assert.equal(await other.getAttribute('aria-expanded'),'true');
  await find('#owChooseDate').fill(day(7));
  await find('#owChooseDate').blur();
  // Poll once with no focus and once with another dashboard card focused.
  // Refresh counts from the server while retaining the unsent day in both cases.
  for (const focusOther of [false,true]) {
    await page.evaluate(async focusOther=>{
      if (focusOther) document.querySelector('#range').focus();
      document.querySelector('#orderWatch [data-work=waitingReview] strong').textContent='stale';
      await loadDashboard(false,true);
    },focusOther);
    assert.equal((await queue('waitingReview').locator('strong').innerText()).trim(),bn(1));
    assert.equal(await other.getAttribute('aria-expanded'),'true');
    assert(await find('#owChooseDate').isVisible());
    assert.equal(await find('#owChooseDate').inputValue(),day(7));
  }
  assert(await panel.evaluate(root=>root.scrollWidth<=root.clientWidth+1 &&
    document.documentElement.scrollWidth<=innerWidth+1));
  await screenshot('custom-day',panel);
  await results('scheduledDay',[6],()=>find('#owDayForm button[type=submit]').tap(),day(7));
  await page.goBack();
  await panel.waitFor();
  await results('scheduledDay',[3,7],()=>days.nth(6).press('Enter'),day(6));
  assert(await find('.work-filter').evaluate(node=>document.documentElement.scrollWidth<=innerWidth+1 &&
    node.scrollWidth<=node.clientWidth+1));
  await screenshot('scheduled-day');
  await find('#search [name=q]').fill(receipt(7));
  await results('scheduledDay',[7],()=>find('#search [type=submit]').tap(),day(6));
  await find('#moreFilters').tap();
  await results('scheduledDay',[3,7],()=>find('#clearFilters').tap(),day(6));
  assert.equal(await find('#search [name=q]').inputValue(),'');
  for (const [offset,ids] of [[0,[1]],[7,[6]],[2,[]]]) {
    await results('scheduledDay',ids,async()=>{
      const date = find('#workDate');
      await date.fill(day(offset));
      await date.blur(); // WebKit commits date inputs on blur.
    },day(offset));
  }
  await results('',fixtures.map(([n])=>n),()=>find('.work-filter [data-orders]').tap());
  assert.equal(await find('#workDate').count(),0);
  assert.deepEqual(writes,[]);
  console.log('PASS',device,'order ages, same-phone groups, exact Dhaka follow-ups, search, reset, keyboard and widths');
}
runDevices(orderWatch).catch(error=>{console.error(error);process.exitCode=1;});
