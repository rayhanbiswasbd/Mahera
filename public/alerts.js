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

function updateAlerts(state,data,fromPush=false) {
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
    if (!fromPush && state.desktop && !state.push && !pushDeviceId() && Number(alertSetting(state,'shown'))<data.latest) {
      await showOrderAlert(state);
      alertSetting(state,'shown',data.latest);
    }
  };
  const work = navigator.locks ? navigator.locks.request('mahera-orders',signal) : signal();
  work.catch(()=>{ if (alertState===state && !document.hidden) notify('ব্রাউজারের নোটিফিকেশন সেটিংস দেখুন।',true); });
}

async function pollAlerts(fromPush=false) {
  const state = alertState;
  if (!state || (document.hidden && !state.desktop && !state.audio)) return;
  if (state.polling) {
    if (fromPush) state.pushPending=true;
    return;
  }
  const previous = state.summary;
  state.polling = true;
  try {
    const data = await api('admin/alerts?summary=1',undefined,true);
    if (state!==alertState) return;
    if (state.summary!==previous) {
      if (fromPush) state.pushPending=true;
      return;
    }
    updateAlerts(state,data,fromPush);
    if (!document.hidden) state.page?.refreshTelegram();
    if (previous ? previous.latest!==data.latest || previous.unread!==data.unread : fromPush) {
      state.page?.changed();
    }
  } catch { /* A later poll can retry without touching a draft or extending login. */ }
  finally {
    state.polling = false;
    if (state===alertState && state.pushPending) {
      state.pushPending=false;
      pollAlerts(true);
    }
  }
}
navigator.serviceWorker?.addEventListener?.('message',event=>{
  if (!alertState || event.origin!==location.origin || event.data?.type!=='mahera-order-push') return;
  alertState.page?.refreshReceipt();
  pollAlerts(true);
});
setInterval(pollAlerts,30000);
document.addEventListener('visibilitychange',()=>{ if (!document.hidden) pollAlerts(); });

