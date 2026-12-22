'use strict';

(() => {
  let promptEvent;
  const standalone = matchMedia('(display-mode: standalone)');
  function installed() {
    promptEvent = null;
    document.documentElement.classList.add('admin-installed');
    document.getElementById('installHelp')?.close();
  }
  if (standalone.matches || navigator.standalone) installed();
  window.addEventListener('beforeinstallprompt', event=>{
    event.preventDefault();
    promptEvent = event;
    const status = document.getElementById('installStatus');
    if (status && !document.getElementById('installReady')) {
      status.textContent = 'ব্রাউজার ইনস্টলের জন্য প্রস্তুত।';
      status.insertAdjacentHTML('afterend','<button type="button" id="installReady" class="primary" data-install>এখন ইনস্টল করুন</button>');
    }
  });
  window.addEventListener('appinstalled', installed);
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/admin-sw.js',{scope:'/admin'}).catch(()=>{
      document.documentElement.classList.add('app-worker-unavailable');
    });
  }

  function instructions() {
    const previous = document.getElementById('installHelp');
    if (previous?.open) return;
    previous?.remove();
    const dialog = document.createElement('dialog');
    dialog.id = 'installHelp';
    dialog.setAttribute('aria-labelledby','installTitle');
    const local = ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
    const iphone = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
    const ios = '<h3>iPhone বা iPad</h3><p>Safari থেকে শেয়ার মেনুতে <b>Add to Home Screen</b> বেছে নিন। <b>Open as Web App</b> দেখালে সেটি চালু করে <b>Add</b> চাপুন।</p>';
    const android = '<h3>Android</h3><p>Chrome-এর সাধারণ ট্যাবে খুলুন। তিন ডট মেনু থেকে <b>Add to Home screen → Install</b> বেছে নিন।</p>';
    const desktop = '<h3>কম্পিউটার</h3><p>Chrome বা Edge-এর অ্যাড্রেস বারে ইনস্টল আইকন থাকলে সেটি চাপুন।</p>';
    const warning = 'লাল × বা নিরাপত্তা সতর্কতা দেখলে লগইন বা ইনস্টল করবেন না। ঠিকানার পাশে সাইটের নিরাপত্তা যাচাই করুন।';
    const hint = local || !window.isSecureContext ? 'ফোনে ইনস্টল করতে সাইটের নিরাপদ HTTPS ঠিকানায় /admin খুলুন।'
      : document.documentElement.classList.contains('app-worker-unavailable') ? 'অ্যাপের ফাইল চালু হয়নি। সংযোগ দেখে পেজ রিফ্রেশ করুন।'
      : iphone ? 'হোম স্ক্রিনে যোগ করে অ্যাপের আইকন থেকে খুলুন।'
      : 'ব্রাউজার এখনো ইনস্টল অপশন দেয়নি। আগে ইনস্টল করা থাকলে অ্যাপের আইকন থেকে খুলুন।';
    dialog.innerHTML = `<div class="stack">
      <div class="row between"><h2 id="installTitle">Mahera Admin</h2><button type="button" class="icon" aria-label="বন্ধ করুন" autofocus>×</button></div>
      <div id="installStatus" class="install-hint" role="status">${hint}</div>
      ${iphone ? ios : /Android/.test(navigator.userAgent) ? android : desktop}
      <details><summary>ইনস্টল হচ্ছে না?</summary>
        <p>${warning}</p>
        <p>নিরাপদ সাইটে ব্রাউজার আপডেট করে সাধারণ ট্যাবে আবার খুলুন। শর্টকাট তৈরি করলে শুধু ব্রাউজারে পেজ খুলবে।</p>
        ${location.hostname.endsWith('.trycloudflare.com')?'<p>এটি সাময়িক লিংক। স্থায়ী ব্যবহারের জন্য দোকানের নিজস্ব HTTPS ঠিকানা লাগবে।</p>':''}
      </details>
      <small>অর্ডার দেখতে ইন্টারনেট ও লগইন লাগবে।</small>
    </div>`;
    dialog.querySelector('button').onclick = ()=>dialog.close();
    dialog.onclose = ()=>dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }
  document.addEventListener('click',async event=>{
    if (!event.target.closest('[data-install]')) return;
    if (!promptEvent) return instructions();
    const request = promptEvent;
    document.getElementById('installHelp')?.close();
    promptEvent = null;
    try {
      await request.prompt();
      await request.userChoice;
    } catch { instructions(); }
  });
})();
