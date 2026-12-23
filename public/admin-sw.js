'use strict';

function adminPage(address) {
  const url = new URL(address);
  return url.origin===self.location.origin && /^\/admin(?:\/|\.html$|$)/.test(url.pathname);
}

// No private documents or API responses are persisted for offline use.
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.mode !== 'navigate' || req.method !== 'GET') return;
  if (!adminPage(req.url)) return;
  event.respondWith(fetch(req).catch(()=>new Response(
    `<!doctype html><html lang="bn"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Mahera Admin</title><main><h1>ইন্টারনেট সংযোগ নেই</h1>
    <p>সংযোগ ফিরে এলে আবার চেষ্টা করুন।</p><a href="/admin">ড্যাশবোর্ড খুলুন</a></main></html>`,
    {status:503,headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store'}})));
});

self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('push',event=>{
  event.waitUntil((async()=>{
    const at=Date.now();
    const windows=self.clients.matchAll({type:'window',includeUncontrolled:true}).catch(()=>null);
    let shown=false;
    try {
      await self.registration.showNotification('Mahera · নতুন অর্ডার',{
        body:'অর্ডার দেখতে অ্যাডমিন প্যানেল খুলুন।',
        icon:'/assets/admin-192.png',tag:'mahera-order',renotify:true
      });
      shown=true;
    } finally {
      const admins=(await windows)?.filter(client=>adminPage(client.url));
      // One local diagnostic, overwritten on the next push. Never cache a page or API response.
      try {
        const open=admins?.length ?? null;
        const cache=await self.caches.open('mahera-push-status');
        await cache.put('/admin/last-push',new Response(JSON.stringify({at,open,shown})));
      } catch { /* Private mode may not permit storage. */ }
      // Send only a wake-up. Each signed-in admin tab fetches its own fresh summary.
      for (const client of admins || []) {
        try { client.postMessage({type:'mahera-order-push'}); }
        catch { /* The tab may already have closed. */ }
      }
    }
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async()=>{
    const target = new URL('/admin/notifications',self.location.origin).href;
    const windows = await self.clients.matchAll({type:'window'});
    const open = windows.find(client=>client.url===target);
    if (open) await open.focus();
    else await self.clients.openWindow(target);
  })());
});
