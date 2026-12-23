'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {chromium} = require('playwright');

// Check visual position by identity. At the end reviews rotate without a reverse scroll.
function reviewAtStart(page, index) {
  return page.waitForFunction(index => {
    const track = document.querySelector('.review-track');
    const card = track.querySelector('[data-review="' + index + '"]');
    return Math.abs(card.getBoundingClientRect().left - track.getBoundingClientRect().left) <= 1;
  }, index);
}

async function verifyTopGallery(page) {
  const strip = page.locator('.pd-strip .pd-track');
  await page.waitForSelector('.pd-strip .pd-flow');
  const photo = strip.locator('img:not([aria-hidden])').first();
  const initial = await photo.evaluate(el=>{
    const timing = el.getAnimations()[0].effect.getTiming();
    return [el.getBoundingClientRect().left, timing.duration, getComputedStyle(el).animationTimingFunction];
  });
  assert.deepEqual(initial.slice(1),[6000,'ease']);
  await page.waitForFunction(left=>document.querySelector('.pd-strip img:not([aria-hidden])')
    .getBoundingClientRect().left < left - 40,initial[0]);
  // Finish the remaining CSS cycles without waiting six seconds per photo.
  const count = await page.locator('.pd-strip .pd-dots button').count();
  const start = await strip.evaluate(el=>el.scrollLeft);
  for (let index=1;index<=count;index++) {
    await strip.evaluate(el=>el.getAnimations({subtree:true}).forEach(a=>a.finish()));
    await page.waitForFunction(n=>document.querySelectorAll('.pd-strip .pd-dots button')[n]
      .getAttribute('aria-current')==='true',index%count);
    assert(await strip.evaluate((el,expected)=>Math.abs(el.scrollLeft-expected.start-
      expected.index*(el.children[1].offsetLeft-el.children[0].offsetLeft))<=2,{start,index:index%count}));
  }
  assert.equal(await page.locator('.pd-large .pd-track').evaluate(el=>el.scrollLeft),0);
  assert.equal(await page.locator('.pd-large .pd-flow, .slider-controls').count(),0);
}

async function verifyLargeGallery(page) {
  const box = page.locator('.pd-large');
  const track = box.locator('.pd-track');
  const bar = box.locator('.pd-progress span');
  const dots = box.locator('.pd-dots button');
  const index = i => dots.nth(i).evaluate(el=>el.getAttribute('aria-current')==='true');
  const ticking = () => page.waitForFunction(()=>document.querySelector('.pd-progress span').getAnimations().length===1);
  await box.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await ticking();
  const timing = await bar.evaluate(el=>{
    const fill=el.getAnimations()[0].effect.getTiming();
    const photo=el.closest('.pd-large').querySelector('.pd-track');
    return [fill.duration,fill.easing,el.offsetWidth===photo.offsetWidth,el.offsetHeight];
  });
  assert.deepEqual(timing,[3500,'linear',true,2]);
  await page.waitForFunction(()=>document.querySelector('.pd-progress span').getBoundingClientRect().width>60);
  if (process.env.MAHERA_SHOTS) {
    await box.screenshot({path:path.join(process.env.MAHERA_SHOTS,'large-'+page.viewportSize().width+'.png')});
  }
  await box.locator('.pd-crossfade').waitFor({state:'attached'});
  assert(await index(1));
  assert.equal(await box.locator('.pd-crossfade img').last().evaluate(el=>getComputedStyle(el).animationDuration),'0.7s');
  await box.locator('.pd-crossfade').waitFor({state:'detached'});
  assert(await track.evaluate(el=>Math.abs(el.scrollLeft-el.children[1].offsetLeft)<1));
  await dots.last().click();
  await ticking();
  assert(await index(-1));
  await bar.evaluate(el=>el.getAnimations()[0].finish());
  await dots.first().evaluate(el=>el.scrollIntoView({block:'nearest'}));
  await page.waitForFunction(()=>document.querySelector('.pd-large .pd-dots button[aria-current=true]')?.matches(':first-child'));
  assert.equal(await track.evaluate(el=>el.scrollLeft),0);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>!document.querySelector('.pd-progress span').getAnimations().length);
  assert(await box.locator('.pd-progress').isHidden());
  await track.focus();
  await page.keyboard.press('ArrowRight');
  assert(await index(1));
  await page.emulateMedia({reducedMotion:'no-preference'});
}

async function verifyMotion(browser, context, origin) {
  const desktop = await context.newPage();
  desktop.setDefaultTimeout(10000);
  await desktop.emulateMedia({reducedMotion:'no-preference'});
  await desktop.addInitScript(() => {
    window.entered = [];
    document.addEventListener('animationstart', e => {
      if (e.animationName === 'store-enter') window.entered.push(e.target);
    });
  });
  await desktop.goto('/');
  const waitForEntrance = selector => desktop.waitForFunction(s => {
    const target = document.querySelector(s);
    return target && window.entered.includes(target) && !target.classList.contains('enter-view');
  }, selector);
  const center = selector => desktop.locator(selector).first().evaluate(el =>
    el.scrollIntoView({block:'center',behavior:'instant'}));
  await waitForEntrance('.portrait');
  await waitForEntrance('.hero-text');
  await desktop.locator('.hero-buttons .outline').hover();
  await desktop.waitForFunction(()=>getComputedStyle(document.querySelector('.outline')).color === 'rgb(255, 255, 255)');
  await center('.benefits');
  await waitForEntrance('.benefits > div');
  await desktop.locator('.benefits > div').first().hover();
  await desktop.waitForFunction(() => {
    const css = getComputedStyle(document.querySelector('.benefits span'));
    return new DOMMatrix(css.transform).b > .2 && css.color === 'rgb(255, 255, 255)';
  });
  const first = desktop.locator('.product').first();
  await center('.product');
  await waitForEntrance('.product');
  await first.locator('.product-name').hover();
  await desktop.waitForFunction(() => {
    const label = getComputedStyle(document.querySelector('.cover b'));
    const image = getComputedStyle(document.querySelector('.cover img'));
    return label.opacity === '1' && label.transform === 'none' && new DOMMatrix(image.transform).a >= 1.099;
  });
  if (process.env.MAHERA_SHOTS) {
    await desktop.screenshot({path:path.join(process.env.MAHERA_SHOTS,'hover.png')});
  }
  assert(await first.locator('.cover').evaluate(link =>
    link.querySelector('b').getBoundingClientRect().right < link.getBoundingClientRect().right - link.clientWidth*.24
  ), 'detail link leaves room for the Mahera mark');
  await desktop.mouse.move(2,2);
  await desktop.waitForFunction(()=>getComputedStyle(document.querySelector('.cover b')).opacity==='0');
  assert.equal(await desktop.locator('.slider-controls, .review-dots, .catalog-dots').count(),0);
  await center('.review-track');
  await desktop.mouse.move(660,360);
  await reviewAtStart(desktop,1);
  await desktop.locator('.review-track').evaluate(el=>el.scrollLeft=el.scrollWidth);
  await reviewAtStart(desktop,4);
  await reviewAtStart(desktop,5);
  const reviews = desktop.locator('.review-track button');
  assert.equal(await reviews.count(),7);
  assert.equal(await reviews.last().getAttribute('data-review'),'0');
  assert.equal(await desktop.locator('.catalog').evaluate(el=>el.scrollLeft),0);
  await center('.hero');
  await center('.product');
  await desktop.emulateMedia({reducedMotion:'reduce'});
  await center('.product:last-child');
  await desktop.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await desktop.locator('.product:last-child.enter-view').count(),0);
  await center('.product');
  await first.locator('.cover').hover();
  assert.deepEqual(await first.evaluate(card=>[
    window.entered.filter(item=>item===card).length, getComputedStyle(card.querySelector('img')).transform,
    getComputedStyle(card.querySelector('b')).opacity
  ]), [1,'none','1']);
  await desktop.mouse.move(2,2);
  await desktop.locator('#products').focus();
  await desktop.keyboard.press('Tab');
  assert(await first.locator('.cover').evaluate(link=>
    link.matches(':focus-visible') && getComputedStyle(link.querySelector('b')).opacity==='1'));
  await desktop.keyboard.press('Enter');
  await desktop.waitForURL('**/jaynah-set');
  await desktop.locator('.pd-strip').waitFor();
  assert.equal(await desktop.locator('.pd-flow').count(),0);
  await desktop.emulateMedia({reducedMotion:'no-preference'});
  await verifyTopGallery(desktop);
  await desktop.locator('.pd-strip .pd-track').focus();
  assert.equal(await desktop.locator('.pd-flow').count(),0);
  await desktop.keyboard.press('ArrowRight');
  await desktop.locator('.pd-strip .pd-dots button:nth-child(2)[aria-current=true]').waitFor();
  await verifyLargeGallery(desktop);
  await desktop.close();

  const touch = await browser.newPage({baseURL:origin, hasTouch:true, isMobile:true,
    viewport:{width:390,height:844}, reducedMotion:'no-preference'});
  touch.setDefaultTimeout(7000);
  await touch.goto('/');
  const cover = touch.locator('.cover').first();
  await cover.scrollIntoViewIfNeeded();
  await touch.waitForFunction(() => {
    const card = document.querySelector('.product');
    return !card.classList.contains('enter-view') && getComputedStyle(card.querySelector('b')).opacity==='0';
  });
  await cover.tap();
  await touch.waitForURL('**/jaynah-set');
  await verifyTopGallery(touch);
  const cdp = await touch.context().newCDPSession(touch);
  const swipe = (type,x) => cdp.send('Input.dispatchTouchEvent',{
    type, touchPoints:x === undefined ? [] : [{x,y:420}]
  });
  async function swipeLeft() {
    await swipe('touchStart',315);
    for(let x=285;x>=75;x-=30) await swipe('touchMove',x);
    await swipe('touchEnd');
  }
  await swipeLeft();
  await touch.waitForFunction(()=>document.querySelector('.pd-strip .pd-track').scrollLeft > 550);
  await touch.waitForSelector('.pd-strip .pd-flow');
  console.log('PASS product strip 6s ease, forward loop, keyboard, reduced motion, touch and restart');

  await touch.goto('/tashfiya-set');
  await verifyLargeGallery(touch);
  await touch.locator('.pd-large .pd-track').evaluate(el=>el.blur());
  await swipeLeft();
  await touch.waitForFunction(()=>document.querySelector('.pd-large .pd-track').scrollLeft > 550);
  await touch.waitForFunction(()=>document.querySelector('.pd-progress span').getAnimations().length===1);
  console.log('PASS lower photo 3.5s progress, crossfade, manual choice, wrap, reduced motion and swipe');
  await touch.goto('/tashfiya-set#reviews');
  await touch.locator('.review-track').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await reviewAtStart(touch,1);
  // Exercise a native swipe over a review without opening its dialog.
  await swipeLeft();
  await touch.waitForFunction(()=>document.querySelector('.review-track').scrollLeft > 550);
  assert.equal(await touch.locator('.review-zoom[open]').count(),0);
  assert.equal(new URL(touch.url()).pathname,'/tashfiya-set');
  await touch.close();
  console.log('PASS control-free review autoplay on home and product, forward loop and touch swipe');
  console.log('PASS banner, benefit rotation, card reveal and hover, reduced motion, keyboard and single tap');
}

