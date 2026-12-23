'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {runDevices}=require('./mobile.cjs');

async function utm(page,device,tmp,password) {
  const q=s=>page.locator(s).first();
  const fill=(s,v)=>q(s).fill(v);
  const id=device.startsWith('iPhone')?'120709347691845021':'120709347691845022';
  await page.goto('/admin/utm');
  await q('#auth').waitFor();
  if (await page.locator('#auth [name=key]').count()) {
    await fill('#auth [name=key]',fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await fill('#auth [name=repeat]',password);
  }
  await fill('#auth [name=password]',password);
  // Wait for the owner poll before navigating away so WebKit never aborts it mid-response.
  const poll=()=>page.waitForResponse('**/api/admin/fraud-retry').then(r=>r.finished());
  await Promise.all([poll(),q('#auth button').tap()]);
  await q('#utReport').waitFor();
  await q('#utToggle').press('Enter');
  await q('#utBuilder').waitFor();
  assert.equal(await q('#utToggle').getAttribute('aria-expanded'),'true');
  const input=name=>'#utBuilder [name='+name+']';
  await fill(input('source'),'buyer@example.com');
  await fill(input('campaign'),'ঈদ অফার');
  await q('#utBuilder button[type=submit]').tap();
  await q('#utError').waitFor();
  assert(await q('#utOutput').isHidden());
  const source=device.startsWith('iPhone')?'facebook':'instagram';
  await fill(input('source'),source);
  await fill(input('id'),id);
  await fill(input('content'),'video-1');
  await fill(input('term'),'abaya');
  await q('#utBuilder button[type=submit]').tap();
  await q('#utOutput').waitFor();
  const url=new URL(await q('#utUrl').inputValue());
  assert.equal(url.protocol,'https:');
  assert.equal(url.pathname,'/');
  assert.equal(url.searchParams.get('utm_id'),id);
  assert.equal(url.searchParams.get('utm_campaign'),'ঈদ অফার');
  await q('#utCopy').tap();
  await q('#utNotice').waitFor();
  assert.match(await q('#utNotice').innerText(),/কপি/);
  await q(input('slug')).selectOption('muslima-set');
  assert(await q('#utOutput').isHidden());
  await q('#utBuilder button[type=submit]').tap();
  assert.equal(new URL(await q('#utUrl').inputValue()).pathname,'/muslima-set');

  async function layout(stage) {
    for (const width of [320,390,768,1350]) {
      await page.setViewportSize({width,height:850});
      const overflow=await page.evaluate(async()=>{
        await document.fonts.ready;
        const box=document.querySelector('#utm');
        return document.documentElement.scrollWidth>innerWidth+1 || box.scrollWidth>box.clientWidth+1 ||
          [...box.querySelectorAll('button,input,textarea,select')].some(el=>el.clientWidth &&
            ((el.tagName!=='BUTTON' && parseFloat(getComputedStyle(el).fontSize)<16) || el.offsetHeight<44));
      });
      assert(!overflow,device+' UTM '+stage+' at '+width);
      if (process.env.MAHERA_SHOTS && [390,1350].includes(width)) {
        await page.evaluate(()=>window.scrollTo(0,0));
        await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-'+stage+'-'+width+'.png'),scale:'css'});
      }
    }
  }
  await layout('utm-builder');
  await page.setViewportSize({width:390,height:850});
  await page.goto('/?utm_source=old&utm_campaign=discard&utm_content=old');
  await page.goto('/'+url.search+'&fbclid=private&phone=01700000000');
  await page.goto('/muslima-set');
  const stored=await page.evaluate(()=>sessionStorage.getItem('mahera.utm'));
  const expected={source,medium:'paid_social',campaign:'ঈদ অফার',id,content:'video-1',term:'abaya'};
  assert.deepEqual(JSON.parse(stored),expected);
  await q('button[data-fit="2"]').tap();
  for(const [name,value] of Object.entries({name:'পরীক্ষা গ্রাহক',phone:'০১৭০০০০০০০০',address:'পরীক্ষার ঠিকানা, ঢাকা'})) {
    await fill('#pd-form [name='+name+']',value);
  }
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/order') && r.request().method()==='POST'),
    q('.pd-submit').tap()
  ]);
  assert.equal(response.status(),200);
  assert.deepEqual(response.request().postDataJSON().utm,expected);
  await q('.pd-receipt').waitFor();
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('mahera.utm')),null);
  await Promise.all([poll(),page.goto('/admin/utm')]);
  await q('.ut-item').waitFor();
  const card=page.locator('.ut-item').filter({hasText:id});
  assert.equal(await card.count(),1);
  assert.match(await card.innerText(),/ঈদ অফার/);
  await layout('utm');
  await q('#utSource').selectOption(source);
  await fill('#utSearch',id);
  assert.equal(await page.locator('.ut-item').count(),1);
  await fill('#utSearch','not-a-tag');
  await q('.ut-empty').waitFor();
  await fill('#utSearch','');
  await q('#utRange [type=submit]').tap();
  await card.waitFor();
  await page.goto('/?utm_source=known&utm_content=old');
  await page.goto('/muslima-set?utm_campaign=other');
  assert.deepEqual(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('mahera.utm'))),{campaign:'other'});
  console.log('PASS UTM builder, tab attribution, successful checkout, reporting, filters, keyboard and responsive layouts');
}

runDevices(utm).catch(error=>{console.error(error);process.exitCode=1});
