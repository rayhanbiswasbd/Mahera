'use strict';

// A new account gets a fresh baseline. Existing orders light up the bell silently.
let alertState = null;
function syncAlerts(actor) {
  if (alertState?.actor !== actor) {
    alertState?.audio?.close().catch(()=>{});
    alertState = actor ? {actor, page:null, summary:null, audio:null, polling:false} : null;
    if (actor) {
      const state = alertState;
      state.desktop = 'Notification' in window && Notification.permission==='granted' &&
        alertSetting(state,'desktop')==='on';
      if (!document.getElementById('alerts')) pollAlerts();
    }
  }
  if (alertState) {
    alertState.page = null;
    if (alertState.summary) updateBell(alertState.summary.unread);
  }
}

function updateBell(unread) {
  for (const badge of document.querySelectorAll('[data-alert-count]')) {
    badge.textContent = bn(unread);
    badge.hidden = unread===0;
    badge.closest('a,button')?.setAttribute('aria-label','নোটিফিকেশন, না পড়া '+bn(unread)+'টি');
  }
}

// Only device preferences and sequence numbers go into local storage.
function alertSetting(state,key,value) {
  const name = 'mahera.alerts.'+state.actor+'.'+key;
  try {
    if (value!==undefined) localStorage.setItem(name,value);
    return localStorage.getItem(name);
  } catch { return null; }
}

function alertChime(audio) {
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  const now = audio.currentTime;
  tone.frequency.setValueAtTime(660,now);
  tone.frequency.setValueAtTime(880,now+.13);
  volume.gain.setValueAtTime(0,now);
  volume.gain.linearRampToValueAtTime(.09,now+.025);
  volume.gain.exponentialRampToValueAtTime(.0001,now+.5);
  tone.connect(volume).connect(audio.destination);
  tone.start(now);
  tone.stop(now+.5);
}

async function showOrderAlert(state) {
  const target = '/admin/notifications';
  const title = 'Mahera · নতুন অর্ডার';
  const options = {body:'অর্ডার দেখতে অ্যাডমিন প্যানেল খুলুন।',tag:'mahera-order',silent:true,data:{url:target}};
  const registration = await navigator.serviceWorker?.getRegistration(target);
  if (alertState!==state || !state.desktop || Notification.permission!=='granted') return;
  if (registration?.active && registration.showNotification) {
    await registration.showNotification(title,options);
  } else {
    const message = new Notification(title,options);
    message.onclick = () => {
      window.focus();
      if (alertState===state) navigate('notifications');
      message.close();
    };
  }
}

function updateAlerts(state,data) {
  const previous = state.summary;
  state.summary = {latest:data.latest,unread:data.unread};
  updateBell(data.unread);
  if (!previous || data.latest<=previous.latest || !data.unread) return;
  if (!document.hidden && notice.hidden) notify('নতুন অর্ডার এসেছে।');
  // Avoid ringing several open admin tabs for the same arrival.
  const signal = async () => {
    if (alertState!==state) return;
    if (state.audio?.state==='running' && Number(alertSetting(state,'chime'))<data.latest) {
      alertSetting(state,'chime',data.latest);
      alertChime(state.audio);
    }
    if (state.desktop && !state.push && !pushDeviceId() && Number(alertSetting(state,'shown'))<data.latest) {
      await showOrderAlert(state);
      alertSetting(state,'shown',data.latest);
    }
  };
  const work = navigator.locks ? navigator.locks.request('mahera-orders',signal) : signal();
  work.catch(()=>{ if (alertState===state && !document.hidden) notify('ব্রাউজারের নোটিফিকেশন সেটিংস দেখুন।',true); });
}

async function pollAlerts() {
  const state = alertState;
  if (!state || state.polling || (document.hidden && !state.desktop && !state.audio)) return;
  const previous = state.summary;
  state.polling = true;
  try {
    const data = await api('admin/alerts?summary=1',undefined,true);
    if (state!==alertState || state.summary!==previous) return;
    updateAlerts(state,data);
    if (previous && (previous.latest!==data.latest || previous.unread!==data.unread)) state.page?.changed();
  } catch { /* A later poll can retry without touching a draft or extending login. */ }
  finally { state.polling = false; }
}
setInterval(pollAlerts,30000);
document.addEventListener('visibilitychange',()=>{ if (!document.hidden) pollAlerts(); });

