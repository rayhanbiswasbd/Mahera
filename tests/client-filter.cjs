'use strict';

// Only use the isolated runDevices database. Each phone has one customer profile.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');
const phone = n=>'01700000'+String(n).padStart(3,'0');
const bn = n=>n.toLocaleString('bn-BD');

function seed(tmp) {
  assert.equal(path.dirname(tmp),path.resolve(os.tmpdir()));
  assert.match(path.basename(tmp),/^mahera-ui-mobile-[\w-]+$/);
  const rows = [];
  const add = (n,age,status,amount)=>rows.push([phone(n),age,status,amount,(n===25?'অন্য':'নমুনা')+' ক্রেতা '+bn(n)]);
  for (let n=1;n<=22;n++) {
    add(n,45,'delivered',100*n);
    add(n,n<=2?31-n:22-n,'delivered',100*n);
  }
  add(3,0,'delivered',50);
  add(23,50,'delivered',500);
  add(24,80,'cancelled',700);
  add(25,40,'delivered',200);
  add(25,2,'returned',400);
  rows.sort((a,b)=>b[1]-a[1]);
  execFileSync('php',['-r',`
    $db = new PDO('sqlite:'.$argv[1]);
    $today = new DateTimeImmutable('today',new DateTimeZone('Asia/Dhaka'));
    $put=$db->prepare("INSERT INTO orders
      (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
      VALUES (?,?,'fixture',?,?,'sanzida-set','সানজিদা সেট','সেট','L',1,?,'inside',0,?,?,?,'ঢাকা, বাংলাদেশ')");
    foreach(json_decode($argv[2],true,16,JSON_THROW_ON_ERROR) as $index=>[$phone,$age,$status,$amount,$name]) {
      $at=$today->modify('-'.$age.' days');
      $id='MH-'.str_pad((string)$index,12,'0',STR_PAD_LEFT);
      $put->execute([$id,$id,gmdate('c',$at->getTimestamp()),$status,$amount,$amount,$name,$phone]);
    }
  `,path.join(tmp,'mahera.sqlite'),JSON.stringify(rows)],{windowsHide:true});
}

async function clientFilters(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const form = find('#clientSearch');
  const q = form.locator('input[name=q]');
  const segment = form.locator('select[name=segment]');
  const sort = form.locator('select[name=sort]');
  const rows = find('#clientRows [data-client]');
  const portrait = page.viewportSize();
  await page.goto('/admin/customers');
  await find('#auth').waitFor();
  const fresh = await find('#auth [name=key]').count();
  if (fresh) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await form.waitFor();
  if (fresh) {
    assert.equal(await rows.count(),0);
    seed(tmp);
    await page.evaluate(phone=>api('admin/customer-tools',{action:'block',phone,version:0,reason:'PRIVATE BLOCK NOTE'}),phone(1));
    await page.reload();
    await form.waitFor();
  }

  const change = async act=>{
    const [res] = await Promise.all([page.waitForResponse('**/api/admin/clients'),act()]);
    assert.equal(res.request().method(),'POST');
    assert(res.ok());
    await find('#insights[aria-busy=false]').waitFor();
    assert.equal(new URL(page.url()).search,'');
    return res.json();
  };
  const apply = async (group,order,query='')=>{
    await q.fill(query);
    await segment.selectOption(group);
    await sort.selectOption(order);
    return change(()=>form.locator('button[type=submit]').press('Enter'));
  };
  const checkCount = async (total,repeat,purchased)=>{
    const displayed = await find('#insights .report-totals dd').allTextContents();
    assert.deepEqual(displayed,[bn(total)+' জন',bn(repeat)+' জন','৳'+bn(purchased)]);
  };
  const first = async n=>assert((await rows.first().innerText()).includes(phone(n)));
  await checkCount(25,23,51350);
  const repeats = await apply('repeat','spend','নমুনা');
  assert.equal(repeats.total,22);
  assert.equal(await rows.count(),20);
  await first(22);
  await checkCount(22,22,50650);

  for (const width of [320,portrait.width,768,1350]) {
    await page.setViewportSize({width,height:width>840?900:portrait.height});
    await page.evaluate(()=>document.fonts.ready);
    assert(await form.evaluate(node=>document.documentElement.scrollWidth<=innerWidth+1 &&
      node.scrollWidth<=node.clientWidth+1 && [...node.querySelectorAll('button, input, select')].every(
        el=>el.offsetHeight>=44 && el.scrollWidth<=el.clientWidth+1)),device+' filter width '+width);
    if (process.env.MAHERA_SHOTS && [320,1350].includes(width)) {
      await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-client-'+width+'.png'),scale:'css'});
    }
  }
  await page.setViewportSize(portrait);
  await change(()=>find('[data-turn="1"]').tap());
  assert.equal(await rows.count(),2);
  await first(2);
  await checkCount(22,22,50650);
  await change(()=>rows.first().press('Enter'));
  const memo = find('#clientNote textarea');
  const text = 'অভ্যন্তরীণ খসড়া '+device;
  await memo.fill(text);
  page.once('dialog',dialog=>dialog.dismiss());
  await find('[data-client-back]').tap();
  assert.equal(await memo.inputValue(),text);
  await change(()=>find('#clientNote button[type=submit]').tap());
  await change(()=>find('[data-client-back]').tap());
  assert.equal(await segment.inputValue(),'repeat');
  assert.equal(await sort.inputValue(),'spend');
  assert.equal(await q.inputValue(),'নমুনা');
  assert.equal(await rows.count(),2);
  assert(!(await find('#insights').innerText()).includes(text));
  await change(()=>rows.first().tap());
  assert.equal(await memo.inputValue(),text);
  await change(()=>find('[data-client-back]').tap());

  await change(()=>form.locator('[data-block-filter]').tap());
  await first(1);
  await checkCount(1,1,200);
  assert.equal(await form.locator('[data-block-filter]').getAttribute('aria-pressed'),'true');
  assert(!(await find('#insights').innerText()).includes('PRIVATE BLOCK NOTE'));
  await apply('returns','recent');
  assert.equal(await rows.count(),0);
  await find('#clientRows .insight-empty').waitFor();
  await change(()=>form.locator('[data-clear-search]').tap());
  assert.equal(await segment.inputValue(),'');
  assert.equal(await sort.inputValue(),'recent');
  assert.equal(await form.locator('[data-block-filter]').getAttribute('aria-pressed'),'false');
  await checkCount(25,23,51350);
  await apply('single','recent');
  await checkCount(2,0,500);
  await apply('inactive','oldest');
  await checkCount(2,1,700);
  await first(23);
  assert((await rows.last().innerText()).includes(phone(1)));
  await apply('returns','recent');
  await checkCount(1,1,200);
  await first(25);
  await apply('repeat','delivered');
  await first(3);
  await apply('repeat','spend',phone(12));
  await checkCount(1,1,2400);
  await first(12);
  console.log('PASS',device,'customer segments, sales ranking, full totals, 30-day boundary, blacklist, paging, drafts and reset');
}
runDevices(clientFilters).catch(error=>{console.error(error);process.exitCode=1;});
