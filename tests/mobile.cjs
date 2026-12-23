// Run from the project root with Chrome and Playwright WebKit installed.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {randomBytes} = require('node:crypto');
const {once} = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const {chromium,webkit,devices} = require('playwright');

// The first profile sets up the disposable shop. The next signs into the same
// single-owner account. Keep submit in the caller so it can await page-specific requests.
async function fillOwner(page,tmp,password) {
  const form = page.locator('#auth');
  await form.waitFor();
  const setup = await form.locator('[name=key]').count() > 0;
  if (setup) {
    await form.locator('[name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await form.locator('[name=repeat]').fill(password);
  }
  await form.locator('[name=username]').fill('admin');
  await form.locator('[name=password]').fill(password);
  return setup;
}

async function exercise(page,device,tmp,password) {
  const ios = device.startsWith('iPhone');
  const portrait = page.viewportSize();
  const find = selector => page.locator(selector);
  const tap = selector => find(selector).tap();
  // Native selects don't report clipped option text through scrollWidth.
  async function checkOptions(control) {
    const fits = await control.evaluate(select=>{
      const ctx = document.createElement('canvas').getContext('2d');
      const css = getComputedStyle(select);
      ctx.font = css.fontWeight+' '+css.fontSize+' '+css.fontFamily;
      const text = Math.max(...[...select.options].map(option=>ctx.measureText(option.text).width));
      return text+parseFloat(css.paddingLeft)+parseFloat(css.paddingRight)+18<=select.clientWidth;
    });
    assert(fits,device+' clipped options '+control);
  }
  async function layout(name) {
    await page.evaluate(()=>document.fonts.ready);
    const result = await page.evaluate(()=>{
      const inputs = document.querySelectorAll('input:not([type=checkbox],[type=radio],[type=hidden],[type=color],[type=file]),textarea,select');
      const fields = [...inputs].filter(el=>el.clientWidth && parseFloat(getComputedStyle(el).fontSize)<16);
      return {overflow:document.documentElement.scrollWidth>innerWidth+1,small:fields.map(el=>el.name||el.id)};
    });
    assert.deepEqual(result,{overflow:false,small:[]},device+' '+name+' '+JSON.stringify(result));
    if (process.env.MAHERA_SHOTS) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-'+name+'.png'),scale:'css'
    });
  }

  await page.goto('/');
  await tap('[data-review="0"]');
  await find('.review-zoom[open]').waitFor();
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body).overflowY),'hidden');
  if (!ios) {
    const top = await page.evaluate(()=>scrollY);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type,y) => cdp.send('Input.dispatchTouchEvent',{
      type,touchPoints:y===undefined?[]:[{x:150,y}]
    });
    await touch('touchStart',160);
    for(let y=185;y<=360;y+=25) await touch('touchMove',y);
    await touch('touchEnd');
    await cdp.detach();
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(await page.evaluate(()=>scrollY),top);
  }
  await tap('.review-zoom button');
  await tap('#find-products');
  await find('#product-finder input[type=search]').fill('মুসলি');
  await tap('#product-finder .matches a[href="/muslima-set"]');
  await page.waitForURL('**/muslima-set');
  await tap('button[data-fit="2"]');
  await tap('#pd-plus');
  assert.equal(await find('#pd-count').innerText(),'২');
  await page.setViewportSize(ios?{width:844,height:390}:{width:915,height:412});
  await tap('#pd-plus');
  assert.equal(await find('#pd-count').innerText(),'৩');
  await layout('landscape');
  await page.setViewportSize(portrait);
  await tap('#mobile-nav .mobile-home');
  await tap('#menu-button');
  await tap('#mobile-panel a[href="/muslima-set#order"]');
  await page.waitForURL('**/muslima-set#order');
  assert.equal(await find('#pd-count').innerText(),'৩','quantity after orientation change');
  assert(await find('input[name=size]').nth(2).isChecked());
  for (const [key,value] of Object.entries({name:'পরীক্ষা গ্রাহক',phone:'০১৭০০০০০০০০',address:'পরীক্ষার ঠিকানা, ঢাকা'})) {
    const field = find('#pd-form [name='+key+']');
    await field.tap();
    await field.fill(value);
  }
  await find('input[name=zone]').last().tap();
  await layout('checkout');
  await tap('.pd-submit');
  const receipt = await find('.pd-receipt b').first().textContent();
  assert.match(receipt,/^MH-[A-F0-9]{12}$/);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('mahera.cart')),null);

  await page.goto('/admin');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    await fillOwner(page,tmp,password);
    await tap('#auth button[type=submit]');
    await find('#dashboard .dash-grid').waitFor();
    await tap('#openMenu');
    await tap('#logout');
    await find('#auth').waitFor();
  }
  await layout('login');
  await tap('[data-install]');
  assert.match(await find('#installHelp h3').first().innerText(),ios?/iPhone/:/Android/);
  await tap('#installHelp button');
  await fillOwner(page,tmp,password);
  await tap('#auth button[type=submit]');
  await find('#dashboard .dash-grid').waitFor();
  for (const width of [320,portrait.width,768,1024]) {
    await page.setViewportSize({width,height:portrait.height});
    await layout('home-'+width);
    const fits = await find('#dashboard').evaluate(root=>{
      const work = root.querySelector('.daily-work').getBoundingClientRect();
      const recent = root.querySelector('.recent').getBoundingClientRect();
      const links = root.querySelector('.business-links').getBoundingClientRect();
      const actions = root.querySelectorAll('.daily-work button, .metric, .order-row, .shortcuts button');
      return root.scrollWidth<=root.clientWidth+1 && work.bottom<innerHeight && work.top<recent.top &&
        recent.top<links.top && [...actions].every(el=>el.offsetHeight>=44 && el.scrollWidth<=el.clientWidth+1);
    });
    assert(fits,device+' dashboard layout at '+width);
  }
  await page.setViewportSize(portrait);
  await tap('#dashboard .create-order');
  await find('#manualForm').waitFor();
  await page.goBack();
  await find('#dashboard .dash-grid').waitFor();
  console.log('PASS',device,'dashboard home widths, work queue and order entry');
  const activeLink = find('#sidebar [data-view=site][aria-current=page]');
  const settingsMenu = find('#sidebar [data-nav-group=settings]');
  const inMenu = (link, minHeight=44) => link.evaluate((el,minHeight)=>{
    const item = el.getBoundingClientRect();
    const bounds = el.closest('nav').getBoundingClientRect();
    return item.height>=minHeight && item.top>=bounds.top-1 && item.bottom<=bounds.bottom+1;
  },minHeight);
  await tap('#openMenu');
  assert(await find('.shell').evaluate(el=>el.inert));
  assert(await find('#sidebar nav').evaluate(el=>el.scrollHeight<=el.clientHeight+1));
  await page.setViewportSize({width:740,height:360});
  await settingsMenu.tap();
  assert(await inMenu(find('#sidebar [data-view=home]')),device+' first link in landscape');
  await layout('menu-landscape');
  await find('#sidebar [data-view=site]').tap();
  await find('#sidebar').waitFor({state:'hidden'});
  await page.setViewportSize({width:320,height:568});
  await tap('#openMenu');
  assert.equal(await settingsMenu.getAttribute('aria-expanded'),'true');
  assert(await inMenu(activeLink),device+' active site link');
  const footer = await find('#sidebar .bottom').boundingBox();
  assert(footer.y+footer.height<=568);
  assert(await find('#sidebar nav').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await layout('menu-narrow');
  await tap('#closeMenu');

  // Check the settled label layout when the icon rail opens on a short desktop.
  await page.setViewportSize({width:1024,height:440});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await tap('#sidebar [data-nav-group=delivery]');
  await tap('#sidebar [data-view=returns]');
  const selected = find('#sidebar [data-view=returns][aria-current=page]');
  await selected.waitFor();
  for (const expanded of ['false','true']) {
    await tap('#collapseSidebar');
    assert.equal(await find('#collapseSidebar').getAttribute('aria-expanded'),expanded);
    await find('#sidebar').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    assert(await inMenu(selected,34),device+' current link after rail toggle '+expanded);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await tap('#sidebar [data-view=dashboard]');
  await find('#dashboard .dash-grid').waitFor();
  await page.setViewportSize(portrait);
  assert(!await find('.shell').evaluate(el=>el.inert));
  console.log('PASS',device,'touch sidebar, landscape, active group and footer at 320px');
  const currentOrder = find('#orders .order').filter({hasText:receipt});
  const followUp = find('#orderDetails [name=followUp]');
  async function saveFollowUp() {
    const done = page.waitForResponse(r=>r.url().endsWith('/api/admin/review'));
    await tap('#orderDetails [type=submit]');
    assert.equal((await done).status(),200);
    await find('#app[aria-busy]').waitFor({state:'detached'});
    await find('#orders[aria-busy=false]').waitFor();
  }
  await page.setViewportSize({width:320,height:640});
  await layout('daily-work');
  await tap('[data-work=today]');
  await currentOrder.locator('[data-follow]').tap();
  const shopDay = new Date(await find('#orders').getAttribute('data-day'));
  shopDay.setUTCDate(shopDay.getUTCDate()+1);
  await page.clock.setFixedTime(new Date('2011-01-01T00:00:00Z'));
  await tap('[data-due=tomorrow]');
  await page.clock.setFixedTime(new Date());
  const future = await followUp.inputValue();
  assert.equal(future,shopDay.toISOString().slice(0,10));
  await find('#orderDetails [name=note]').fill('ফোনে কথা বলুন');
  await layout('schedule');
  await saveFollowUp();
  await page.goto('/admin');
  await tap('[data-work=upcoming]');
  assert.equal(await currentOrder.locator('[data-follow] time').getAttribute('datetime'),future);
  await currentOrder.locator('[data-follow]').tap();
  assert.equal(await followUp.inputValue(),future);
  await tap('[data-due=today]');
  assert.equal(await followUp.inputValue(),await find('#orders').getAttribute('data-day'));
  await saveFollowUp();
  assert.equal(await currentOrder.count(),0);
  await page.goto('/admin');
  assert.equal(await find('[data-work=followup] strong').innerText(),'১');
  await tap('[data-work=followup]');
  await currentOrder.waitFor();
  await layout('followups');
  assert.equal(await find('#workList').inputValue(),'followup');
  assert.equal(await find('[name=sort]').inputValue(),'followUp');
  await find('#search [name=q]').fill('nonexistent-order');
  await tap('#search [type=submit]');
  await currentOrder.waitFor({state:'detached'});
  await tap('#moreFilters');
  await tap('#clearFilters');
  await currentOrder.waitFor();
  assert.equal(await find('#workList').inputValue(),'followup');
  assert.equal(await find('#orders .order').count(),1);
  await currentOrder.locator('[data-follow]').tap();
  await tap('[data-due=clear]');
  assert.equal(await followUp.inputValue(),'');
  await saveFollowUp();
  assert.equal(await currentOrder.count(),0);
  await tap('.work-filter [data-orders]');
  await currentOrder.waitFor();
  assert.equal(await currentOrder.locator('.internal-note').innerText(),'ফোনে কথা বলুন');
  assert.equal(await currentOrder.locator('[data-follow] time').count(),0);
  assert.equal(await find('#workList').count(),0);
  await page.setViewportSize(portrait);
  await page.goto('/admin');
  assert.equal(await find('[data-work=followup] strong').innerText(),'০');
  console.log('PASS',device,'daily work, schedule, reschedule, complete and retain private note');
  await tap('#openMenu');
  await tap('#sidebar [data-view=orders]');
  await find('#orders[aria-busy=false] [data-pick]').first().waitFor();
  await tap('#moreFilters');
  for (const width of [320,375,portrait.width]) {
    await page.setViewportSize({width,height:portrait.height});
    await layout('filters-'+width);
    await checkOptions(find('.order-tools [name=sort]'));
    await checkOptions(find('#orders [data-status]').first());
  }
  await tap('#moreFilters');
  const row = find('#orders .order').filter({hasText:receipt});
  const target = row.locator('.pick-order label');
  const box = await target.boundingBox();
  assert(box.width>=36 && box.height>=44);
  await target.tap({position:{x:4,y:10}});
  assert(await row.locator('[data-pick]').isChecked());
  if (!await find('#orders [data-pick]:not(:checked)').count()) {
    await find('#courierActions[open] [data-ca=close]').tap();
  }
  await tap('#printStickers');
  await find('#stickerPreview[open] #stickerPrint:enabled').waitFor();
  assert.equal(await find('#stickerSheets > .shipping-sticker').count(),1);
  assert(!((await find('#stickerSheets').innerText()).includes('ফোনে কথা বলুন')));
  await layout('sticker');
  await tap('#stickerClose');
  await find('#stickerSheets').waitFor({state:'detached'});
  await page.goto('/admin/web-orders');
  await find('#orders[aria-busy=false] [data-pick]').first().waitFor();
  await page.setViewportSize({width:320,height:568});
  await tap('#moreFilters');
  await layout('web-orders');
  await checkOptions(find('#bulkAction'));
  await checkOptions(find('#order-filters [name=sort]'));
  await page.goto('/admin/sales');
  await find('#salesRange input').first().waitFor();
  await layout('sales');
  await page.goto('/admin/new-order');
  await find('#manual input[name=phone]').waitFor();
  await page.setViewportSize({width:915,height:412});
  await layout('manual');
}

async function runDevices(journey) {
  const socket = net.createServer();
  socket.listen(0,'127.0.0.1');
  await once(socket,'listening');
  const address = '127.0.0.1:'+socket.address().port;
  const origin = 'http://'+address;
  socket.close();
  await once(socket,'close');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'mahera-ui-mobile-'));
  const env = {...process.env,MAHERA_STORAGE:tmp,MAHERA_UPLOADS:path.join(tmp,'uploads')};
  delete env.PHP_CLI_SERVER_WORKERS;
  const server = spawn('php',['-S',address,'-t','public','tests/courier-router.php'],{env,windowsHide:true,stdio:'ignore'});
  const password = randomBytes(18).toString('hex');
  try {
    for (const device of ['iPhone 13','Pixel 7']) {
      const browser = device.startsWith('iPhone') ? await webkit.launch() :
        await chromium.launch({channel:process.env.MAHERA_BROWSER || 'chrome'});
      try {
        // A controlling worker can bypass page.route in WebKit, defeating the
        // simulated fraud delay or network loss during a courier batch.
        const serviceWorkers = ['fraud','courierActions'].includes(journey.name) ? 'block' : 'allow';
        const page = await browser.newPage({baseURL:origin,...devices[device],reducedMotion:'reduce',serviceWorkers});
        const errors = [];
        page.setDefaultTimeout(10000);
        page.on('pageerror',err=>errors.push(err.message));
        page.on('response',r=>{if (r.status()>=400) errors.push(r.status()+' '+new URL(r.url()).pathname);});
        await page.route('**/*',route=>{
          if (new URL(route.request().url()).origin===origin) return route.continue();
          errors.push('Unexpected external request');
          return route.abort();
        });
        for (let attempt=0;attempt<40;attempt++) {
          assert.equal(server.exitCode,null,'PHP fixture stopped');
          const probe = await page.request.get('/admin.css',{timeout:1000,maxRedirects:0}).catch(()=>null);
          if (probe?.ok()) break;
          if (attempt===39) throw new Error('PHP fixture not ready');
          await new Promise(done=>setTimeout(done,100));
        }
        await journey(page,device,tmp,password);
        assert.deepEqual(errors,[]);
        console.log('PASS',device,'emulation',browser.version(),journey.name);
      } finally {
        await browser.close();
      }
    }
  } finally {
    if (server.exitCode===null && server.kill()) await once(server,'exit');
    if (path.dirname(tmp)===path.resolve(os.tmpdir()) && path.basename(tmp).startsWith('mahera-ui-mobile-')) {
      fs.rmSync(tmp,{recursive:true,force:true});
    }
  }
}

module.exports = {runDevices,fillOwner};
if (require.main===module) runDevices(exercise).catch(error=>{console.error(error);process.exitCode=1;});
