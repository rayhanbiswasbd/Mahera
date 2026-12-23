'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

async function ownerLogin(page,device,tmp,password) {
  const find = q=>page.locator(q);
  const form = find('#auth');
  const field = name=>form.locator('[name='+name+']');
  const submit = form.locator('button[type=submit]');
  const portrait = page.viewportSize();
  const shots = process.env.MAHERA_SHOTS;
  async function shot(name,locator) {
    if (!shots) return;
    assert(!await page.evaluate(()=>[...document.querySelectorAll('input[type=password],[name=key]')].some(x=>x.value)));
    await page.evaluate(()=>document.fonts.ready);
    const options = {path:path.join(shots,device+'-'+name+'.png'),scale:'css',animations:'disabled'};
    if (locator) await locator.screenshot(options);
    else await page.screenshot(options);
  }
  async function logout() {
    if (await find('#openMenu').isVisible()) await find('#openMenu').tap();
    await find('#logout').tap();
    await find('.login-card').waitFor();
  }

  await page.goto('/admin/password');
  await form.waitFor();
  if (await field('key').count()) {
    await shot('setup',form);
    await field('key').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await field('username').fill('demo.shop');
    await field('password').fill(password);
    await field('repeat').fill(password);
    await submit.tap();
    await find('#password').waitFor();
    await logout();
  }
  await find('.login-card').waitFor();
  assert.equal(await field('username').inputValue(),'');
  assert.equal(await field('password').inputValue(),'');
  assert.equal(await find('a[href*=forgot],a[href*=register],a[href*=reset]').count(),0);
  const wall = await page.request.get('/assets/owner-wall.webp');
  assert(wall.ok() && wall.headers()['content-type']==='image/webp');
  for (const [width,height] of [[320,568],[478,594],[844,390],[1440,900],[portrait.width,portrait.height]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(()=>document.fonts.ready);
    assert(await form.evaluate(root=>{
      const rect=root.getBoundingClientRect();
      return rect.left>=0 && rect.right<=innerWidth+1 &&
        document.documentElement.scrollWidth<=innerWidth+1 &&
        (innerHeight<560 || rect.top>=0 && rect.bottom<=innerHeight+1) &&
        [...root.querySelectorAll('a,button,input')].every(el=>el.scrollWidth<=el.clientWidth+1);
    }),device+' '+width+' login spacing');
    await shot('login-'+width);
  }
  const remember = find('#rememberOwner');
  const reveal = find('.login-eye');
  const requests = [];
  page.on('request',r=>{
    if (r.url().endsWith('/api/login')) requests.push(Object.keys(r.postDataJSON()).sort());
  });
  await submit.tap();
  await field('password').fill('temporary-sample');
  await reveal.focus();
  await page.keyboard.press('Space');
  assert.equal(await field('password').getAttribute('type'),'text');
  await reveal.press('Enter');
  assert.equal(await field('password').getAttribute('type'),'password');
  await submit.tap();
  assert.deepEqual(requests,[]);
  const first = device.startsWith('iPhone');
  await field('username').fill(first?'Demo.Shop':'owner@example.test');
  await remember.check();
  await field('password').fill(password);
  await field('password').press('Enter');
  await find('#app .shell').waitFor();
  assert.deepEqual(requests,[['password','username']]);
  assert(!await page.evaluate(value=>JSON.stringify(localStorage).includes(value),password));
  await logout();
  assert.equal(await field('username').inputValue(),first?'Demo.Shop':'owner@example.test');
  assert.equal(await field('password').inputValue(),'');
  assert(await remember.isChecked());
  await remember.uncheck();
  await page.goto('/admin/password');
  await form.waitFor();
  assert.equal(await field('username').inputValue(),'');
  await field('username').fill(first?'demo.shop':'store.owner');
  await field('password').fill(password);
  await submit.tap();
  const settings = find('#password');
  await settings.waitFor();
  if (first) {
    await settings.locator('[name=username]').fill('store.owner');
    await settings.locator('[name=email]').fill('owner@example.test');
    await settings.locator('[name=current]').fill(password);
    await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/password')),settings.locator('[type=submit]').tap()]);
    await find('#app:not([inert]) #password').waitFor();
    assert.equal(await settings.locator('[name=current]').inputValue(),'');
    await page.reload();
    await settings.waitFor();
  }
  assert.equal(await settings.locator('[name=username]').inputValue(),'store.owner');
  assert.equal(await settings.locator('[name=email]').inputValue(),'owner@example.test');
  await page.setViewportSize({width:1350,height:1000});
  await shot('password',settings);
  await logout();
  await field('username').fill('OWNER@example.test');
  await field('password').fill(password);
  await submit.tap();
  await find('#app .shell').waitFor();
  assert.equal(requests.length,3);
  console.log('PASS owner setup, identity update, username + email sign-in, no recovery, keyboard, opt-in storage and sizing');
}

runDevices(ownerLogin).catch(error=>{console.error(error);process.exitCode=1;});
