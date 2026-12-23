'use strict';

// A local handle is enough to revoke on logout. Subscription URLs stay out of localStorage.
function pushDeviceId() {
  try { return localStorage.getItem('mahera.push.device') || ''; }
  catch { return ''; }
}
function clearLocalPush() {
  try { localStorage.removeItem('mahera.push.device'); } catch {}
}

function mountPush(panel,state,preferences) {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  const homeRequired = ios && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;
  const supported = window.isSecureContext && 'Notification' in window &&
    'serviceWorker' in navigator && !homeRequired;
  panel.innerHTML = `
    <div class="grow">
      <h2>পুশ নোটিফিকেশন <span id="pushCount"></span></h2>
      <p class="muted">নতুন ওয়েব ও ম্যানুয়াল অর্ডারে স্বয়ংক্রিয় পুশ পাবেন। অ্যাডমিন বন্ধ থাকলেও পুশ আসবে। ক্রেতার তথ্য দেখানো হবে না।</p>
    </div>
    <div class="row">
      <button type="button" id="pushToggle" disabled>পুশ চালু করুন</button>
      <button type="button" id="pushClear" hidden>সব ডিভাইসে বন্ধ করুন</button>
    </div>
    <small id="pushHint" role="status">সংযোগ দেখা হচ্ছে…</small>
    <small id="pushReceipt" hidden></small>`;
  const find = s => panel.querySelector(s);
  const toggle = find('#pushToggle'), clear = find('#pushClear'), hint = find('#pushHint');
  const active = () => panel.isConnected && alertState===state;
  const send = (action,data={}) => api('admin/push',{action,...data},action==='status');
  let registration, subscription, current, key, publicKey, busy=false;
  const platform = ios ? 'iPhone / iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'কম্পিউটার';
  function saveKey(value) {
    if (!value) return;
    publicKey = value;
    const binary = atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4));
    key = Uint8Array.from(binary,c=>c.charCodeAt(0));
  }
  async function worker() {
    const reg = await navigator.serviceWorker.getRegistration('/admin');
    if (reg?.active) return reg;
    return Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>setTimeout(()=>resolve(null),5000))]);
  }

  // Only this browser stores the last display result, never the order or subscription.
  async function lastReceipt() {
    if (!window.caches) return;
    const receipt = find('#pushReceipt');
    const response = await caches.match('/admin/last-push',{cacheName:'mahera-push-status'});
    if (!response || !active()) return;
    const {at,open,shown} = await response.json();
    const time = new Date(at).toLocaleString('bn-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',
      hour:'numeric',minute:'numeric',second:'numeric'});
    receipt.textContent = 'সর্বশেষ পুশ · '+time+' · '+(open===0 ? 'অ্যাডমিন বন্ধ ছিল' : open===null ? 'অ্যাপের অবস্থা অজানা' : 'অ্যাডমিন খোলা ছিল')+
      (shown ? ' · ব্রাউজার বার্তা দেখানোর অনুরোধ নিয়েছে।' : ' · বার্তা দেখাতে পারেনি। ফোনে অনুমতি দেখুন।');
    receipt.hidden = false;
  }
  lastReceipt().catch(()=>{});
  const refreshReceipt = ()=>{ if (active() && !document.hidden) lastReceipt().catch(()=>{}); };
  state.pushWatcher?.abort();
  state.pushWatcher=new AbortController();
  document.addEventListener('visibilitychange',refreshReceipt,{signal:state.pushWatcher.signal});

  function render(message='') {
    const enabled=!!current?.enabled;
    const unavailable=!!registration?.active && !registration.pushManager;
    const denied = supported && Notification.permission==='denied';
    find('#pushCount').textContent = current ? bn(current.count)+'টি ডিভাইস' : '';
    clear.hidden = !current?.count || (enabled && current.count===1);
    clear.disabled = busy;
    toggle.disabled = busy || (!enabled && (!supported || denied || unavailable));
    toggle.setAttribute('aria-pressed',String(enabled));
    toggle.classList.toggle('primary',!enabled && !toggle.disabled);
    toggle.textContent = enabled ? 'এই ডিভাইসে বন্ধ করুন' :
      (!key && supported && !denied && current ? 'পুশ সেটআপ করুন' : 'পুশ চালু করুন');
    hint.textContent = message || (homeRequired ? 'Safari থেকে শেয়ার → Add to Home Screen বেছে নিন। এরপর হোম স্ক্রিনের আইকন থেকে খুলে পুশ চালু করুন।'
      : !supported || unavailable ? 'HTTPS ঠিকানায় পুশ সমর্থিত ব্রাউজার খুলুন।'
      : denied ? 'ব্রাউজারের সেটিংসে নোটিফিকেশনের অনুমতি দিন।'
      : enabled ? platform+' · এই ডিভাইসে পুশ চালু আছে। লগআউট করলে এখানে বন্ধ হবে।'
      : !key ? 'প্রথমে পুশ সেটআপ করুন। তারপর পুশ চালু করে অনুমতি দিন।'
      : platform+' · পুশ চালু করে নোটিফিকেশনের অনুমতি দিন।');
  }
  function remember(result) {
    current = result;
    saveKey(result.publicKey);
    if (result.enabled) {
      try { localStorage.setItem('mahera.push.device',result.device); } catch {}
      state.desktop = false;
      alertSetting(state,'desktop','off');
    } else clearLocalPush();
    state.push = result.enabled;
    preferences();
  }
  async function change(action) {
    if (busy || !active()) return;
    busy = true;
    render('সংযোগ দেখা হচ্ছে…');
    let message='';
    try {
      if (action==='enable') {
        // WebKit needs subscribe() on the tap itself. Do key/worker setup on an
        // earlier turn and let subscribe() request permission in the browser.
        if (!key || !registration?.active) {
          const [prepared,reg] = await Promise.all([send('prepare'),worker()]);
          if (!active()) return;
          saveKey(prepared.publicKey);
          registration=reg;
          if (!reg?.active) throw new Error('অ্যাপটি রিফ্রেশ করে আবার চেষ্টা করুন।');
          if (!reg.pushManager) throw new Error('এই ব্রাউজারে ওয়েব পুশ সমর্থিত নয়।');
          subscription=await reg.pushManager.getSubscription();
          message='সেটআপ হয়েছে। এখন পুশ চালু করুন চাপুন।';
          return;
        }
        if (!registration.pushManager) throw new Error('এই ব্রাউজারে ওয়েব পুশ সমর্থিত নয়।');
        const old = subscription?.options?.applicationServerKey;
        if (old && (old.byteLength!==key.length || new Uint8Array(old).some((b,i)=>b!==key[i]))) {
          if (!await subscription.unsubscribe()) throw new Error('পুরোনো সংযোগ সরাতে ব্রাউজারের অনুমতি পরীক্ষা করুন।');
          subscription = null;
          message='কী বদলেছে। আবার পুশ চালু করুন চাপুন।';
          return;
        }
        if (!subscription || Notification.permission!=='granted') {
          subscription = await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        }
        if (!active()) return;
        const result = await send('enable',{endpoint:subscription.endpoint,publicKey});
        if (state===alertState) remember(result);
      } else if (action==='status') {
        if (supported) {
          registration = await worker().catch(()=>null);
          subscription = await registration?.pushManager?.getSubscription().catch(()=>null);
        }
        const device = pushDeviceId();
        const result = await send(action,subscription ? {endpoint:subscription.endpoint} : {device});
        if (!active()) return;
        if (result.enabled && supported && !result.publicKey) {
          message='সার্ভারের পুশ কী পাওয়া যায়নি। ব্যাকআপ ও সার্ভারের সেটিংস যাচাই করুন।';
        } else if (result.enabled && supported && !registration?.active) {
          message='পুশ সেবা চালু হয়নি। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।';
        } else if (result.enabled && supported && !subscription && Notification.permission==='granted') {
          message='ব্রাউজারের সংযোগ আর নেই। এই ডিভাইসে পুশ বন্ধ করে আবার চালু করুন।';
        } else if (result.enabled && supported && Notification.permission!=='granted') {
          message='ব্রাউজারে নোটিফিকেশনের অনুমতি নেই। সেটিংসে অনুমতি দিয়ে আবার পুশ চালু করুন।';
        }
        remember(result);
      } else {
        const result = await send(action,{device:current.device || ''});
        if (state!==alertState) return;
        remember(result);
        if (subscription) await subscription.unsubscribe().catch(()=>false);
        subscription = null;
        message = action==='clear' ? 'সব ডিভাইসে পুশ বন্ধ হয়েছে।' : 'এই ডিভাইসে পুশ বন্ধ হয়েছে।';
      }
    } catch (error) {
      if (error.name==='NotAllowedError') message='অনুমতি পাওয়া যায়নি। ফোন ও ব্রাউজারের নোটিফিকেশন সেটিংস দেখুন।';
      else if (error.name==='InvalidStateError') message='আগের পুশ সংযোগটি মেলেনি। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।';
      else message=error instanceof DOMException ? 'পুশ সেবায় সংযোগ হয়নি। ইন্টারনেট পরীক্ষা করে আবার চেষ্টা করুন।' : error.message;
    } finally {
      busy=false;
      if (active()) render(message);
    }
  }
  toggle.onclick=()=>change(current?.enabled?'disable':'enable');
  clear.onclick=()=>{ if (confirm('সব ডিভাইসে পুশ নোটিফিকেশন বন্ধ করবেন?')) change('clear'); };
  change('status');
  return refreshReceipt;
}
