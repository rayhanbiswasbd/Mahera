'use strict';

const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices,fillOwner} = require('./mobile.cjs');

async function worker() {
  const events={},shown=[],opened=[],receipts=[];
  const self={
    location:{origin:'https://fixture.invalid'},
    addEventListener:(event,cb)=>{events[event]=cb;},
    caches:{open:async()=>({put:async(url,r)=>receipts.push(await r.json())})},
    registration:{showNotification:async (...args)=>{shown.push(args);}},
    clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}
  };
  vm.runInNewContext(fs.readFileSync('public/admin-sw.js','utf8'),{self,URL,Response});
  let pending,closed=false;
  const waitUntil=p=>{pending=p;};
  events.push({waitUntil,data:{text:()=>'PRIVATE'}});
  await pending;
  assert.equal(shown.length,1);
  assert.ok(shown[0][1].renotify && shown[0][1].tag);
  assert.equal(receipts.length,1);
  assert.ok(receipts[0].shown && receipts[0].open===0 && receipts[0].at>0);
  assert.deepEqual(Object.keys(receipts[0]).sort(),['at','open','shown']);
  assert.ok(shown[0][0].includes('নতুন অর্ডার') && !shown[0][1].body.includes('ওয়েব'));
  assert.ok(!JSON.stringify(shown).includes('PRIVATE'));
  const messages=[];
  self.clients.matchAll=async()=>['/admin','/admin.html','/admin/orders','/admin-fake','/'].map(path=>({
    url:self.location.origin+path,
    postMessage:message=>{
      if (path==='/admin.html') throw new Error('tab closed');
      messages.push([path,JSON.stringify(message)]);
    }
  }));
  events.push({waitUntil});
  await pending;
  assert.equal(receipts[1].open,3);
  const wake = JSON.stringify({type:'mahera-order-push'});
  assert.deepEqual(messages,[['/admin',wake],['/admin/orders',wake]]);
  assert.equal(shown.length,2,'One OS notification per push regardless of tab count');
  self.registration.showNotification=async()=>{throw new Error('Permission off');};
  events.push({waitUntil});
  await assert.rejects(pending,/Permission off/);
  assert.equal(receipts[2].shown,false);
  events.notificationclick({waitUntil,notification:{close:()=>{closed=true;}}});
  await pending;
  assert.ok(closed);
  assert.deepEqual(opened,['https://fixture.invalid/admin/notifications']);
  console.log('PASS simulated service worker push and private click destination');
}