function mountAlerts(container) {
  const state = alertState;
  if (!state) return;
  const find = s => container.querySelector(s);
  const supported = window.isSecureContext && 'Notification' in window;
  let current, loading = false;
  container.innerHTML = `
    <section class="box alert-options">
      <div class="grow"><h2>নতুন অর্ডারের খবর</h2>
        <p class="muted">অ্যাডমিন খোলা থাকলে প্রতি ৩০ সেকেন্ডে নতুন অর্ডার দেখা হয়।</p></div>
      <div class="row">
        <button type="button" id="alertSound" aria-pressed="false"></button>
        <button type="button" id="alertDesktop" aria-pressed="false"></button>
      </div>
      <small id="alertHint" role="status"></small>
    </section>
    <section class="box alert-options" id="pushPanel"></section>
    <section class="box" id="alertCampaigns" hidden>
      <div class="row between"><h2>বিজ্ঞাপনের সতর্কতা</h2>
        <button type="button" data-view="campaigns">ক্যাম্পেইন রিপোর্ট ${icon('right')}</button></div>
      <div id="alertCampaignRows"></div>
    </section>
    <section class="box alert-panel">
      <div class="row between">
        <h2>না পড়া <span id="alertUnread" aria-live="polite">…</span></h2>
        <div class="row">
          <button type="button" id="alertReadAll" disabled>সব পড়েছি</button>
          <button type="button" id="alertRefresh" class="icon" aria-label="রিফ্রেশ করুন">${icon('refresh')}</button>
        </div>
      </div>
      <p class="error" role="alert" hidden></p>
      <button type="button" id="alertChanged" hidden>নতুন তালিকা দেখুন</button>
      <div id="alertList" tabindex="-1"><p role="status">অর্ডার খোঁজা হচ্ছে…</p></div>
      <div id="alertPager" class="row between" hidden>
        <button type="button" id="alertPrevious">আগের</button><small></small>
        <button type="button" id="alertNext">পরের</button>
      </div>
    </section>`;

  function preferences(message='') {
    const sound = find('#alertSound'), desktop = find('#alertDesktop');
    sound.disabled = !window.AudioContext;
    sound.setAttribute('aria-pressed',String(!!state.audio));
    sound.textContent = 'শব্দ '+(state.audio?'চালু':'বন্ধ');
    desktop.disabled = !supported || !!state.push;
    desktop.setAttribute('aria-pressed',String(state.desktop));
    desktop.textContent = 'ব্রাউজার বার্তা '+(state.desktop?'চালু':'বন্ধ');
    find('#alertHint').textContent = message || (state.push?'পুশ চালু থাকলে আলাদা ব্রাউজার বার্তা বন্ধ থাকে।':!supported?'এই ব্রাউজার বা সংযোগে বার্তা চালু করা যাচ্ছে না।':
      'শব্দ শুধু এই ট্যাবে চালু থাকবে। ব্রাউজার বার্তায় ক্রেতার তথ্য দেখানো হয় না।');
  }

  async function toggleSound() {
    if (state.audio) {
      state.audio.close().catch(()=>{});
      state.audio = null;
      return preferences();
    }
    let audio;
    try {
      audio = new AudioContext();
      await audio.resume();
      if (state!==alertState) return audio.close();
      state.audio = audio;
      alertChime(audio);
      preferences();
    } catch {
      audio?.close().catch(()=>{});
      state.audio = null;
      preferences('শব্দ চালু হয়নি। ব্রাউজারে অডিও চালানোর অনুমতি দেখুন।');
    }
  }

  async function toggleDesktop() {
    const button = find('#alertDesktop');
    button.disabled = true;
    try {
      const granted = !state.desktop && await Notification.requestPermission()==='granted';
      if (state!==alertState) return;
      state.desktop = granted;
      alertSetting(state,'desktop',granted?'on':'off');
      preferences(Notification.permission!=='granted'?'বার্তা চালু করতে ব্রাউজারে নোটিফিকেশনের অনুমতি দিন।':'');
    } catch { preferences('ব্রাউজারে বার্তার অনুমতি পাওয়া যায়নি।'); }
  }

  function render(data) {
    current = data;
    const campaigns=data.adWarnings || [];
    find('#alertCampaigns').hidden=!campaigns.length;
    find('#alertCampaignRows').innerHTML=campaigns.map(a=>
      `<h3>${esc(a.name)} · ${esc(a.id)}</h3>${campaignAlertSummary(a.watch,a.currency)}`).join('');
    find('#alertUnread').textContent = bn(data.unread);
    find('#alertReadAll').disabled = !data.unread;
    find('#alertChanged').hidden = true;
    find('#alertList').innerHTML = data.orders.map(row=>{
      const date = new Date(row.createdAt).toLocaleString('bn-BD',{
        timeZone:'Asia/Dhaka',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'
      });
      return `<article class="alert-item${row.seen?'':' unread'}">
        <div class="alert-product">
          <h3>${esc(row.product)}</h3>
          <small>${esc(row.id)} · <time datetime="${esc(row.createdAt)}">${esc(date)}</time></small>
        </div>
        <span class="order-state state-${esc(row.status)}">${esc(statuses[row.status])}</span>
        <div class="row">
          ${row.seen ? '<small>পড়া হয়েছে</small>' :
            `<button type="button" data-alert-seen="${esc(row.id)}" aria-label="${esc(row.id)} পড়েছি">পড়েছি</button>`}
          <button type="button" data-orders="" data-order-id="${esc(row.id)}"
            aria-label="অর্ডার ${esc(row.id)} দেখুন">দেখুন ${icon('right')}</button>
        </div>
      </article>`;
    }).join('') || '<p class="muted">এখনও কোনো অর্ডার আসেনি।</p>';
    const pages = Math.ceil(data.total/data.pageSize);
    find('#alertPager').hidden = pages<=1;
    find('#alertPrevious').disabled = data.page===1;
    find('#alertNext').disabled = data.page>=pages;
    find('#alertPager small').textContent = bn(data.page)+' / '+bn(pages);
  }

  async function load(page=1,mark=null,background=false) {
    if (loading) return;
    const error = find('.error');
    loading = true;
    error.hidden = true;
    container.setAttribute('aria-busy','true');
    try {
      if (mark) await api('admin/alerts',mark);
      const data = await api('admin/alerts?page='+page,undefined,background);
      if (state!==alertState || !container.isConnected) return;
      updateAlerts(state,data);
      if (background && find('#alertList').contains(document.activeElement)) {
        find('#alertChanged').hidden = false;
        return;
      }
      render(data);
      if (mark?.id) find('#alertList').focus({preventScroll:true});
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
      if (!current) find('#alertList').replaceChildren();
    } finally {
      loading = false;
      container.setAttribute('aria-busy','false');
    }
  }

  state.page = {changed() {
    if (!container.isConnected || loading) return;
    if (current?.page===1 && !find('#alertList').contains(document.activeElement)) load(1,null,true);
    else find('#alertChanged').hidden = false;
  }};
  container.addEventListener('click',event=>{
    const button = event.target.closest('button');
    if (!button || state!==alertState) return;
    if (button.id==='alertSound') toggleSound();
    if (button.id==='alertDesktop') toggleDesktop();
    if (button.id==='alertRefresh' || button.id==='alertChanged') load();
    if (button.id==='alertReadAll') load(current.page,{through:current.latest});
    if (button.dataset.alertSeen) load(current.page,{id:button.dataset.alertSeen});
    if (button.id==='alertNext') load(current.page+1);
    if (button.id==='alertPrevious') load(current.page-1);
  });
  preferences();
  mountPush(find('#pushPanel'),state,preferences);
  load();
}