async function run() {
  const root = path.resolve(__dirname, '..');
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = '127.0.0.1:' + socket.address().port;
  const origin = 'http://' + address;
  socket.close();
  await once(socket, 'close');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mahera-ui-'));
  const env = {...process.env, MAHERA_STORAGE:tmp, MAHERA_UPLOADS:path.join(tmp,'uploads')};
  delete env.PHP_CLI_SERVER_WORKERS;
  const server = spawn('php', ['-d','upload_max_filesize=5M','-d','post_max_size=8M',
    '-S',address,'-t','public','tests/courier-router.php'], {env,cwd:root,windowsHide:true,stdio:'ignore'});
  const errors = [];
  let browser;
  try {
    browser = await chromium.launch({headless:true,channel:process.env.MAHERA_BROWSER || 'chrome'});
    const context = await browser.newContext({baseURL:origin, viewport:{width:1350,height:940},reducedMotion:'reduce'});
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      errors.push('Unexpected external request');
      return route.abort();
    });
    // The disposable PHP server can take longer to start than the browser.
    async function waitForFixture() {
      for (let attempt=0;attempt<40;attempt++) {
        if (server.exitCode!==null) throw new Error('PHP fixture stopped before the first page');
        const probe = await context.request.get('/stickers.css',{timeout:1000,maxRedirects:0}).catch(()=>null);
        if (probe) {
          assert.equal(probe.status(),200);
          return;
        }
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      throw new Error('Timed out waiting for the PHP fixture');
    }
    await waitForFixture();
    await verifyMotion(browser,context,origin);
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', err => errors.push(String(err)));
    page.on('response', res => { if (res.status() >= 400) errors.push(res.url()+' '+res.status()); });
    const sel = s => page.locator(s);
    async function layout(name, image=true) {
      await page.evaluate(() => document.fonts.ready);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),name+' viewport overflow');
      if (image && process.env.MAHERA_SHOTS) {
        await page.screenshot({path:path.join(process.env.MAHERA_SHOTS,name+'.png')});
      }
    }
    async function visit(url, selector) {
      const res = await page.goto(url);
      assert.equal(res.status(),200);
      await sel(selector).first().waitFor();
    }
    async function saved(action, url='/api/admin/site') {
      const [res] = await Promise.all([page.waitForResponse(r=>r.url()===origin+url && r.request().method()==='POST'),action()]);
      assert.equal(res.status(),200,url);
      await sel('#app[aria-busy]').waitFor({state:'detached'});
    }
    const stickers = sel('#stickerSheets > .shipping-sticker');
    async function openStickers(button) {
      await button.press('Enter');
      await sel('#stickerPreview[open] #stickerPrint:enabled').waitFor();
      assert(await sel('#stickerClose').evaluate(el=>el===document.activeElement));
    }
    async function closeStickers() {
      await page.keyboard.press('Escape');
      await sel('#stickerSheets').waitFor({state:'detached'});
    }
    async function stickerPDF(name,count) {
      const bytes = await page.pdf({preferCSSPageSize:true,printBackground:false});
      const raw = bytes.toString('latin1');
      assert.equal(raw.match(/\/Type\s*\/Page\b/g)?.length,count,name+' page count');
      const boxes = Array.from(raw.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g));
      assert.equal(boxes.length,count);
      for (const [,w,h] of boxes) assert(Math.abs(w-144)<1 && Math.abs(h-216)<1,'2 × 3 inch portrait media');
      if (process.env.MAHERA_SHOTS) fs.writeFileSync(path.join(process.env.MAHERA_SHOTS,name+'.pdf'),bytes);
    }
    const emblem = '/assets/logo.svg?v=2#mark';
    async function verifyEmblem(selector) {
      const logo = sel(selector);
      assert.equal(await logo.getAttribute('src'),emblem);
      await logo.evaluate(img=>img.decode());
      assert.equal(await sel('link[rel="icon"]').getAttribute('href'),emblem);
    }
    async function verifyDeveloperCredit() {
      await verifyEmblem('.site-header .brand img');
      await verifyEmblem('.footer-brand img');
      const link = sel('#footer .developer-credit');
      assert.equal(await link.getAttribute('href'),'https://wa.me/601166225240');
      assert.equal((await link.innerText()).trim(),'rayhanbiswasbd');
      assert.doesNotMatch(await link.getAttribute('aria-label'),/\d/);
      const dock = sel('#mobile-nav');
      const mobile = page.viewportSize().width <= 840;
      assert.equal(await dock.isVisible(),mobile);
      assert.equal(await sel('#home-links').isVisible(),!mobile);
      assert.equal(await sel('.site-header #menu-button').count(),0);
      if (mobile) {
        const tabs = sel('#mobile-nav > *');
        assert.deepEqual(await tabs.allInnerTexts(),['মেনু','কালেকশন','হোম','রিভিউ','যোগাযোগ']);
        assert(await tabs.evaluateAll(items=>items.every(item=>
          item.clientHeight >= 44 && item.scrollWidth <= item.clientWidth && item.querySelector('svg'))));
        const targets = links => links.evaluateAll(items=>items.map(item=>item.getAttribute('href')).sort());
        assert.deepEqual(await targets(dock.locator('a')),await targets(sel('#home-links a')));
        const nav = await dock.boundingBox();
        const raised = await sel('.mobile-home span').boundingBox();
        assert.equal(nav.y + nav.height,page.viewportSize().height);
        assert(raised.y < nav.y && Math.abs(raised.x + raised.width/2 - nav.width/2) < 1);
      }
      const box = await link.boundingBox();
      const footer = await sel('#footer').boundingBox();
      assert(Math.abs(box.x + box.width/2 - footer.x - footer.width/2) < 1);
    }
    async function verifyGrid(columns) {
      await verifyDeveloperCredit();
      assert.equal(await sel('.slider-controls, .review-dots, .catalog-dots').count(),0);
      const grid = await sel('.catalog').evaluate(el => {
        const cards = [...el.children];
        return [getComputedStyle(el).display, cards.filter(c=>c.offsetTop===cards[0].offsetTop).length,
          cards.at(-1).offsetTop > cards[0].offsetTop, el.scrollWidth <= el.clientWidth + 1];
      });
      assert.deepEqual(grid,['grid',columns,true,true]);
      await reviewAtStart(page,0);
    }
    const resize = (width,height=844) => page.setViewportSize({width,height});
    await visit('/', '.hero-image');
    await layout('home');
    await verifyGrid(3);
    assert.equal(await sel('meta[name="theme-color"]').getAttribute('content'),'#b84f78');
    assert.equal(await sel('#navigation .btn').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(184, 79, 120)');
    assert.equal(await sel('.enter-view').count(),0,'reduced motion skips all entrance effects');
    assert.equal(await sel('#footer').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(184, 79, 120)');
    const stockImages = '.hero-image,.avatars img,.cover img,.pd-track img,.tile img';
    async function verifyCatalog() {
      const sources = await sel(stockImages).evaluateAll(images=>images.map(img=>img.getAttribute('src')));
      assert(sources.length > 0 && sources.every(src=>src.endsWith('.jpg?v=mahera-1')));
    }
    await verifyCatalog();
    assert.equal(await sel('.product').count(),5);
    assert.equal(await sel('.brand span').first().evaluate(node=>node.firstChild.textContent),'Mahera');
    assert.match(await sel('.floating').getAttribute('href'),/^https:\/\/wa.me\/8801815053569/);
    const routes = await sel('.product a.cover').evaluateAll(nodes=>nodes.map(n=>n.pathname));
    await page.keyboard.press('Tab');
    assert(await sel('.skip-link').evaluate(el=>document.activeElement===el));
    assert(await sel('body.store-home').isVisible());
    assert(await sel('.companion[href="/tashfiya-set"] img').isVisible());
    const collectionLink = sel('#home-links a[href="#products"]');
    assert(await collectionLink.isVisible());
    await sel('#find-products').press('Enter');
    const finder = sel('dialog#product-finder[open]');
    const query = finder.locator('input[type=search]');
    await query.waitFor();
    assert(await query.evaluate(el=>el===document.activeElement));
    assert.equal(await query.inputValue(),'');
    assert.equal(await finder.locator('.matches a').count(),routes.length);
    await layout('finder');
    await page.keyboard.type('xyznoresult');
    await finder.locator('.matches p').waitFor();
    assert.equal(await finder.locator('.matches a').count(),0);
    for (const term of ['MUSLIMA', 'muslima-set', 'মুসলি']) {
      await query.fill(term);
      await finder.locator('.matches a[href="/muslima-set"]').waitFor();
      assert.equal(await finder.locator('.matches a').count(),1);
    }
    await page.keyboard.press('Escape');
    await finder.waitFor({state:'detached'});
    assert(await sel('#find-products').evaluate(el=>el===document.activeElement));
    await sel('[data-copy=secondary]').click();
    await sel('.review-track').focus();
    await page.keyboard.press('ArrowRight');
    await reviewAtStart(page,1);
    await page.keyboard.press('ArrowRight');
    await reviewAtStart(page,2);
    await sel('.review-track img').evaluateAll(images=>Promise.all(images.slice(2,5).map(img=>img.decode())));
    await layout('reviews');
    await sel('[data-review="2"]').click();
    await sel('dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    await sel('dialog[open]').waitFor({state:'detached'});
    await sel('.reviews a').click();
    await page.waitForURL('**/#products');
    await page.evaluate(()=>Promise.all([...document.querySelectorAll('.cover img')].slice(0,3).map(i=>i.decode())));
    await layout('catalog');
    assert(await sel('.product').nth(3).evaluate(el=>el.offsetTop > el.previousElementSibling.offsetTop));
    await sel('a.cover[href="/muslima-set"]').click();
    await sel('.pd-showcase').waitFor();
    await layout('detail');
    assert.equal(await sel('body.store-home, .companion').count(),0);
    assert(await sel('body.store-detail #home-links a[href="/#products"]').isVisible());
    await sel('#find-products').press('Enter');
    await query.fill('tashfiya-set');
    await finder.locator('.matches a[href="/tashfiya-set"]').waitFor();
    await page.keyboard.press('Escape');
    await finder.waitFor({state:'detached'});
    assert(await sel('#find-products').evaluate(el=>el===document.activeElement));
    const thumbnails = sel('.pd-strip .pd-dots button');
    assert.equal(await thumbnails.locator('img').count(),await thumbnails.count());
    await thumbnails.nth(1).click();
    assert.equal(await thumbnails.nth(1).getAttribute('aria-current'),'true');
    await thumbnails.nth(1).press('ArrowLeft');
    assert(await thumbnails.first().evaluate(el=>el===document.activeElement));
    await thumbnails.first().press('Enter');
    assert.equal(await thumbnails.first().getAttribute('aria-current'),'true');
    const pack = i => sel('button[data-pack="'+i+'"]');
    const fit = i => sel('button[data-fit="'+i+'"]');
    await pack(1).click();
    assert(await sel('[name=variant]').nth(1).isChecked());
    assert(await sel('#pd-size').isHidden());
    await pack(0).click();
    assert(await sel('[name=variant]').first().isChecked());
    assert(await sel('#pd-size').isVisible());
    assert.equal(await sel('[name=size]:checked').count(),0);
    const strip = sel('.pd-strip .pd-track');
    await strip.focus();
    const pos = await strip.evaluate(el=>el.scrollLeft);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(left=>document.querySelector('.pd-strip .pd-track').scrollLeft!==left,pos);
    async function productDetails(name) {
      await sel('.pd-large').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      await sel('.pd-large .pd-track img').first().evaluate(img=>img.decode());
      await layout(name);
    }
    await productDetails('product-details');
    await sel('.pd-top-button').click();
    await page.waitForURL('**/muslima-set#order');
    await layout('checkout');
    await sel('#navigation .btn[aria-current="location"]').waitFor();
    assert.equal(await sel('#home-links [aria-current]').count(),0);
    assert.equal(await sel('.pd-submit').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(184, 79, 120)');
    await sel('.pd-submit').click();
    assert.equal(await sel('.pd-card input:invalid').count()>0,true);
    await fit(1).click();
    assert(await sel('[name=size]').nth(1).isChecked());
    assert.equal(await fit(1).getAttribute('aria-pressed'),'true');
    await sel('[name=variant]').last().check();
    assert.equal(await pack(1).getAttribute('aria-pressed'),'true');
    assert.equal(await sel('#pd-size').isVisible(),false);
    assert.equal(await sel('#pd-total').textContent(),'৳১,৩৫০');
    await sel('[name=variant]').first().check();
    await sel('[name=size]').nth(2).check();
    assert.equal(await pack(0).getAttribute('aria-pressed'),'true');
    assert.equal(await fit(1).getAttribute('aria-pressed'),'false');
    assert.equal(await fit(2).getAttribute('aria-pressed'),'true');
    await sel('#pd-plus').click();
    await sel('[name=name]').fill('পরীক্ষা গ্রাহক');
    await sel('[name=phone]').fill('০১৭০০০০০০০০');
    await sel('[name=address]').fill('পরীক্ষার ঠিকানা, ঢাকা');
    await sel('[name=zone]').last().check();
    assert.equal(await sel('#pd-total').textContent(),'৳৪,৯০০');
    await sel('.pd-submit').click();
    await sel('.pd-receipt').waitFor();
    const id = await sel('.pd-receipt b').first().textContent();
    assert.match(id,/^MH-[A-F0-9]{12}$/);
    console.log('PASS keyboard, review dialog, gallery and COD receipt');
    for (const width of [390,320,768,1024]) {
      await resize(width);
      await visit('/','.hero');
      await layout('home-'+width,width===390);
      if (width===320) {
        await resize(320,568);
        await sel('.floating.obscured').waitFor({state:'attached'});
        assert(await sel('.floating').isHidden(),'Mobile chat leaves the hero heading readable');
        await resize(width);
      }
      assert(await sel('.site-header').evaluate(header=>header.offsetHeight <= 86),
        'Brand and order button should fit on one line at '+width);
      await verifyGrid(width <= 600 ? 1 : width <= 900 ? 2 : 3);
      if (width === 390) {
        const menu = sel('#menu-button');
        assert.equal(await menu.getAttribute('aria-expanded'),'false');
        assert(await collectionLink.isHidden());
        await menu.press('Enter');
        const panel = sel('#mobile-panel');
        assert.equal(await menu.getAttribute('aria-expanded'),'true');
        assert(await panel.isVisible());
        assert(await collectionLink.isHidden());
        assert.deepEqual(await panel.locator('a.panel-link').evaluateAll(links=>links.map(a=>a.pathname)),routes);
        assert((await panel.innerText()).includes(id));
        await panel.locator('[data-clear="receipt"]').click();
        assert(!(await panel.innerText()).includes(id));
        assert.equal(await panel.locator('.panel-item').count(),0);
        await layout('mobile-menu');
        await panel.locator('[data-find]').press('Enter');
        await query.waitFor();
        assert(await panel.isHidden());
        await query.fill('tashfiya-set');
        assert.equal(await finder.locator('.matches a').count(),1);
        await page.keyboard.press('Escape');
        assert(await menu.evaluate(el=>document.activeElement===el));
        await menu.click();
        await page.keyboard.press('Escape');
        await sel('#menu-button[aria-expanded=false]').waitFor();
        assert(await menu.evaluate(el=>document.activeElement===el));
        for (const target of ['products','reviews','contact','main']) {
          const link = '#mobile-nav a[href="#'+target+'"]';
          await sel(link).click();
          await page.waitForURL(origin+'/#'+target);
          await sel(link+'[aria-current=location]').waitFor();
        }
        assert.equal(await sel('[data-copy=primary]').getAttribute('href'),'#products');
        for (const [id,kind] of [['products','catalog'],['reviews','review']]) {
          await sel('#'+id).evaluate(el=>el.scrollIntoView({behavior:'instant'}));
          await sel('#'+id+' img').first().evaluate(img=>img.decode());
          if (id === 'reviews') await sel('.floating').waitFor({state:'hidden'});
          await layout(kind+'-390');
        }
      }
      await visit('/muslima-set','.pd-order');
      await layout('product-'+width,width===390);
      await verifyDeveloperCredit();
      if (width === 390) await productDetails('detail-390');
      await sel('#navigation .btn').click();
      if (width <= 768) await sel('.floating').waitFor({state:'hidden'});
      await layout('checkout-'+width,width===390);
      if (width === 390) {
        const menu = sel('#menu-button');
        const panel = sel('#mobile-panel');
        await menu.click();
        await panel.locator('a[href="#details"]').click();
        await page.waitForURL('**/muslima-set#details');
        await fit(2).click();
        await menu.click();
        await panel.locator('a[href="#order"]').click();
        await page.waitForURL('**/muslima-set#order');
        await sel('#pd-plus').click();
        await sel('#mobile-nav .mobile-home').click();
        await page.waitForURL(origin+'/');
        await menu.click();
        await panel.locator('.panel-item').waitFor();
        await panel.locator('a[href="/tashfiya-set"]').click();
        await page.waitForURL('**/tashfiya-set');
        await menu.click();
        const resume = panel.locator('a[href="/muslima-set#order"]');
        assert.notEqual(await resume.innerText(),await panel.locator('a[href="#order"]').innerText());
        await resume.click();
        await page.waitForURL('**/muslima-set#order');
        assert(await sel('input[name="size"]').nth(2).isChecked());
        assert.equal(await sel('#pd-count').innerText(),'২');
        await sel('#mobile-nav a[href="/#products"]').click();
        await page.waitForURL('**/#products');
        await menu.click();
        await panel.locator('[data-clear="cart"]').click();
        assert.equal(await panel.locator('.panel-item').count(),0);
        await page.keyboard.press('Escape');
        await sel('#mobile-nav a[href="#contact"]').click();
        await page.waitForURL('**/#contact');
        await sel('.developer-credit').click({trial:true});
        const credit = await sel('.developer-credit').boundingBox();
        assert(credit.y + credit.height < (await sel('.mobile-home span').boundingBox()).y);
      }
    }
    console.log('PASS Bengali mobile links, product shortcuts, search, guest receipt, selection resume and name-only credit');
    for (const route of routes) {
      await visit(route,'.pd-showcase');
      await verifyCatalog();
      assert(await sel('.pd-strip img').first().evaluate(img=>img.complete && img.naturalWidth>0));
      assert.match(await sel('#pd-total').textContent(),/^৳.+/);
    }
    console.log('PASS rose theme, responsive product grid and review keyboard navigation');
    console.log('PASS five product routes, desktop, tablet and mobile');
    await resize(1350,940);
    async function adminLayout(name) {
      const desktop = page.viewportSize();
      await layout('admin-'+name);
      await resize(390);
      await layout('admin-'+name+'-390');
      await resize(320);
      await layout('admin-'+name+'-320',false);
      await page.setViewportSize(desktop);
    }
    await visit('/admin','#auth');
    await verifyEmblem('.auth .brand img');
    await adminLayout('setup');
    const password = crypto.randomBytes(20).toString('hex');
    await sel('#auth [name=username]').fill('admin');
    await sel('[name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    for(const name of ['password','repeat']) await sel('[name='+name+']').fill(password);
    await sel('#auth button[type=submit]').click();
    const screen = async id => {
      await sel('#sidebar').waitFor({state:'attached'});
      if (!await sel('#sidebar').isVisible()) await sel('#openMenu').click();
      const dest = sel('#sidebar [data-view='+id+']');
      if (!await dest.isVisible()) {
        await sel('#sidebar .nav-group').filter({has:sel('[data-view='+id+']')}).locator('button').click();
      }
      await dest.click();
    };
    const dashboard = '#dashboard .dash-grid';
    const shipped = '.breakdown [data-orders=shipped]';
    await sel(dashboard).waitFor();
    await verifyEmblem('#sidebar .brand img');
    assert.equal(await sel('#sidebar [aria-current=page]').getAttribute('data-view'),'dashboard');
    assert.equal(await sel('.metric.all strong').textContent(),'১');
    assert.equal(await sel('.metric.awaiting strong').textContent(),'১');
    assert.equal(await sel('.metric.catalogue strong').textContent(),'৫');
    assert.equal(await sel('.order-row').getAttribute('data-order-id'),id);
    assert.equal(await sel('#range').inputValue(),'7');
    assert.equal(await sel('.plot[data-days="7"] .day').count(),7);
    await layout('dashboard');
    const homeGrid = sel('#dashboard .dash-grid');
    assert.equal(await homeGrid.locator(':scope > :first-child').getAttribute('aria-labelledby'),'work-heading');
    assert.equal(await homeGrid.locator('.work-title time').getAttribute('datetime'),await sel('.sidebar-date time').getAttribute('datetime'));
    assert.equal(await homeGrid.locator('.day:last-child i b').innerText(),'১');
    const homePositions = await homeGrid.evaluate(grid=>{
      const bounds = name=>grid.querySelector(name).getBoundingClientRect();
      return bounds('.recent').top===bounds('.trend').top &&
        bounds('.recent').top<bounds('.business-links').top &&
        bounds('.order-row').bottom<innerHeight;
    });
    assert(homePositions,'Recent orders and chart precede management shortcuts on desktop');
    await homeGrid.locator('.create-order').focus();
    await page.keyboard.press('Tab');
    assert(await homeGrid.locator('[data-work=upcoming]').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Tab');
    assert(await homeGrid.locator('[data-work=today]').evaluate(el=>el===document.activeElement));
    await homeGrid.locator('.create-order').press('Enter');
    await sel('#manualForm').waitFor();
    assert.equal(page.url(),origin+'/admin/new-order');
    await page.goBack();
    await sel(dashboard).waitFor();
    assert.equal(await homeGrid.locator('.work-grid button').count(),4);
    console.log('PASS dashboard queue, date, chart, recent order priority and direct keyboard order entry');
    assert.equal(await sel('[data-work=today] strong').innerText(),'১');
    assert.equal(await sel('[data-work=followup] strong').innerText(),'০');
    await sel('[data-work=dispatch]').press('Enter');
    await sel('#orders[aria-busy=false]').waitFor();
    assert.equal(await sel('#workList').inputValue(),'dispatch');
    assert.equal(await sel('#orders .order').count(),0);
    await sel('#workList').selectOption('today');
    await sel('#orders[aria-busy=false] [data-invoice]').waitFor();
    assert.equal(await sel('#orders [data-invoice]').innerText(),id);
    await sel('#orders [data-follow]').press('Enter');
    assert(await sel('#orderDetails [name=followUp]').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Escape');
    await sel('.edit-order[open]').waitFor({state:'detached'});
    await screen('dashboard');
    await sel(dashboard).waitFor();
    console.log('PASS daily work list, empty dispatch, keyboard follow-up editor and cancel');
    const sidebar = sel('#sidebar');
    const toggle = sel('#collapseSidebar');
    const links = sidebar.locator('.order-links a');
    assert.equal(await sel('header [data-view]').count(),0);
    assert.deepEqual(await links.evaluateAll(els=>els.map(a=>a.pathname)),
      ['/admin/new-order','/admin/web-orders','/admin/orders']);
    const pages = await sidebar.locator('a[data-view]').evaluateAll(els=>els.map(a=>a.pathname));
    assert.equal(pages.length,33);
    assert.equal(new Set(pages).size,33);
    const groups = sidebar.locator('[data-nav-group]');
    const catalog = sidebar.locator('[data-nav-group=catalog]');
    const delivery = sidebar.locator('[data-nav-group=delivery]');
    assert.equal(await groups.count(),5);
    assert.equal(await sidebar.locator('.nav-links a:visible').count(),0);
    assert(await sidebar.locator('[data-view=notifications]').isVisible());
    assert(await sidebar.locator('nav').evaluate(el=>el.scrollHeight===el.clientHeight));
    await catalog.press('Enter');
    assert.equal(await catalog.getAttribute('aria-expanded'),'true');
    await page.keyboard.press('Tab');
    assert(await sidebar.locator('[data-view=products]').evaluate(el=>el===document.activeElement));
    assert(await sidebar.locator('[data-view=coupons]').isVisible());
    await delivery.press('Space');
    assert.equal(await catalog.getAttribute('aria-expanded'),'false');
    assert.equal(await delivery.getAttribute('aria-expanded'),'true');
    assert(await sidebar.locator('[data-view=returns]').isVisible());
    assert(await sidebar.locator('[data-view=coupons]').isHidden());
    await delivery.press('Enter');
    assert.equal(await sidebar.locator('.nav-links a:visible').count(),0);
    await catalog.focus();
    await page.keyboard.press('Tab');
    assert(await delivery.evaluate(el=>el===document.activeElement));
    console.log('PASS grouped sidebar, keyboard disclosure and closed groups skipped by Tab');
    assert(pages.includes('/admin/coupons') && pages.includes('/admin/returns') && pages.includes('/admin/fraud-check'));
    assert(pages.includes('/admin/facebook-ads'));
    assert(pages.includes('/admin/meta-pixel'));
    for(const route of ['campaigns','utm','product-profit','backups','partial','return-analytics']) assert(pages.includes('/admin/'+route));
    assert.equal(await toggle.getAttribute('aria-label'),'Collapse');
    await toggle.press('Enter');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert(await sidebar.evaluate(el=>el.offsetWidth<=80));
    assert.equal(await sidebar.locator('a[data-view]:visible').count(),33);
    assert.equal(await sidebar.locator('[data-nav-group]:visible').count(),0);
    await sidebar.locator('[data-view=web]').hover();
    assert(await sidebar.locator('[data-view=web] span').isVisible());
    assert(!await toggle.locator('span').isVisible());
    await layout('sidebar-collapsed');
    await sidebar.locator('[data-view=web]').press('Enter');
    await sel('#orders[aria-busy=false]').waitFor();
    assert.equal(page.url(),origin+'/admin/web-orders');
    await page.reload();
    await sel('#orders[aria-busy=false]').waitFor();
    assert.equal(await toggle.getAttribute('aria-label'),'Expand');
    assert.equal(await sidebar.locator('[aria-current=page]').getAttribute('data-view'),'web');
    assert.equal(await sel('.ledger h1').innerText(),'Web Order List');
    await layout('sidebar-web-compact');
    await screen('fulfillment');
    await sel('#orders[aria-busy=false]').waitFor();
    assert.equal(page.url(),origin+'/admin/orders');
    assert.equal(await sidebar.locator('[aria-current=page]').getAttribute('data-view'),'fulfillment');
    await page.goBack();
    await sel('.web-ledger').waitFor();
    await page.goForward();
    await sel('.dispatch-ledger').waitFor();
    await resize(390);
    // Flush the media-query change that closes the drawer when crossing the breakpoint.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
    assert(!await toggle.isVisible());
    await sel('#openMenu').press('Enter');
    assert(await sidebar.locator('[data-view=manual] span').isVisible());
    await layout('sidebar-mobile');
    await screen('manual');
    await sel('#manualForm').waitFor();
    assert.equal(page.url(),origin+'/admin/new-order');
    assert(!await sidebar.isVisible());
    await resize(1350,940);
    assert(await sidebar.evaluate(el=>el.offsetWidth<=80));
    await toggle.press('Space');
    assert.equal(await toggle.getAttribute('aria-label'),'Collapse');
    await page.keyboard.press('Tab');
    await layout('sidebar-manual');
    await screen('dashboard');
    await sel(dashboard).waitFor();
    assert.equal(page.url(),origin+'/admin');
    console.log('PASS distinct sidebar routes, active item, reload, history, keyboard, persisted compact state and mobile drawer');
    await sel('#range').selectOption('30');
    assert.equal(await sel('.plot[data-days="30"] .day').count(),30);
    assert.equal(await sel('.day i b').count(),0);
    await sel('#range').focus();
    await page.keyboard.press('Tab');
    const selectedDay = sel('.day:focus-visible');
    assert.equal(await selectedDay.locator('strong').isVisible(),true);
    assert.equal(await selectedDay.getAttribute('tabindex'),'0');
    await page.keyboard.press('ArrowLeft');
    assert(await sel('.day:nth-child(29):focus-visible strong').isVisible());
    await page.keyboard.press('Home');
    assert(await sel('.day:first-child:focus-visible strong').isVisible());
    await page.keyboard.press('ArrowRight');
    assert(await sel('.day:nth-child(2):focus-visible strong').isVisible());
    await page.keyboard.press('End');
    assert(await sel('.day:last-child:focus-visible strong').isVisible());
    assert.equal(await sel('.day[tabindex="0"]').count(),1);
    const [refresh, settingsRefresh] = await Promise.all([
      page.waitForResponse(r=>r.url()===origin+'/api/dashboard' && r.request().method()==='GET'),
      page.waitForResponse(r=>r.url()===origin+'/api/admin/site' && r.request().method()==='GET'),
      sel('#refreshDashboard').click()
    ]);
    assert.equal(refresh.status(),200);
    assert.equal(settingsRefresh.status(),200);
    await sel('#refreshDashboard:enabled').waitFor();
    assert.equal(await sel('.dash-date time').getAttribute('datetime'),(await refresh.json()).days.at(-1).date);
    assert.equal(await sel('#range').inputValue(),'30');
    await sel('#range').selectOption('7');
    assert.equal(await sel('.plot .day').count(),7);
    const exactReceipt = page.waitForRequest(r=>r.url()===origin+'/api/orders' && r.method()==='POST');
    await sel('.order-row').press('Enter');
    assert.equal((await exactReceipt).postDataJSON().exactId,id,'Dashboard opens one receipt even if another note mentions it');
    await sel('[data-status="0"]').waitFor();
    assert.equal(await sel('#search [name=q]').inputValue(),id);
    assert.equal(await sel('[data-status="0"]').inputValue(),'new');
    const orderThumb = sel('#orders .order-item img');
    assert.match(await orderThumb.getAttribute('src'),/^\/assets\/muslima-\d+\.jpg/);
    await orderThumb.evaluate(image=>image.decode());
    await adminLayout('orders');
    const freeSearch = page.waitForRequest(r=>r.url()===origin+'/api/orders' && r.method()==='POST');
    await sel('#search [name=q]').fill('017');
    await listAction(()=>sel('#search [name=q]').press('Enter'));
    assert(!Object.hasOwn((await freeSearch).postDataJSON(),'exactId'),'A new query clears the receipt filter');
    await resize(1656,942);
    await listAction(()=>sel('#sidebar [data-view=web]').press('Enter'));
    assert.equal(await sel('#orders [data-invoice]').innerText(),id);
    assert.equal(await sel('.status-tabs [aria-pressed=true]').getAttribute('data-value'),'processing');
    assert.equal(await sel('#bulkAction option').count(),10);
    assert.equal(await sel('#orders th').count(),11);
    assert.equal(await sel('#orders .call a').getAttribute('href'),'tel:01700000000');
    assert(await sel('#applyBatch').isDisabled());
    await sel('#focusSearch').press('Enter');
    assert(await sel('#search [name=q]').evaluate(el=>el===document.activeElement));
    await layout('web-orders');
    await sel('#orders .tag-edit').click();
    await sel('#orderDetails [name=note]').fill('ঠিকানা যাচাই <test>');
    await sel('#orderDetails [name=tags]').fill('VIP');
    await sel('#orderDetails [name=crossSale]').check();
    await saved(()=>sel('#orderDetails [type=submit]').click(),'/api/admin/review');
    assert.equal(await sel('#orders .tag-edit').innerText(),'VIP');
    assert.equal(await sel('#orders .order-note .internal-note').innerText(),'ঠিকানা যাচাই <test>');
    assert.equal(await sel('#orders .order-note test').count(),0);
    assert(await sel('#printStickers').isDisabled());
    await openStickers(sel('.web-ledger [data-sticker]'));
    assert.equal(await stickers.count(),1);
    assert.equal(await stickers.locator('svg').getAttribute('data-barcode'),id);
    assert.equal(await stickers.locator('.sl-due').textContent(),'Due৳4,900');
    const webLabel = await stickers.textContent();
    for (const term of ['পরীক্ষা গ্রাহক','01700000000','পরীক্ষার ঠিকানা','Unassigned','Parcel ID: —',id]) {
      assert(webLabel.includes(term),term);
    }
    assert(!/VIP|ঠিকানা যাচাই/.test(webLabel));
    await stickerPDF('sticker-web',1);
    await closeStickers();
    assert.equal(await sel('#orders [data-pick]:checked').count(),0);
    await sel('#orders [data-all]').check();
    await sel('#courierActions[open] [data-ca=close]').click();
    assert(await sel('#applyBatch').isDisabled());
    await sel('#bulkAction').selectOption('incomplete');
    assert(await sel('#applyBatch').isEnabled());
    page.once('dialog',dialog=>dialog.accept());
    await saved(()=>sel('#applyBatch').click(),'/api/admin/review');
    assert(await sel('#orders .empty').isVisible());
    assert.equal(await sel('[data-value=incomplete] span').innerText(),'1');
    assert.equal(await sel('#pageSize').inputValue(),'20');
    assert.deepEqual(await sel('#pageSize option').allTextContents(),['20','50','100']);
    assert.equal(await sel('.order-pages button:disabled').count(),2);
    await layout('web-orders-empty');
    for (const size of ['50','100','20']) {
      await listAction(()=>sel('#pageSize').selectOption(size));
      assert.equal(await sel('#pageSize').inputValue(),size);
    }
    await listAction(()=>sel('[data-value=incomplete]').press('Enter'));
    await sel('#moreFilters').click();
    await listAction(()=>sel('#order-filters [type=submit]').click());
    await adminLayout('web-filters');
    await sel('#moreFilters').click();
    await resize(390);
    await sel('[data-mobile-all]').check();
    await sel('#courierActions[open] [data-ca=close]').click();
    assert.equal(await sel('[data-pick]:checked').count(),1);
    await layout('web-mobile');
    await resize(320);
    await layout('web-narrow');
    assert(await sel('.web-ledger .invoice').evaluate(el=>el.offsetWidth>=125 && el.clientHeight<155),
      'Narrow cards leave readable space for invoice, date and stage');
    await resize(1656,942);
    page.once('dialog',dialog=>dialog.accept());
    await saved(()=>sel('[data-review]').selectOption('approved'),'/api/admin/review');
    assert.equal(await sel('[data-value=approved] span').innerText(),'1');
    await listAction(()=>sel('#sidebar [data-view=fulfillment]').click());
    assert.equal(await sel('#orders .cross-sale').innerText(),'Yes');
    assert.equal(await sel('#orders [data-status]').inputValue(),'confirmed');
    assert.equal(await sel('#orders .order-note .internal-note').innerText(),'ঠিকানা যাচাই <test>');
    await sel('#actions').click();
    await sel('[data-all]').check();
    await sel('#courierActions[open] [data-ca=close]').click();
    page.once('dialog',dialog=>dialog.accept());
    await saved(()=>sel('#markPrinted').click(),'/api/admin/review');
    assert.equal(await sel('[data-print-one]').innerText(),'Printed');
    await listAction(()=>sel('#sidebar [data-view=web]').click());
    await listAction(()=>sel('[data-value=approved]').click());
    page.once('dialog',dialog=>dialog.accept());
    await saved(()=>sel('[data-review]').selectOption('processing'),'/api/admin/review');
    await listAction(()=>screen('orders'));
    await resize(1350,940);
    assert.equal(await sel('#orders [data-status]').inputValue(),'new');
    console.log('PASS separate review workflow, notes, tags, batch, approval, print flag, accessible filters and pagination');
    assert((await sel('body').textContent()).includes(id));
    await saved(()=>sel('[data-status="0"]').selectOption('confirmed'),'/api/status');
    await sel('#search input[name=q]').fill('০১৭');
    await saved(()=>sel('#search button').click(),'/api/orders');
    assert.equal(await sel('[data-status="0"]').inputValue(),'confirmed');
    // The disposable router replaces the courier transport, including for credential verification.
    assert.equal(await sel('#orders [data-book]:enabled').count(),0);
    await screen('steadfast');
    const courierForm = sel('#steadfastForm');
    await courierForm.locator('[name=apiKey]').waitFor();
    await adminLayout('steadfast');
    await courierForm.locator('[name=apiKey]').fill('fake-api-key');
    await courierForm.locator('[name=secretKey]').fill('fake-secret-key');
    await saved(()=>courierForm.locator('button[type=submit]').click(),'/api/steadfast');
    const verifyCourier = courierForm.locator('[data-verify]');
    await verifyCourier.waitFor();
    await sel('#courier .merchant-states button').first().waitFor();
    assert(await courierForm.evaluate(form=>!form.innerHTML.includes('fake-api-key') &&
      !form.innerHTML.includes('fake-secret-key') && [...form.querySelectorAll('[name=apiKey],[name=secretKey]')].every(i=>!i.value)));
    await saved(()=>verifyCourier.click(),'/api/steadfast');
    await saved(()=>sel('[data-token]').click(),'/api/steadfast/token');
    const hook = await sel('#hookSecret input').inputValue();
    assert(/^[a-f0-9]{64}$/.test(hook));
    await sel('[data-hide-token]').click();
    assert.equal(await sel('#hookSecret input').count(),0);
    await layout('webhook-settings');

    await screen('orders');
    const bookingRequests = [];
    const recordBooking = request=>{
      if (request.url()===origin+'/api/steadfast/book' && request.method()==='POST') bookingRequests.push(request.postDataJSON());
    };
    page.on('request',recordBooking);
    await saved(()=>sel('#orders [data-book]').click(),'/api/steadfast/book');
    const checkShipment = async (expected='shipped')=>{
      await sel('#orders [data-sync]').waitFor();
      assert.equal(await sel('#orders [data-book]').count(),0);
      assert.equal(await sel('[data-status="0"]').inputValue(),expected);
      const details = await sel('#orders').textContent();
      assert(details.includes('12345678') && details.includes('TRACK12345'));
    };
    await checkShipment('confirmed');
    await adminLayout('booked');
    await sel('.courier-info summary').press('Enter');
    assert(await sel('.courier-info[open] b').first().isVisible());
    assert((await sel('.courier-info').innerText()).includes(id));
    await sel('.courier-info summary').press('Enter');
    await saved(()=>sel('#orders [data-sync]').click(),'/api/steadfast/status');
    await checkShipment();
    page.off('request',recordBooking);
    assert.deepEqual(bookingRequests,[{id}]);
    await screen('dashboard');
    await sel(dashboard).waitFor();
    assert.equal(await sel('.metric.all strong').textContent(),'১');
    assert.equal(await sel('.metric.awaiting strong').textContent(),'০');
    assert.equal(await sel(shipped+' b').textContent(),'১');
    const deliveryRow = sel('.merchant-states [data-parcels=delivery_processing]');
    await deliveryRow.waitFor();
    assert.equal(await sel('.merchant-states button').count(),4);
    assert((await deliveryRow.textContent()).includes('৩১,৪০০'));
    assert((await sel('.merchant-states [data-parcels=in_review]').textContent()).includes('১০,৪৫০.৫'));
    await deliveryRow.scrollIntoViewIfNeeded();
    await layout('merchant-summary');
    assert(await homeGrid.locator('.merchant + .business-links').isVisible());
    assert.equal(await homeGrid.locator('.business-links button').count(),5);
    await sel('[data-mask]').press('Enter');
    assert.equal(await sel('.merchant-figures b').first().isVisible(),false);
    await sel('[data-mask]').press('Enter');
    assert.equal(await sel('.merchant-figures b').first().isVisible(),true);
    await deliveryRow.press('Enter');
    await sel('.parcel-line').waitFor();
    assert((await sel('.parcel-list').textContent()).includes('DEMO-1'));
    await sel('.parcel-dialog [data-page="2"]').click();
    await sel('.parcel-line').waitFor();
    assert((await sel('.parcel-list').textContent()).includes('DEMO-2'));
    await adminLayout('parcel-list');
    await sel('.parcel-dialog select').selectOption('return_requests');
    await sel('.parcel-list .muted').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await sel('.parcel-dialog').isVisible(),false);
    await sel('.view-all').click();
    await sel('.parcel-line').waitFor();
    await sel('[data-close-parcels]').click();
    await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/steadfast/summary'),sel('[data-reload]').click()]);
    console.log('PASS account figures, visibility toggle, parcel categories, paging, empty state and refresh');
    await sel('.metric.awaiting').click();
    await sel('#orders .empty').waitFor();
    assert.equal(await sel('#search [name=status]').inputValue(),'new');
    assert.equal(await sel('#search [name=q]').inputValue(),'');
    await screen('products');
    await page.evaluate(()=>Promise.all([...document.querySelectorAll('.tile img')].map(i=>i.decode())));
    assert.equal(await sel('.tile img').count(),5);
    await adminLayout('products');
    assert.equal(await sel('#sidebar [aria-current=page]').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(79, 70, 229)');
    await verifyCatalog();
    await sel('[data-edit="1"]').click();
    await adminLayout('product');
    const title = sel('[data-field="products.1.name"]');
    await title.fill('পরীক্ষা সেট');
    await saved(()=>sel('#save').click());
    await screen('home');
    await adminLayout('home');
    await sel('[data-jump]').last().press('Enter');
    assert(await sel('#editor > section').last().evaluate(el=>document.activeElement===el));
    assert(await sel('#save').isDisabled());
    await sel('[data-field="hero.line1"]').fill('পরীক্ষা <ব্যানার>');
    await saved(()=>sel('[data-upload="hero.image"]').setInputFiles(path.join(root,'public/assets/muslima-3.jpg')),'/api/upload');
    await saved(()=>sel('#save').click());
    await resize(390);
    await layout('admin-mobile');
    await sel('#openMenu').click();
    await page.keyboard.press('Escape');
    assert.equal(await sel('#openMenu').getAttribute('aria-expanded'),'false');
    await sel('#openMenu').click();
    await sel('#logout').click();
    await sel('#auth [name=password]').waitFor();
    await layout('admin-login-mobile');
    await visit('/admin/orders','#auth');
    assert.deepEqual(await sel('#auth input[required]').evaluateAll(inputs=>inputs.map(input=>input.name)),
      ['username','password']);
    assert.equal(await sel('#auth [name=username]').getAttribute('autocomplete'),'username');
    assert.equal(await sel('#auth [name=password]').getAttribute('autocomplete'),'current-password');
    assert.equal(await sel('#auth [name=password]').getAttribute('type'),'password');
    assert.doesNotMatch(await sel('#auth').innerText(),/স্টাফ|forgot|reset password|register|পাসওয়ার্ড ভুলে/i);
    await adminLayout('owner-login');
    await sel('#auth [name=username]').fill('admin');
    await sel('#auth [name=password]').fill(password);
    await sel('#auth button[type=submit]').click();
    await sel('.dispatch-ledger').waitFor();
    assert.equal(page.url(),origin+'/admin/orders');
    await screen('dashboard');
    await sel(dashboard).waitFor();
    await deliveryRow.waitFor();
    await deliveryRow.scrollIntoViewIfNeeded();
    await layout('merchant-mobile');
    assert(await deliveryRow.evaluate(row=>row.scrollWidth<=row.clientWidth),'courier row fits phone width');
    await layout('dashboard-mobile');
    await resize(320);
    await layout('dashboard-320');
    await resize(390);
    await sel('#openMenu').press('Enter');
    assert.equal(await sel('#openMenu').getAttribute('aria-expanded'),'true');
    assert(await sel('#closeMenu').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Escape');
    assert.equal(await sel('#openMenu').getAttribute('aria-expanded'),'false');
    assert(await sel('#openMenu').evaluate(el=>el===document.activeElement));
    await sel(shipped).click();
    await sel('[data-status="0"]').waitFor();
    assert.equal(await sel('#search [name=status]').inputValue(),'shipped');
    console.log('PASS dashboard metrics, chart range, refresh, recent order, status filters and mobile menu');
    await checkShipment();
    console.log('PASS offline Steadfast setup, one-click booking, tracking, status check and persistence after login');
    assert.equal(await sel('[data-status="0"]').inputValue(),'shipped');
    await sel('[data-fraud]').click();
    await sel('.fraud-report').waitFor();
    assert((await sel('.fraud-report').textContent()).includes('৭৫%'));
    await visit('/','.hero-image');
    assert.equal(await sel('[data-copy=line1]').textContent(),'পরীক্ষা <ব্যানার>');
    assert.match(await sel('.hero-image').getAttribute('src'),/^\/uploads\//);
    assert(await sel('.hero-image').evaluate(img=>img.complete && img.naturalWidth>0));
    await visit('/muslima-set','h1');
    assert.equal(await sel('h1').textContent(),'পরীক্ষা সেট');
    await resize(1280,900);
    await visit('/admin',dashboard);
    const input = key => sel('[data-field="'+key+'"]');
    const save = () => saved(()=>sel('#save').click());
    await sel('.shortcuts [data-view=slides]').click();
    const setting = key => input('slides.'+key);
    assert.equal(await setting('topMs').inputValue(),'6');
    assert.equal(await setting('largeMs').inputValue(),'3.5');
    assert.equal(await setting('reviewMs').inputValue(),'3');
    await layout('slide-settings');
    await resize(390);
    await layout('slide-settings-mobile');
    await resize(1280,900);
    await setting('largeMs').fill('1.3');
    await setting('fadeMs').fill('1.4');
    assert.equal(await setting('fadeMs').evaluate(el=>el.checkValidity()),false);
    await setting('fadeMs').fill('0.4');
    await setting('topMs').fill('2.5');
    await setting('reviewMs').fill('1.2');
    await setting('reviewMoveMs').fill('0.6');
    await setting('progressHeight').fill('99999');
    assert.equal(await setting('progressHeight').evaluate(el=>el.checkValidity()),false);
    assert(await sel('.progress-preview').isHidden());
    await setting('progressHeight').fill('6');
    assert(await sel('.progress-preview').isVisible());
    await setting('showProgress').press('Space');
    assert(!(await setting('showProgress').isChecked()));
    assert(await sel('.progress-preview').isHidden());
    await setting('showProgress').press('Space');
    assert(await sel('.progress-preview').isVisible());
    await setting('themeColor').uncheck();
    await setting('progressColor').fill('#006699');
    assert.equal(await sel('.color-control span').textContent(),'#006699');
    await setting('reviewMs').scrollIntoViewIfNeeded();
    await layout('slide-settings-reviews');
    await save();
    await page.reload();
    await sel('#sidebar [data-view=slides][aria-current=page]').waitFor();
    assert.equal(page.url(),origin+'/admin/slides');
    assert.equal(await sidebar.locator('[data-nav-group=settings]').getAttribute('aria-expanded'),'true');
    assert.equal(await sidebar.locator('[data-nav-group][aria-expanded=true]').count(),1);
    assert.equal(await setting('largeMs').inputValue(),'1.3');
    assert.equal(await setting('reviewMoveMs').inputValue(),'0.6');
    assert.equal(await setting('progressColor').inputValue(),'#006699');
    const shop = await context.newPage();
    shop.setDefaultTimeout(6000);
    await shop.emulateMedia({reducedMotion:'no-preference'});
    await shop.goto('/muslima-set');
    const stripPhoto = shop.locator('.pd-strip img').first();
    await shop.waitForSelector('.pd-strip .pd-flow');
    assert.equal(await stripPhoto.evaluate(el=>getComputedStyle(el).animationDuration),'2.5s');
    const center = selector => shop.locator(selector).evaluate(el=>el.scrollIntoView({behavior:'instant',block:'center'}));
    await center('.pd-large');
    await shop.waitForFunction(()=>document.querySelector('.pd-progress span').getAnimations().length);
    const bar = shop.locator('.pd-progress span');
    assert.deepEqual(await bar.evaluate(el=>[el.getAnimations()[0].effect.getTiming().duration,
      el.offsetHeight,getComputedStyle(el).backgroundColor]),[1300,6,'rgb(0, 102, 153)']);
    await shop.locator('.pd-crossfade').waitFor({state:'attached'});
    assert.equal(await shop.locator('.pd-crossfade img').first().evaluate(el=>getComputedStyle(el).animationDuration),'0.4s');
    await center('.review-track');
    await shop.evaluate(()=>{ window.startReview = performance.now(); });
    await shop.waitForFunction(()=>document.querySelector('.review-track').scrollLeft>1);
    const started = await shop.evaluate(()=>performance.now()-window.startReview);
    await reviewAtStart(shop,1);
    const moved = await shop.evaluate(()=>performance.now()-window.startReview) - started;
    assert(started>=900 && started<2500 && moved>350 && moved<1400,'review wait and movement use distinct settings');
    await setting('showProgress').uncheck();
    await save();
    await shop.goto('/afiya-set');
    await center('.pd-large');
    assert(await shop.locator('.pd-progress').isHidden());
    await shop.waitForFunction(()=>document.querySelector('.pd-large .pd-track').scrollLeft>0);
    for(const key of ['topAuto','largeAuto','reviewAuto']) await setting(key).uncheck();
    await save();
    await shop.goto('/muslima-set');
    await shop.locator('.pd-large').waitFor();
    assert.equal(await shop.locator('.pd-flow').count(),0);
    await center('.pd-large');
    assert(await shop.locator('.pd-progress').isHidden());
    await shop.locator('.pd-large .pd-dots button').nth(2).click();
    await shop.waitForFunction(()=>document.querySelector('.pd-large .pd-track').scrollLeft>600);
    await center('.review-track');
    await shop.waitForTimeout(1950);
    assert.equal(await shop.locator('.review-track').evaluate(el=>el.scrollLeft),0);
    await shop.close();
    console.log('PASS admin slide settings, saved timing, bar color/height, hidden bar, disabled autoplay and manual navigation');
    for (const section of ['password','detail','site']) {
      await screen(section);
      await adminLayout(section);
    }
    assert.equal(await input('logo').inputValue(),'/assets/logo.svg');
    assert.equal(await sel('.media:has(#image-logo) img').getAttribute('src'),'/assets/logo.svg?v=2');
    assert.equal(await input('accent').inputValue(),'#b84f78');
    await screen('orders');
    await screen('manual');
    await adminLayout('manual');
    const manual = name=>sel('#manualForm [name='+name+']');
    await sel('[data-mode=approved]').click();
    await manual('phone').fill('+8801700000000');
    await sel('#manualHistory [data-reuse]').click();
    assert((await manual('name').inputValue()).length>1 && (await manual('address').inputValue()).length>=6);
    // The existing basic service also works without a dedicated key.
    await sel('#manualReport .fraud-report').waitFor();
    assert((await sel('#manualReport').textContent()).includes('আগের ফল'));
    await manual('phone').fill('০১৭০০০০০০০০');
    assert.equal(await sel('#manualReport .fraud-report').count(),1);
    const retry = page.waitForResponse(r=>new URL(r.url()).pathname==='/api/admin/fraud');
    await sel('#manualFraud').press('Enter');
    assert((await retry).ok());
    await sel('#manualReport .fraud-report').waitFor();
    await sel('#manualSearch').fill('muslima');
    await sel('#manualSearch').press('Enter');
    await sel('[data-line] [data-size]').selectOption('৫২');
    await sel('[data-line] [data-qty]').fill('2');
    await sel('#manualSearch').fill('');
    await sel('[data-pick="muslima-set"]').click();
    await sel('[data-line] [data-variant]').last().selectOption('1');
    assert.equal(await sel('[data-size]').count(),1);
    await manual('fee').fill('80');
    await manual('discount').fill('100');
    await manual('advance').fill('7000');
    assert(await sel('#manualForm button[type=submit]').isDisabled());
    await manual('advance').fill('500');
    assert.equal(await sel('#manualDue').textContent(),'৳৫,৭৩০');
    await manual('note').fill('পরীক্ষার নির্দেশনা');
    await toggle.click();
    assert.equal(await manual('note').inputValue(),'পরীক্ষার নির্দেশনা');
    assert.equal(await sel('#manualDue').textContent(),'৳৫,৭৩০');
    page.once('dialog',dialog=>dialog.dismiss());
    await screen('web');
    assert.equal(page.url(),origin+'/admin/new-order');
    assert.equal(await manual('note').inputValue(),'পরীক্ষার নির্দেশনা');
    page.once('dialog',dialog=>dialog.dismiss());
    await page.goBack();
    await page.waitForURL(origin+'/admin/new-order');
    assert.equal(await manual('note').inputValue(),'পরীক্ষার নির্দেশনা');
    await toggle.click();
    await manual('source').selectOption('WhatsApp');
    await page.evaluate(()=>window.scrollTo(0,0));
    await adminLayout('manual-filled');
    await resize(390);
    await sel('#manualDue').scrollIntoViewIfNeeded();
    await layout('manual-bill-mobile');
    await saved(()=>sel('#manualForm button[type=submit]').click(),'/api/admin/orders');
    await sel('#orders [data-book]').waitFor();
    assert.equal(await sel('#orders .order-item').count(),2);
    assert.equal(await sel('#orders [data-status]').inputValue(),'confirmed');
    assert((await sel('#orders .sf-row').textContent()).includes('৫,৭৩০'));
    assert((await sel('#orders .order-meta').textContent()).includes('পরীক্ষার নির্দেশনা'));
    await resize(1280,900);
    await layout('manual-receipt');
    const quick = sel('#sidebar .order-links');
    assert.deepEqual(await quick.locator('a').allInnerTexts(),['নতুন অর্ডার','ওয়েব অর্ডার','অনুমোদিত অর্ডার']);
    async function listAction(trigger) {
      await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/orders' && r.status()===200), trigger()]);
      await sel('#orders[aria-busy=false]').waitFor();
    }
    await listAction(()=>quick.locator('[data-view=web]').click());
    assert(await sel('#orders .empty').isVisible());
    await listAction(()=>sel('.status-tabs [data-value=approved]').click());
    assert.equal(await sel('#orders [data-review]').count(),0);
    await sel('[data-all]').check();
    await sel('#courierActions[open] [data-ca=close]').click();
    await sel('#bulkAction').selectOption('processing');
    assert(await sel('#applyBatch').isDisabled());
    assert.equal(await sel('#orders .order').count(),1);
    assert.equal(await sel('#orders [data-invoice]').innerText(),id);
    await listAction(()=>quick.locator('[data-view=fulfillment]').click());
    assert.equal(await sel('#orders .order').count(),1);
    assert.equal(await sel('.status-tabs [aria-pressed=true]').getAttribute('data-value'),'confirmed');
    assert.equal(await sel('#orders th').count(),14);
    assert.equal(await sel('#orders .order-user').innerText(),'Admin');
    await listAction(()=>sel('.status-tabs [data-value=""]').click());
    assert.equal(await sel('#orders .order').count(),2);
    await resize(1640,940);
    await layout('order-list');
    await resize(1024,768);
    await layout('sidebar-tablet');
    await toggle.click();
    await layout('sidebar-tablet-compact');
    await toggle.click();
    await resize(1640,940);
    assert(await sel('#orders .order-user').last().evaluate(el=>el.clientWidth>=70));
    await resize(390);
    await layout('approved-mobile');
    await resize(320);
    await layout('approved-narrow');
    assert(await sel('.dispatch-ledger .invoice').first().evaluate(el=>el.offsetWidth>=125));
    await resize(1640,940);
    await sel('[data-invoice]').first().press('Enter');
    assert(await sel('.order-meta').first().isVisible());
    await sel('[data-invoice]').first().click();
    await sel('[data-all]').check();
    await sel('#courierActions[open] [data-ca=close]').click();
    assert.equal(await sel('[data-pick]:checked').count(),2);
    const invoiceIds = await sel('#orders [data-invoice]').allInnerTexts();
    const booked = invoiceIds.indexOf(id);
    assert(booked>=0);
    assert.equal(await sel('#printStickers span').innerText(),'(2)');
    await openStickers(sel('#printStickers'));
    assert.deepEqual(await stickers.evaluateAll(nodes=>nodes.map(n=>n.dataset.invoiceId)),invoiceIds);
    const web = stickers.nth(booked), slip = stickers.nth(1-booked);
    assert.equal(await web.locator('svg').getAttribute('data-barcode'),'12345678');
    assert((await web.textContent()).includes('Steadfast'));
    assert((await web.textContent()).includes('Parcel ID: 12345678'));
    assert.equal(await slip.locator('.sl-item:not(.sl-heading)').count(),2);
    const printedText = await slip.textContent();
    for (const term of ['৳6,250','−৳100','৳80','৳6,230','−৳500','৳5,730','৫২','পরীক্ষার নির্দেশনা']) {
      assert(printedText.includes(term),term);
    }
    assert(!(await stickers.allTextContents()).join('').includes('ঠিকানা যাচাই'));
    await layout('sticker-preview');
    await sel('#stickerNext').click();
    assert.equal(await sel('#stickerStage article').getAttribute('data-invoice-id'),invoiceIds[1]);
    await sel('#stickerPrev').click();
    await resize(320,760);
    await layout('sticker-mobile');
    await resize(1640,940);
    await page.emulateMedia({media:'print'});
    assert.equal(await sel('#app:visible,#stickerPreview:visible').count(),0);
    assert.equal(await sel('#stickerSheets .shipping-sticker:visible').count(),2);
    // Remove the emulation override so the browser uses its real print CSS for PDF output.
    await page.emulateMedia({media:null});
    await stickerPDF('sticker-batch',2);
    await closeStickers();
    // The row button must not use checked neighbours. Never invoke a real OS printer here.
    await openStickers(sel('#orders [data-sticker]').nth(booked));
    assert.equal(await stickers.getAttribute('data-invoice-id'),id);
    await sel('#stickerCopies').selectOption('3');
    assert.deepEqual(await stickers.evaluateAll(nodes=>nodes.map(n=>n.dataset.invoiceId)),[id,id,id]);
    await page.evaluate(()=>{ window.print = ()=>{ window.printCalled = true; }; });
    await sel('#stickerPrint').click();
    assert(await page.evaluate(()=>{ delete window.print; return window.printCalled; }));
    await stickerPDF('sticker-copies',3);
    await sel('#stickerClose').click();
    await sel('#stickerSheets').waitFor({state:'detached'});
    assert.equal(await sel('[data-pick]:checked').count(),2);
    assert.equal(await sel('[data-print-one]').nth(1-booked).innerText(),'Print');
    await sel('[data-pick]').last().uncheck();
    await openStickers(sel('#printStickers'));
    assert.equal(await stickers.getAttribute('data-invoice-id'),invoiceIds[0]);
    await closeStickers();
    // A synthetic prepaid order tests continuation pages without altering the authenticated fixture.
    await page.evaluate(()=>previewStickers([{
      id:'MH-ABCD01234567',name:'নমুনা',address:'ঢাকার ঠিকানা, '.repeat(30),phone:'01700000000',
      createdAt:'2026-12-19T21:00:00Z',fee:0,total:3000,note:'admin-only',
      manual:{due:0,advance:3000,discount:0,note:'দুপুরে কল দিন। '.repeat(26)+'<test>',transactionId:'txn-private',
        items:Array.from({length:30},(_,i)=>({product:'পণ্য '+(i+1),variant:'হিজাব ও নিকাব',size:'৫২',quantity:1,unitPrice:100}))}
    }],'Mahera'));
    await sel('#stickerPrint:enabled').waitFor();
    const parts = await stickers.count();
    assert(parts>1);
    assert.equal(await stickers.locator('.sl-item:not(.sl-heading)').count(),30);
    assert.equal(await stickers.locator('.sl-due').textContent(),'Due৳0');
    const longLabel = (await stickers.allTextContents()).join('');
    assert(longLabel.includes('20/12/2026') && longLabel.includes('<test>'));
    assert(!/admin-only|txn-private/.test(longLabel));
    assert.equal(await stickers.locator('test').count(),0);
    assert(await stickers.evaluateAll(labels=>labels.every((label,i)=>{
      const content = label.firstElementChild;
      return content.scrollWidth<=content.clientWidth+1 && content.offsetHeight<=label.clientHeight-14 &&
        content.textContent.includes('Part '+(i+1)+'/'+labels.length);
    })));
    await stickerPDF('sticker-long',parts);
    await closeStickers();
    console.log('PASS 2 × 3 inch PDF media, web and courier barcodes, private notes, line totals, single, bulk and copies');
    await sel('#actions').click();
    assert(await sel('#printOrders').isVisible());
    assert(await sel('#printOrders').isEnabled());
    await sel('#actions').click();
    await page.emulateMedia({media:'print'});
    assert.equal(await sel('#orders .order:visible').count(),1);
    assert.equal(await sel('.internal-note:visible').count(),0);
    await page.emulateMedia({media:'screen'});
    await listAction(()=>sel('.status-tabs [data-value=confirmed]').click());
    assert.equal(await sel('#orders .order').count(),1);
    assert.equal(await sel('.carrier-tabs [data-value=unassigned] span').innerText(),'1');
    assert.equal(await sel('.ledger-title h1').innerText(),'Approved Order List');
    await layout('order-approved');
    await listAction(()=>sel('.carrier-tabs [data-value=steadfast]').click());
    assert(await sel('#orders .empty').isVisible());
    await listAction(()=>sel('.status-tabs [data-value=""]').click());
    assert.equal(await sel('#orders [data-invoice]').innerText(),id);
    await sel('#moreFilters').click();
    await listAction(()=>sel('#clearFilters').click());
    assert.equal(await sel('#orders .order').count(),2);
    await listAction(()=>sel('select[name=sort]').selectOption('oldest'));
    assert.equal(await sel('[data-invoice]').first().innerText(),id);
    await sel('#density').click();
    assert(await sel('.ledger.compact').isVisible());
    await listAction(()=>sel('#duplicates').click());
    assert.equal(await sel('#duplicates').getAttribute('aria-pressed'),'true');
    await listAction(()=>sel('#duplicates').click());
    await sel('#moreFilters').click();
    await sel('#order-filters select[name=origin]').selectOption('manual');
    await listAction(()=>sel('#order-filters [type=submit]').click());
    assert.equal(await sel('#orders .order-item').count(),2);
    await resize(390);
    await layout('order-filters-mobile');
    await resize(320);
    await layout('order-filters-narrow');
    assert(await sel('#order-filters').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await resize(1280,900);
    console.log('PASS order shortcuts, web scope, count tabs, courier intersection, density, sort and selective print');
    console.log('PASS admin multi-item order, lookup, automatic fraud report and keyboard retry, size, discount, advance, due and mobile submit');
    await screen('products');
    await sel('#newProduct').click();
    for (const [key,value] of Object.entries({
      slug:'sample-set', name:'নমুনা', cover:'/assets/afiya-1.jpg',
      'images.0':'/assets/afiya-1.jpg', 'variants.0.name':'নমুনা প্যাকেজ','variants.0.price':'999'
    })) await input('products.5.'+key).fill(value);
    await input('products.5.active').check();
    await save();
    await screen('checkout');
    await adminLayout('checkout');
    await input('showOrder').uncheck();
    await save();
    await screen('home');
    await input('showHero').uncheck();
    await save();
    await screen('contact');
    await adminLayout('contact');
    console.log('PASS indigo admin, responsive settings, authentication, orders, products, keyboard jump and switch');
    for (const key of ['showReviews','showContact','showFloating']) await input(key).uncheck();
    await save();
    await visit('/sample-set','h1');
    assert.equal(await sel('.pd-progress, .pd-large .pd-dots').count(),0);
    assert.equal(await sel('h1').textContent(),'নমুনা');
    assert.equal(await sel('.review-track,.contact,.floating,#pd-form,[href="#order"]').count(),0);
    const previousSize = page.viewportSize();
    await resize(320);
    assert.deepEqual(await sel('#mobile-nav > *').allInnerTexts(),['মেনু','হোম','কালেকশন']);
    await sel('#menu-button').click();
    assert.equal(await sel('#mobile-panel [href="#order"],#mobile-panel [href="#contact"],#mobile-panel [href="#reviews"]').count(),0);
    await page.setViewportSize(previousSize);
    await sel('#mobile-panel').waitFor({state:'hidden'});
    await visit('/','.catalog');
    assert.equal(await sel('.product').count(),6);
    assert.equal(await sel('.hero,.reviews,.contact,.floating').count(),0);
    assert.equal(await sel('.companion, .announcement, #home-links a[href="#reviews"], #home-links a[href="#contact"]').count(),0);
    await visit('/admin',dashboard);
    assert.equal(await sel('.metric.catalogue strong').textContent(),'৬');
    await screen('products');
    await sel('[data-edit="5"]').click();
    await input('products.5.active').uncheck();
    await save();
    await visit('/','.catalog');
    assert.equal(await sel('.product').count(),5);
    console.log('PASS add and unpublish product, disable checkout, hide reviews, contact and banner');
    // A simulated callback updates the open dashboard without the user clicking refresh.
    await page.clock.install();
    await visit('/admin',dashboard);
    const delivered = sel('.breakdown [data-orders=delivered] b');
    assert.equal(await delivered.textContent(),'০');
    const callback = await page.request.post(origin+'/api/steadfast/webhook',{
      headers:{Authorization:'Bearer '+hook},data:{invoice:id,consignment_id:12345678,
        status:'delivered',cod_amount:4900,updated_at:new Date().toISOString()}
    });
    assert.equal(callback.status(),200);
    await sel('#range').focus();
    const polled = page.waitForResponse(r=>r.url()===origin+'/api/steadfast/poll');
    await page.clock.fastForward(61000);
    assert.equal((await polled).status(),200);
    await page.waitForFunction(()=>document.querySelector('.breakdown [data-orders=delivered] b')?.textContent==='১');
    assert(await sel('#range').evaluate(el=>el===document.activeElement));
    await sel('.breakdown [data-orders=delivered]').click();
    await sel('[data-status="0"]').waitFor();
    assert.equal(await sel('[data-status="0"]').inputValue(),'delivered');
    console.log('PASS authenticated webhook, automatic dashboard refresh and delivered filter');

    // Use the order delivered by the webhook and the reserved manual order above.
    const readBusiness = async () => {
      const response = await page.request.get('/api/admin/business');
      assert.equal(response.status(),200);
      return response.json();
    };
    const entry = name => sel('#bizEntry [name='+name+']');
    const submitEntry = async (form='#bizEntry') => {
      await saved(()=>sel(form+' button[type=submit]').press('Enter'),'/api/admin/business');
      await sel('#business[aria-busy=false]').waitFor();
    };
    async function businessPage(name) {
      await screen(name);
      await sel('#business[data-page='+name+'][aria-busy=false]').waitFor();
      assert.equal(page.url(),origin+'/admin/'+name);
      assert.equal(await sidebar.locator('[aria-current=page]').getAttribute('data-view'),name);
    }
    await screen('dashboard');
    await sel(dashboard).waitFor();
    for (const name of ['stock','purchases','expenses','profit','payments']) {
      assert(await sel('#dashboard [data-view='+name+']').isVisible());
    }
    await sel('#dashboard [data-view=profit]').press('Enter');
    await sel('#business[data-page=profit][aria-busy=false]').waitFor();
    assert.equal(await sel('#bizProfit').textContent(),'অসম্পূর্ণ');
    const initial = await readBusiness();
    const {sku,reserved} = initial.stock.find(row=>row.slug==='muslima-set' && row.size==='৫২');
    assert.equal(reserved,2);
    assert.equal(initial.summary.missing,2);

    await businessPage('purchases');
    await entry('sku').selectOption(sku);
    await entry('quantity').fill('10');
    await entry('unitCost').fill('1200');
    await entry('supplier').fill('পরীক্ষা সরবরাহকারী <test>');
    await entry('reference').fill('P-01');
    page.once('dialog',dialog=>dialog.dismiss());
    await screen('expenses');
    assert.equal(await entry('unitCost').inputValue(),'1200');
    await submitEntry();
    assert((await sel('#bizHistory').innerText()).includes('পরীক্ষা সরবরাহকারী <test>'));
    assert.equal(await sel('#bizHistory test').count(),0);
    await adminLayout('business-purchases');

    await businessPage('stock');
    await entry('sku').selectOption(sku);
    await entry('quantity').fill('1');
    await entry('unitCost').fill('1300');
    await entry('note').fill('শুরুর মজুত');
    await submitEntry();
    await entry('kind').selectOption('threshold');
    await entry('sku').selectOption(sku);
    await entry('threshold').fill('7');
    await submitEntry();
    const currentStock = (await readBusiness()).stock.find(row=>row.sku===sku);
    assert.deepEqual([currentStock.onHand,currentStock.reserved,currentStock.available,currentStock.low],[9,2,7,true]);
    await sel('#bizLow').press('Enter');
    assert.equal(await sel('#bizLow').getAttribute('aria-pressed'),'true');
    assert(await sel('#bizStock [data-sku]').evaluateAll((nodes,key)=>nodes.some(n=>n.dataset.sku===key),sku));
    await adminLayout('business-stock');

    await businessPage('expenses');
    await resize(320);
    await entry('category').selectOption('প্যাকেজিং');
    await entry('amount').fill('25');
    await entry('note').fill('ভুল এন্ট্রি');
    await submitEntry();
    await sel('#bizHistory [data-void]').click();
    await sel('#bizVoid [name=note]').fill('ভুল অঙ্ক');
    await layout('business-void-320');
    await submitEntry('#bizVoid');
    assert.equal(await sel('#bizHistory [data-void]').count(),0);
    await entry('category').selectOption('বিজ্ঞাপন');
    await entry('amount').fill('140');
    await submitEntry();
    await resize(1280,900);
    await adminLayout('business-expenses');

    await businessPage('payments');
    await entry('orderId').selectOption(id);
    await entry('amount').fill('4800');
    await entry('fee').fill('100');
    await entry('reference').fill('COD-01');
    await submitEntry();
    assert((await sel('#bizHistory').innerText()).includes('COD-01'));
    await adminLayout('business-payments');
    await businessPage('profit');
    await page.reload();
    await sel('#business[data-page=profit][aria-busy=false]').waitFor();
    const totals = (await readBusiness()).summary;
    assert.deepEqual([totals.purchases,totals.paid,totals.due,totals.expenses,totals.fees],[12000,4800,0,140,100]);
    assert.deepEqual([totals.revenue,totals.cost,totals.profit],[4900,2400,2260]);
    assert.equal(await sel('#bizProfit').textContent(),'৳২,২৬০');
    await adminLayout('business-profit');
    for (const name of ['from','to']) await sel('#bizRange [name='+name+']').fill('2000-01-01');
    await sel('#bizRange button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelector('#bizProfit')?.textContent==='৳০');
    console.log('PASS business routes, purchase, stock, low alert, expense correction, courier payment and dated profit');
    await screen('dashboard');
    await sel(dashboard).waitFor();
    const shortcuts = sel('#dashboard .report-links');
    for (const key of ['sales','customers','notifications','coupons','returns']) {
      assert(await shortcuts.locator('[data-view='+key+']').isVisible());
    }
    assert.equal(await sel('link[rel=manifest]').getAttribute('href'),'/admin.webmanifest');
    await page.waitForFunction(()=>navigator.serviceWorker?.controller);
    assert.equal(await page.evaluate(async()=>(await navigator.serviceWorker.ready).scope),origin+'/admin');
    // Exercise the browser handoff without installing onto the test machine.
    await page.evaluate(()=>{
      const e = new Event('beforeinstallprompt',{cancelable:true});
      e.prompt = async()=>{ window.prompted = true; };
      e.userChoice = Promise.resolve({outcome:'dismissed'});
      window.dispatchEvent(e);
    });
    await shortcuts.locator('[data-install]').press('Enter');
    assert(await page.evaluate(()=>window.prompted));
    await shortcuts.locator('[data-install]').press('Enter');
    await sel('#installHelp').waitFor();
    await adminLayout('install');
    await sel('#installHelp summary').press('Enter');
    assert.match(await sel('#installHelp details').innerText(),/নিরাপত্তা/);
    await page.evaluate(()=>{
      const e = new Event('beforeinstallprompt',{cancelable:true});
      e.prompt = async()=>{ window.lateInstall = true; };
      e.userChoice = Promise.resolve({outcome:'dismissed'});
      window.dispatchEvent(e);
    });
    await sel('#installReady').press('Enter');
    assert(await page.evaluate(()=>window.lateInstall));
    await sel('#installHelp').waitFor({state:'detached'});
    await shortcuts.locator('[data-install]').press('Enter');
    await sel('#installHelp').waitFor();
    await page.keyboard.press('Escape');
    await sel('#installHelp').waitFor({state:'detached'});
    await resize(390);
    await sel('#openMenu').press('Enter');
    await sel('#sidebar [data-install]').waitFor();
    await sel('#sidebar [data-install]').press('Enter');
    await sel('#installHelp').waitFor();
    await page.keyboard.press('Escape');
    await sel('#installHelp').waitFor({state:'detached'});
    assert.equal(await sel('#openMenu').getAttribute('aria-expanded'),'true');
    assert(await sel('#sidebar [data-install]').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Escape');
    await resize(1280,900);
    await shortcuts.locator('[data-view=sales]').press('Enter');
    await sel('#insights[data-page=sales][aria-busy=false]').waitFor();
    assert.equal(await sel('#salesRevenue').textContent(),'৳৪,৯০০');
    await adminLayout('sales');
    await saved(()=>sel('#insights [data-period=week]').click(),'/api/admin/sales');
    assert.equal(await sel('#salesRevenue').textContent(),'৳৪,৯০০');
    for (const name of ['from','to']) await sel('#salesRange [name='+name+']').fill('2000-01-01');
    await saved(()=>sel('#salesRange button[type=submit]').click(),'/api/admin/sales');
    assert.equal(await sel('#salesRevenue').textContent(),'৳০');

    await screen('customers');
    await sel('#insights[data-page=customers][aria-busy=false]').waitFor();
    const clientApi = '/api/admin/clients';
    await sel('#clientSearch [name=q]').fill('+8801700000000');
    await saved(()=>sel('#clientSearch button[type=submit]').click(),clientApi);
    const clientLink = sel('#clientRows [data-client]');
    assert.equal(await clientLink.count(),1);
    await adminLayout('customers');
    await saved(()=>clientLink.press('Enter'),clientApi);
    assert((await sel('#clientHistory').innerText()).includes(id));
    const noteField = sel('#clientNote [name=note]');
    const memo = 'ডেলিভারির আগে ফোন <test>';
    await noteField.fill(memo);
    await saved(()=>sel('#clientNote button[type=submit]').click(),clientApi);
    await saved(()=>sel('[data-client-back]').click(),clientApi);
    await saved(()=>clientLink.click(),clientApi);
    assert.equal(await noteField.inputValue(),memo);
    assert.equal(page.url(),origin+'/admin/customers');
    await adminLayout('customer-history');

    await sel('#alertBell').press('Enter');
    await sel('#alerts[aria-busy=false]').waitFor();
    assert.equal(page.url(),origin+'/admin/notifications');
    assert.equal(await sel('#alertUnread').textContent(),'২');
    assert.equal(await sidebar.locator('[data-alert-count]').innerText(),'২');
    assert(await sidebar.locator('[data-alert-count]').isVisible());
    await adminLayout('alerts');
    await sel('[data-alert-seen="'+id+'"]').press('Enter');
    await page.waitForFunction(()=>document.querySelector('#alertUnread')?.textContent==='১');
    await sel('#alertReadAll').click();
    await page.waitForFunction(()=>document.querySelector('#alertUnread')?.textContent==='০');
    await page.reload();
    await sel('#alerts[aria-busy=false]').waitFor();
    assert.equal(await sel('#alertUnread').textContent(),'০');
    assert(await sel('#alertBell [data-alert-count]').isHidden());
    console.log('PASS admin install handoff and dialog, sales dates, customer lookup, history, notes and read notifications');

    await screen('dashboard');
    await sel(dashboard).waitFor();
    assert.equal(await sel('[data-view=staff],a[href="/admin/staff"],script[src="/staff.js"],link[href="/staff.css"]').count(),0);
    assert.equal(await shortcuts.locator('[data-view]').count(),5);
    console.log('PASS single-owner username and password login, protected routes, dashboard shortcuts and no staff UI');
    assert.deepEqual(errors,[]);
    console.log('PASS real admin setup, status, product and hero edits, upload, logout, re-login and published store');
  } catch (err) {
    console.error(errors);
    throw err;
  } finally {
    await browser?.close();
    if (server.exitCode === null && server.kill()) await once(server,'exit');
    if (path.dirname(tmp) === path.resolve(os.tmpdir()) && path.basename(tmp).startsWith('mahera-ui-')) {
      fs.rmSync(tmp,{recursive:true,force:true});
    }
  }
}
run().catch(err=>{ console.error(err); process.exitCode=1; });