async function push(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const shots = async name=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
    if (process.env.MAHERA_SHOTS) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-push-'+name+'.png'),scale:'css'
    });
  };
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'standalone',{value:/iPhone/.test(navigator.userAgent),configurable:true});
    let gesture=false;
    window.addEventListener('click',e=>{
      if (!e.target.closest('#pushToggle')) return;
      gesture=true;
      setTimeout(()=>{gesture=false;},0);
    },true);
    let permission=sessionStorage.getItem('permission') || 'default';
    const originalFetch=window.fetch;
    window.fetch=(...args)=>{gesture=false;return originalFetch(...args);};
    const api={
      get permission(){return permission;},
      requestPermission:async()=>{
        if (!navigator.userActivation?.isActive && navigator.userActivation) throw new Error('Needs a gesture');
        sessionStorage.setItem('permission','granted');
        return permission='granted';
      }
    };
    const sub={endpoint:'https://fcm.googleapis.com/fcm/send/fixture',unsubscribe:async()=>{
      sessionStorage.removeItem('subscribed');
      return true;
    }};
    const reg={active:true,pushManager:{
      getSubscription:async()=>sessionStorage.getItem('subscribed') ? sub : null,
      subscribe:async options=>{
        if (!gesture) throw new Error('subscribe must start synchronously during the activation gesture');
        permission='granted';
        sessionStorage.setItem('permission',permission);
        if (options.userVisibleOnly!==true || options.applicationServerKey.length!==65 ||
            options.applicationServerKey[0]!==4) throw new Error('Invalid PushManager options');
        sessionStorage.setItem('subscribed','yes');
        return sub;
      }
    }};
    Object.defineProperty(window,'Notification',{value:api,configurable:true});
    Object.defineProperty(window,'PushManager',{value:function(){},configurable:true});
    Object.defineProperty(navigator,'serviceWorker',{value:Object.assign(new EventTarget(),{
      getRegistration:async()=>reg, register:async()=>reg
    }),configurable:true});
  });
  await page.goto('/admin/notifications');
  await fillOwner(page,tmp,password);
  await find('#auth button[type=submit]').tap();
  await find('#pushToggle:enabled').waitFor();
  assert.equal(await page.evaluate(()=>Notification.permission),'default');
  assert.equal(fs.existsSync(path.join(tmp,'webpush.pem')),device==='Pixel 7');
  await shots('off');
  await find('#pushToggle').press('Enter');
  if (device==='iPhone 13') {
    await find('#pushHint').filter({hasText:'সেটআপ হয়েছে'}).waitFor();
    assert.equal(await page.evaluate(()=>Notification.permission),'default');
    await find('#pushToggle').tap();
  }
  const on = '#pushToggle[aria-pressed="true"]:enabled';
  const off = '#pushToggle[aria-pressed="false"]:enabled';
  await find(on).waitFor();
  assert.ok(await find('#alertDesktop').isDisabled());
  assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('fcm.googleapis.com')),false);
  await page.reload();
  await find(on).waitFor();
  await shots('on');
  // The router captures the server send without contacting a push provider. Deliver
  // the worker's generic event to the open page before its 30-second fallback poll.
  await find('#alertUnread').filter({hasNotText:'…'}).waitFor();
  const catalog=await (await page.request.get('/api/site')).json();
  const product=catalog.site.products[0],variant=product.variants[0];
  const data={requestId:require('node:crypto').randomBytes(16).toString('hex'),
    revision:catalog.revision,slug:product.slug,variant:0,quantity:1,
    size:variant.needsSize ? product.sizes[0] : '',zone:'inside',
    total:variant.price+catalog.site.insideFee,name:'Sample',phone:'01700000937',address:'Test only'};
  const order=await page.request.post('/api/order',{data});
  assert.ok(order.ok());
  const receipt=await order.json();
  const repeated=await page.request.post('/api/order',{data});
  assert.deepEqual(await repeated.json(),receipt);
  assert.equal(fs.readFileSync(path.join(tmp,'push-results'),'utf8').trim().split(/\r?\n/).length,device==='Pixel 7'?2:1);
  await page.evaluate(async()=>{
    const cache=await caches.open('mahera-push-status');
    await cache.put('/admin/last-push',new Response(JSON.stringify({at:Date.now(),open:1,shown:true})));
    // A burst while refresh is pending must not lose the latest order.
    for (let i=0;i<2;i++) navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{
      origin:location.origin,data:{type:'mahera-order-push'}
    }));
  });
  await find('#alertList .alert-item').filter({hasText:receipt.id}).waitFor({timeout:5000});
  await find('#pushReceipt').filter({hasText:'সর্বশেষ পুশ'}).waitFor({timeout:5000});
  assert.equal(await find('#alertList .alert-item').filter({hasText:receipt.id}).count(),1);
  assert.equal(await find('#alertUnread').textContent(),await find('#alertBell [data-alert-count]').textContent());
  await shots('received');
  console.log('PASS one automatic push on checkout and replay, worker wakes bell, inbox and diagnostic before poll');
  await find('#pushToggle').tap();
  await find(off).waitFor();
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('subscribed')),null);
  assert.ok(await find('#alertDesktop').isEnabled());
  await find('#pushToggle').tap();
  await find(on).waitFor();
  await page.evaluate(async()=>{
    const {publicKey} = await api('admin/push',{action:'prepare'});
    await api('admin/push',{action:'enable',publicKey,endpoint:'https://web.push.apple.com/test-only'});
  });
  await page.reload();
  await find('#pushClear:visible:enabled').waitFor();
  await shots('multiple');
  page.once('dialog',dialog=>dialog.dismiss());
  await find('#pushClear').tap();
  assert.ok(await find(on).isVisible());
  page.once('dialog',dialog=>dialog.accept());
  await find('#pushClear').tap();
  await find(off).waitFor();
  assert.ok(await find('#pushClear').isHidden());
  assert.equal(await page.evaluate(async()=>(await api('admin/push',{action:'status'})).count),0);
  await page.evaluate(()=>sessionStorage.setItem('permission','denied'));
  await page.reload();
  await find('#pushHint').filter({hasText:'অনুমতি'}).waitFor();
  await find('#pushToggle[aria-pressed="false"]:disabled').waitFor();
  assert.ok((await find('#pushHint').textContent()).includes('অনুমতি'));
  await page.evaluate(()=>sessionStorage.removeItem('permission'));
  await page.setViewportSize({width:1280,height:850});
  await page.reload();
  await find(off).waitFor();
  await shots('desktop');
  console.log('PASS',device,'simulated permission, VAPID public key, reload, disable, revoke-all confirmation, denial and layouts');
}
worker().then(()=>runDevices(push)).catch(error=>{console.error(error);process.exitCode=1;});
