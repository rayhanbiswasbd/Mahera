'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {runDevices}=require('./mobile.cjs');

async function backups(page,device,tmp,password) {
  const q=s=>page.locator(s).first();
  const tap=s=>q(s).tap();
  const message=text=>page.locator('#bkStatus').filter({hasText:text}).waitFor();
  await page.goto('/admin/backups');
  await q('#auth').waitFor();
  if (await q('#auth [name=key]').count()) {
    await q('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await q('#auth [name=repeat]').fill(password);
  }
  await q('#auth [name=password]').fill(password);
  await tap('#auth button');
  await q('#bkAuto:enabled').waitFor();
  if (!await q('#bkAuto').isChecked()) {
    await tap('#bkAuto');
    await message('চালু হয়েছে');
  }
  await page.goto('/admin');
  await q('#dashboard .dash-grid').waitFor();
  await page.goto('/admin/backups');
  await q('.bk-daily').waitFor();
  await tap('#bkCreate');
  await message('তৈরি ও যাচাই');
  assert.equal(await q('.bk-manual').innerText(),'নিজের তৈরি');
  await tap('[data-bk-verify]');
  await message('যাচাই হয়েছে');
  assert(!await q('#notice').isVisible(),'No additional action fired from backup verification');
  for (const width of [320,390,768,1350]) {
    await page.setViewportSize({width,height:850});
    const ok=await page.evaluate(async()=>{
      await document.fonts.ready;
      window.scrollTo(0,0);
      return document.documentElement.scrollWidth<=innerWidth+1 &&
        [...document.querySelectorAll('#backups button')].every(el=>!el.clientWidth ||
          (el.offsetHeight>=44 && el.scrollWidth<=el.clientWidth+2));
    });
    assert(ok,device+' layout at '+width);
    if (process.env.MAHERA_SHOTS && [390,1350].includes(width)) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-backups-'+width+'.png'),scale:'css'
    });
  }
  await page.setViewportSize({width:320,height:568});
  await q('[data-bk-restore]').press('Enter');
  const dialog='#bkDialog[open]';
  await q(dialog).waitFor();
  assert(await q(dialog).evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await q('#bkCancel').press('Escape');
  await q(dialog).waitFor({state:'hidden'});
  await tap('[data-bk-restore]');
  await q(dialog+' [name=confirm]').check();
  await q(dialog+' [name=password]').fill(password);
  await tap(dialog+' [type=submit]');
  await message('রিস্টোর সম্পন্ন');
  await q('.bk-safety').waitFor();
  assert(await q('#bkAuto').isChecked());
  assert(!await page.evaluate(p=>JSON.stringify([localStorage,sessionStorage]).includes(p),password));
  console.log('PASS daily, manual, verification, keyboard dialog, safe restore and small-screen layout');
}
runDevices(backups).catch(error=>{console.error(error);process.exitCode=1});
