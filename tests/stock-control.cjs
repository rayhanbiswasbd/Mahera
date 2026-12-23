'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {runDevices}=require('./mobile.cjs');

async function stockControl(page,device,tmp,password) {
  const q=s=>page.locator(s);
  await page.goto('/admin/stock');
  await q('#auth').waitFor();
  const fresh=await q('#auth [name=key]').count();
  if (fresh) {
    assert(/^mahera-ui-mobile-[a-zA-Z0-9_-]+$/.test(path.basename(tmp)));
    assert.equal(path.dirname(tmp),path.resolve(require('node:os').tmpdir()));
    execFileSync('php',['-r',String.raw`
      define('MAHERA_RENDER',true);
      require 'app/api.php';
      $db=Mahera\database($argv[1]);
      $p=Mahera\siteData($db,true)['site']['products'][0];
      $variant=$p['variants'][0];
      foreach (array_slice($p['sizes'],0,2) as $i=>$size) {
          $sku=Mahera\businessSku(['slug'=>$p['slug'],'variant'=>$variant['name'],'size'=>$size]);
          $save=static fn($item)=>Mahera\writeBusiness($db,$item+['sku'=>$sku,'date'=>Mahera\businessToday(),
              'requestId'=>bin2hex(random_bytes(16))]);
          $save(['kind'=>'purchase','quantity'=>1,'unitCost'=>700,'supplier'=>'Test supplier']);
          if (!$i) $save(['kind'=>'adjustment','quantity'=>-1,'note'=>'Test damage']);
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
  await q('#scToggle:enabled').waitFor();
  assert.equal(await q('#scToggle').getAttribute('aria-checked'),'false');
  const toggle=async enabled=>{
    await q('#scToggle').press('Enter');
    await q('#scToggle:enabled[aria-checked="'+enabled+'"]').waitFor();
    await q('#business[aria-busy=false]').waitFor();
  };
  await toggle('true');
  await layout('stock-control');
  const {site}=await (await page.request.get('/api/site')).json();
  const slug=site.products[0].slug;
  await page.goto('/'+slug);
  await q('[data-fit="0"]').waitFor();
  assert(await q('[data-fit="0"]').isDisabled());
  assert(await q('#pd-form [name=size]').first().isDisabled());
  await q('[data-fit="1"]').tap();
  assert(await q('#pd-plus').isDisabled());
  assert.match(await q('#scOrder').innerText(),/১ পিস/);
  await layout('stock-picker');
  await q('[data-fit="2"]').tap();
  assert(await q('#pd-plus').isEnabled());
  await q('#pd-plus').tap();
  await q('[data-fit="1"]').tap();
  assert(await q('#pd-add-cart').isDisabled());
  assert.equal(await q('.pd-submit').getAttribute('aria-disabled'),'true');
  await q('#pd-minus').tap();
  assert.equal(await q('.pd-submit').getAttribute('aria-disabled'),null);
  await page.goto('/admin/stock');
  await q('#scToggle:enabled').waitFor();
  await toggle('false');
  await page.goto('/'+slug);
  await q('[data-fit="0"]').waitFor();
  assert(await q('[data-fit="0"]').isEnabled());
}
runDevices(stockControl).catch(e=>{console.error(e);process.exitCode=1;});