// Only a code received in the selected chat can enable sending customer details.
function mountTelegram(panel,state) {
  const find = id => panel.querySelector('#telegram'+id);
  const active = () => panel.isConnected && state===alertState;
  let settings, busy=false;
  panel.innerHTML = `
    <div class="grow">
      <h2 id="telegramTitle">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#168ac3"/>
          <path fill="white" d="M4.7 11.3 18.5 6c.7-.3 1 .1.9.8l-2.2 10.7c-.2.8-.6 1-1.3.5l-5.2-3.9c-.4-.3-.4-.5 0-.9L16 8.8c.2-.2 0-.4-.3-.2l-7.3 4.6-3.7-1.1c-.6-.2-.6-.6 0-.8Z"/></svg>
        টেলিগ্রাম বট <span id="telegramState">দেখছি…</span>
      </h2>
      <p class="muted">ওয়েব ও ম্যানুয়াল অর্ডারের খবর পাবেন টেলিগ্রামে, অ্যাডমিন বন্ধ থাকলেও।</p>
      <small id="telegramLast" hidden></small>
    </div>
    <button id="telegramEdit" type="button" class="primary" aria-controls="telegramSetup" aria-expanded="false" hidden>বট সেটআপ করুন</button>
    <button id="telegramRetry" type="button" hidden>আবার চেষ্টা করুন</button>
    <div class="row" id="telegramActions" hidden>
      <button type="button" id="telegramTest">টেস্ট পাঠান</button>
      <button type="button" id="telegramToggle"></button>
      <button type="button" id="telegramRemove">সংযোগ মুছুন</button>
    </div>
    <div id="telegramSetup" hidden>
      <form id="telegramPrepare" method="post" autocomplete="off">
        <p class="small">টেলিগ্রামে <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">@BotFather</a> খুলে <b>/newbot</b> দিয়ে বট তৈরি করুন। নিজের বটে <b>Start</b> চাপুন বা <b>/start</b> পাঠান। ১০ মিনিটের মধ্যে নিচে টোকেন দিয়ে কোড পাঠান।</p>
        <div class="telegram-fields">
          <label class="col">Bot Token<input id="telegramToken" type="password" required autocomplete="off" spellcheck="false" placeholder="@BotFather থেকে পাওয়া টোকেন"></label>
          <label class="col"><span>Chat ID <small>ঐচ্ছিক</small></span><input id="telegramChat" type="text" dir="ltr" spellcheck="false" placeholder="স্বয়ংক্রিয়ভাবে খুঁজুন" aria-describedby="telegramChatHelp"></label>
          <button class="primary" id="telegramSend" type="submit">কোড পাঠান</button>
        </div>
        <small id="telegramChatHelp">নিজের চ্যাটের জন্য Chat ID খালি রাখুন। একাধিক চ্যাট থাকলে বা গ্রুপে পাঠাতে চাইলে তার সংখ্যার আইডি দিন। ঋণচিহ্ন থাকলে সেটিও দিন।</small>
      </form>
      <form id="telegramConfirm" method="post" hidden>
        <p class="small">বটের পাঠানো ৬ সংখ্যার কোড দিন। কোডটি ১০ মিনিট চলবে। সর্বোচ্চ ৫ বার চেষ্টা করতে পারবেন।</p>
        <div class="row">
          <label class="col">যাচাই কোড<input id="telegramCode" type="text" required dir="ltr" inputmode="numeric" pattern="[0-9০-৯]{6}" maxlength="6" autocomplete="one-time-code" placeholder="000000"></label>
          <button class="primary" id="telegramVerify" type="submit">যাচাই করে চালু করুন</button>
          <button type="button" id="telegramBack">টোকেন বা চ্যাট বদলান</button>
        </div>
      </form>
      <p class="small" id="telegramPrivacy">চালু করলে এই চ্যাটের সবাই ক্রেতার নাম, ফোন, ঠিকানা, পণ্য ও বিল দেখতে পাবেন। শুধু বিশ্বস্ত চ্যাট ব্যবহার করুন।</p>
    </div>
    <small id="telegramHint" role="status" aria-live="polite"></small>`;

  function feedback(message='',error=false) {
    find('Hint').textContent = message;
    find('Hint').classList.toggle('telegram-failed',error);
  }
  function setup(step) {
    const open = !!step;
    find('Prepare').reset();
    find('Confirm').reset();
    find('Setup').hidden = !open;
    find('Prepare').hidden = step!=='prepare';
    find('Confirm').hidden = step!=='verify';
    find('Edit').setAttribute('aria-expanded',String(open));
    find('Edit').textContent = open ? 'বাতিল করুন' : 'বট সেটআপ করুন';
    find('Edit').classList.toggle('primary',!open);
    find('State').textContent = step==='verify' ? 'যাচাই বাকি' : 'বন্ধ';
    feedback();
  }
  function render() {
    setup(null);
    const {configured,enabled,chat,last,lastAt} = settings;
    find('Edit').hidden = configured;
    find('Retry').hidden = true;
    find('Actions').hidden = !configured;
    find('State').textContent = (enabled?'চালু':'বন্ধ')+(configured && chat?' · '+chat:'');
    find('State').classList.toggle('telegram-on',enabled);
    find('Toggle').textContent = enabled ? 'বন্ধ করুন' : 'চালু করুন';
    find('Toggle').classList.toggle('primary',!enabled);
    const result = find('Last');
    result.hidden = !configured || !last;
    result.classList.toggle('telegram-failed',last==='failed');
    const time = lastAt ? new Date(lastAt).toLocaleString('bn-BD',{timeZone:'Asia/Dhaka',day:'numeric',
      month:'short',hour:'numeric',minute:'numeric'}) : '';
    result.textContent = !last ? '' : (last==='sent'?'সর্বশেষ অর্ডারের বার্তা পাঠানো হয়েছে':'সর্বশেষ অর্ডারের বার্তা যায়নি। টেস্ট পাঠিয়ে দেখুন')+(time?' · '+time:'');
  }
  async function request(action,data={},reopen=false) {
    if (busy || !active()) return;
    const controls = panel.querySelectorAll('input,button');
    let focus = document.activeElement;
    busy = true;
    controls.forEach(control=>control.disabled=true);
    feedback(action==='prepare'?'কোড পাঠানো হচ্ছে…':action==='verify'?'কোড যাচাই হচ্ছে…':'সংযোগ দেখা হচ্ছে…');
    try {
      const result = await api('admin/telegram',action ? {action,...data} : undefined);
      if (!active()) return;
      if (action==='prepare') {
        setup('verify');
        focus = find('Code');
        feedback('টেলিগ্রামে যাচাই কোড পাঠানো হয়েছে।');
        return;
      }
      settings = result;
      render();
      if (action==='cancel') {
        if (reopen && !settings.configured) setup('prepare');
        focus = reopen ? find('Token') : find('Edit');
      }
      if (action==='verify') focus = find('Test');
      if (action==='disconnect') focus = find('Edit');
      feedback({verify:'চ্যাট যাচাই হয়েছে। নতুন অর্ডারের বার্তা চালু আছে।',test:'টেস্ট বার্তা পাঠানো হয়েছে।',
        enable:'অর্ডারের বার্তা চালু হয়েছে।',disable:'অর্ডারের বার্তা বন্ধ হয়েছে।',disconnect:'টেলিগ্রাম সংযোগ মুছে ফেলা হয়েছে।'}[action]);
    } catch (error) {
      if (!active()) return;
      if (!settings) {
        find('Retry').hidden = false;
        find('State').textContent = 'তথ্য পাওয়া যায়নি';
      }
      if (action==='verify') {
        find('Code').value = '';
        focus = find('Code');
        if (error.status===409) {
          setup('prepare');
          focus = find('Token');
        }
      }
      feedback(error.message,true);
    } finally {
      busy = false;
      controls.forEach(control=>control.disabled=false);
      if (action && active() && panel.contains(focus) && (document.activeElement===document.body || panel.contains(document.activeElement))) focus.focus();
    }
  }
  function edit(open) {
    if (!find('Confirm').hidden) return request('cancel',{},open);
    setup(open?'prepare':null);
    find(open?'Token':'Edit').focus();
  }
  find('Edit').onclick = () => edit(find('Setup').hidden);
  find('Back').onclick = () => edit(true);
  find('Retry').onclick = () => request();
  find('Prepare').onsubmit = event => {
    event.preventDefault();
    request('prepare',{token:find('Token').value.trim(),chatId:find('Chat').value.trim()});
  };
  find('Confirm').onsubmit = event => {
    event.preventDefault();
    request('verify',{code:find('Code').value});
  };
  find('Toggle').onclick = () => request(settings.enabled?'disable':'enable');
  find('Test').onclick = () => request('test');
  find('Remove').onclick = () => {
    if (confirm('টেলিগ্রাম সংযোগ মুছবেন? আবার চালু করতে টোকেন দিয়ে চ্যাট যাচাই করতে হবে।')) request('disconnect');
  };
  request();
  // Don't reset a draft, focus, or an in-flight action on a background refresh.
  return async function refreshTelegram() {
    if (!active() || busy || !settings?.configured) return;
    const before = settings;
    try {
      const latest = await api('admin/telegram',undefined,true);
      if (!active() || busy || settings!==before || JSON.stringify(latest)===JSON.stringify(before)) return;
      settings = latest;
      render();
    } catch { /* Retain the timestamp of the last confirmed status until the next poll. */ }
  };
}

