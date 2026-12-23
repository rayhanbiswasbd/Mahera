'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {runDevices}=require('./mobile.cjs');

async function returnAnalytics(page,device,tmp,password) {
  const q=s=>page.locator(s);
  await page.goto('/admin/return-analytics');
  await q('#auth').waitFor();
  const fresh=await q('#auth [name=key]').count();
  if (fresh) {
    assert(/^mahera-ui-mobile-[a-zA-Z0-9_-]+$/.test(path.basename(tmp)));
    assert.equal(path.dirname(tmp),path.resolve(require('node:os').tmpdir()));
    execFileSync('php',['-r',String.raw`
      define('MAHERA_RENDER',true);
      require 'app/api.php';
      $db=Mahera\database($argv[1]);
      $put=$db->prepare("INSERT INTO orders
         (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
         VALUES (?,?,'fixture',?,?,?,?, 'ফুল সেট','M',1,1200,'inside',60,1260,'Private buyer','01700000123',?)");
      foreach (['returned','cancelled','delivered','delivered','cancelled','shipped','new'] as $i=>$status) {
          $id='ra-'.$i;
          $put->execute([$id,$id,gmdate('c'),$status,'dress-'.($i%3),['জায়না সেট','মুসলিমা সেট','তাসফিয়া সেট'][$i%3],
              $i%2===0?'Sample street, Dhaka':'Sample street, Gazipur']);
          Mahera\recordUtm($db,$id,['source'=>'facebook','id'=>'123456789012345678','campaign'=>'ঈদ অফার']);
      }
    `,tmp],{windowsHide:true});
    await q('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await q('#auth [name=repeat]').fill(password);
  }
  await q('#auth [name=password]').fill(password);
  await Promise.all([page.waitForResponse('**/api/admin/fraud-retry').then(r=>r.finished()),q('#auth button').tap()]);
  async function layout(key) {
    for (const width of [320,390,768,1350]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(()=>{scrollTo(0,0);return document.fonts.ready;});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
        [...document.querySelectorAll('#raTabs button,#raList,.sc-policy')].every(el=>el.scrollWidth<=el.clientWidth+1)),
        device+' '+key+' width '+width);
      if (process.env.MAHERA_SHOTS && [390,1350].includes(width)) await page.screenshot({
        path:path.join(process.env.MAHERA_SHOTS,device+'-'+key+'-'+width+'.png'),scale:'css'
      });
    }
  }
  await q('.ra-item').first().waitFor();
  assert.deepEqual(await q('#raStats strong').allInnerTexts(),['৭','১','০','২']);
  await layout('return-analytics');
  await q('[data-ra=district]').press('Enter');
  assert.equal(await q('.ra-item').count(),2);
  assert.doesNotMatch(await q('#raList').innerText(),/Private|Sample|01700000123/);
  await q('#raSort').selectOption('cancelled');
  await q('#raQuery').fill('গাজীপুর');
  assert.equal(await q('.ra-item').count(),1);
  await q('[data-ra=campaign]').tap();
  assert.match(await q('#raList').innerText(),/ঈদ অফার/);
  const [file]=await Promise.all([page.waitForEvent('download'),q('#raCsv').tap()]);
  const contents=fs.readFileSync(await file.path(),'utf8');
  assert.match(contents,/123456789012345678/);
  assert.doesNotMatch(contents,/Private|01700000123|Sample/);
  await file.delete();
  for (const key of ['from','to']) await q('#raDates [name='+key+']').fill('2002-01-01');
  await q('#raDates button').press('Enter');
  await q('#raData:not([hidden])').waitFor();
  assert.equal(await q('.ra-item').count(),0);
  assert(await q('#raCsv').isDisabled());
}
runDevices(returnAnalytics).catch(e=>{console.error(e);process.exitCode=1;});
