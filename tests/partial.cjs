'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {runDevices}=require('./mobile.cjs');

async function partial(page,device,tmp,password) {
  const q=s=>page.locator(s);
  await page.goto('/admin/partial');
  await q('#auth').waitFor();
  if (await q('#auth [name=key]').count()) {
    assert(/^mahera-ui-mobile-[a-zA-Z0-9_-]+$/.test(path.basename(tmp)));
    assert.equal(path.dirname(tmp),path.resolve(require('node:os').tmpdir()));
    execFileSync('php',['-r',String.raw`
      define('MAHERA_RENDER',true);
      require 'app/api.php';
      $db=Mahera\database($argv[1]);
      $insert=$db->prepare("INSERT INTO orders
         (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
         VALUES (?,?,'fixture',?,'partial','blue',?,'ফুল সেট','M',3,1200,'inside',60,3660,'Private buyer','01700000123','Private address')");
      foreach (['জায়না সেট','মুসলিমা সেট'] as $i=>$title) {
          $id='MH-1133AA22550'.$i;
          $insert->execute([$id,$id,gmdate('c'),$title]);
          Mahera\recordBusinessDate($db,$id,'partial');
      }
    `,tmp],{windowsHide:true});
    await q('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await q('#auth [name=repeat]').fill(password);
  }
  await q('#auth [name=password]').fill(password);
  await q('#auth button').tap();
  const wait=()=>q('#partial[aria-busy=false] .part-card').first().waitFor();
  await wait();
  assert.equal(await q('.part-card').count(),2);
  const card=q('.part-card').first();
  const field=name=>card.locator('[name='+name+']');
  await card.locator('summary').press('Enter');
  await field('kept').fill('2');
  await field('damaged').fill('2');
  assert(!await field('damaged').evaluate(e=>e.checkValidity()));
  await field('damaged').fill('0');
  await field('collected').fill('2460');
  assert.match(await card.locator('.part-good').innerText(),/১ পিস/);
  assert.match(await card.locator('output').innerText(),/২,৪৬০/);
  for (const width of [320,390,768,1350]) {
    await page.setViewportSize({width,height:980});
    await page.evaluate(async()=>{await document.fonts.ready;window.scrollTo(0,0);});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
      [...document.querySelectorAll('#partial input:not([type=checkbox]),#partial select')].every(el=>parseFloat(getComputedStyle(el).fontSize)>=16) &&
      [...document.querySelectorAll('#partial button,#partial summary')].every(el=>!el.clientWidth || el.scrollWidth<=el.clientWidth+1)),
      device+' overflow '+width);
    if (process.env.MAHERA_SHOTS && [390,1350].includes(width)) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-partial-'+width+'.png'),scale:'css'
    });
  }
  await page.setViewportSize({width:390,height:844});
  const save=async text=>{
    await field('confirm').check();
    await card.locator('[type=submit]').tap();
    await q('.part-notice').filter({hasText:text}).waitFor();
    await q('#partial[aria-busy=false]').waitFor();
  };
  await save('হিসাব সেভ হয়েছে');
  await q('.part-filter [name=state]').selectOption('done');
  await q('.part-filter [type=submit]').press('Enter');
  await q('.part-orders .part-card:only-child').waitFor();
  await card.locator('summary').tap();
  assert.match(await card.locator('.part-summary').innerText(),/২,৪৬০/);
  await save('হিসাব আবার খোলা');
  await q('.part-orders > p').waitFor();
  assert.doesNotMatch(await q('#partial').innerText(),/Private|01700000123/);
}

runDevices(partial).catch(error=>{console.error(error);process.exitCode=1;});
