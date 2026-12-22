'use strict';

// Only run against the disposable server and test database in runDevices.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function orderLayout(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const ready = ()=>find('#orders[aria-busy=false] [data-invoice]').first().waitFor();
  await page.goto('/admin/all-orders');
  await find('#auth').waitFor();
  const fresh = await find('#auth [name=key]').count();
  if (fresh) {
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await find('#orders[aria-busy=false]').waitFor();
  if (fresh) await page.evaluate(async()=>{
    const {site,revision} = await api('admin/site');
    const p = site.products.find(product=>product.slug==='sanzida-set');
    for (const approved of [true,false]) {
      const {id} = await api('order',{revision,requestId:crypto.randomUUID().replaceAll('-',''),
        slug:p.slug,variant:0,size:p.sizes[0],quantity:2,total:p.variants[0].price*2+site.insideFee,
        name:approved?'তাসনিম আক্তার':'সামিয়া রহমান',phone:approved?'01700000861':'01700000862',
        zone:'inside',address:'মিরপুর, ঢাকা · ভবন '+(approved?'১২':'Block'.repeat(12))});
      if (approved) await api('admin/review',{action:'approved',rows:[{id,status:'new',version:0}]});
    }
  });

  async function layout(label,width) {
    await page.setViewportSize({width,height:850});
    const problems = await page.evaluate(async()=>{
      await document.fonts.ready;
      const panel = document.querySelector('.ledger-panel').getBoundingClientRect();
      const issues = document.documentElement.scrollWidth>innerWidth+1 ? ['page'] : [];
      const nodes = document.querySelectorAll('.ledger-panel,.status-tabs,.carrier-tabs,.order-tools,#orders,'+
        '.table-scroll,.order-line,.order-line td,.ledger-panel button,.ledger-panel select,#orders a,.order-meta');
      for (const el of nodes) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.left<panel.left-1 || r.right>panel.right+1 || r.left< -1 || r.right>innerWidth+1 ||
            el.scrollWidth>el.clientWidth+1) {
          issues.push(el.className || el.id || el.tagName);
        }
      }
      for (const group of document.querySelectorAll('.order-shortcuts')) {
        const [a,b] = [...group.querySelectorAll('button')].map(el=>el.getBoundingClientRect());
        if (!a.width || !b.width || a.right>=b.left || Math.abs(a.top-b.top)>1) issues.push('shortcuts');
      }
      return issues;
    });
    const title = device+' '+label+' '+width;
    if (process.env.MAHERA_SHOTS && (problems.length || width===1280 || width===320)) {
      await find('.ledger').screenshot({path:path.join(process.env.MAHERA_SHOTS,title+'.png'),scale:'css'});
    }
    assert.deepEqual(problems,[],title+' horizontal overflow '+problems.join(', '));
  }

  for (const route of ['all-orders','orders','web-orders']) {
    await page.goto('/admin/'+route);
    await ready();
    assert.equal(await find('#orders .order').count(),route==='all-orders'?2:1);
    for (const width of [1640,1280,1051,1050,1024,841,641,640,390,320]) await layout(route,width);
    if (route!=='all-orders') continue;

    for (const [group,value] of [['status','new'],['carrier','unassigned'],['carrier',''],['status','']]) {
      const select = find('.'+group+'-tabs select[data-list-filter]');
      const button = find('.'+group+'-tabs button[data-value="'+value+'"]');
      assert(await select.isVisible());
      assert.match(await select.locator('option[value="'+value+'"]').innerText(),/[0-9০-৯]/);
      await select.selectOption(value);
      await ready();
      assert.equal(await button.getAttribute('aria-pressed'),'true');
      assert.equal(await find('#orders .order').count(),group==='status' && !value?2:1);
    }
    await layout('all-restored',1280);
    await find('.status-tabs button[data-value=new]').press('Enter');
    await ready();
    assert.equal(await find('#orders [data-status]').inputValue(),'new');
    await find('#orders [data-invoice]').press('Enter');
    await find('#orders .order-meta').waitFor();
    await find('#density').press('Enter');
    await find('.ledger.compact').waitFor();
    for (const width of [1051,320]) await layout('expanded-compact',width);
  }
  console.log('PASS',device,'all, approved and web orders fit, shortcuts, counted filters, keyboard and compact invoice');
}

runDevices(orderLayout).catch(error=>{console.error(error);process.exitCode=1;});