function mountAlerts(container) {
  const state = alertState;
  if (!state) return;
  const find = s => container.querySelector(s);
  const supported = window.isSecureContext && 'Notification' in window;
  let current, loading = false, refreshPending = false;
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
    <section class="box alert-options" id="telegramPanel" aria-labelledby="telegramTitle"></section>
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
      if (refreshPending && state===alertState && container.isConnected) {
        refreshPending=false;
        state.page?.changed();
      }
    }
  }

  const refreshTelegram = mountTelegram(find('#telegramPanel'),state);
  const refreshReceipt = mountPush(find('#pushPanel'),state,preferences);
  state.page = {refreshTelegram,refreshReceipt,changed() {
    if (!container.isConnected) return;
    if (loading) { refreshPending=true; return; }
    if (current?.page===1 && !find('#alertList').contains(document.activeElement)) load(1,null,true);
    else find('#alertChanged').hidden = false;
  }};
  container.addEventListener('click',event=>{
    const button = event.target.closest('button');
    if (!button || state!==alertState) return;
    if (button.id==='alertSound') toggleSound();
    if (button.id==='alertDesktop') toggleDesktop();
    if (button.id==='alertRefresh' || button.id==='alertChanged') { load(); refreshTelegram(); refreshReceipt(); }
    if (button.id==='alertReadAll') load(current.page,{through:current.latest});
    if (button.dataset.alertSeen) load(current.page,{id:button.dataset.alertSeen});
    if (button.id==='alertNext') load(current.page+1);
    if (button.id==='alertPrevious') load(current.page-1);
  });
  preferences();
  load();
}
