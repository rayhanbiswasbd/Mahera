'use strict';

// The dashboard is never held open by an idle background session.
// Only opt-in, due accounts contact Meta. The server owns the lease and backoff.
let adSyncTimer, adSyncRunning=false, adSyncQueued=false;
async function queueAdsSync() {
  clearTimeout(adSyncTimer);
  if (adSyncRunning) {adSyncQueued=true;return;}
  if (!window.isSecureContext || !session?.authenticated ||
      !['facebookAds','dashboard'].includes(view) || document.hidden) return;
  adSyncRunning=true;
  const ads=document.getElementById('facebookAds');
  const publish=(state,problem='')=>{
    if (ads?.isConnected) ads.dispatchEvent(new CustomEvent('ads-sync',{detail:{state,problem}}));
  };
  try {
    let state=await api('admin/ads-sync',undefined,true);
    publish(state);
    if (state.enabled && state.connected && !state.running && !document.hidden &&
        (!state.nextAt || Date.parse(state.nextAt)<=Date.now()) &&
        !document.querySelector('#facebookAds dialog[open],#facebookAds [aria-busy=true]') &&
        !faSyncing && ['facebookAds','dashboard'].includes(view)) {
      state=await api('admin/ads-sync',{action:'tick'},true);
      publish(state);
      if (state.updated && view==='dashboard' && !document.hidden) await loadDashboard(false,true);
    }
  } catch (error) {
    publish(null,error.message);
  } finally {
    adSyncRunning=false;
    adSyncTimer=setTimeout(queueAdsSync,adSyncQueued?0:60000);
    adSyncQueued=false;
  }
}
document.addEventListener('DOMContentLoaded',()=>document.addEventListener('visibilitychange',queueAdsSync));

function adsTimestamp(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('bn-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',
    year:'numeric',hour:'numeric',minute:'2-digit'});
}

function mountAdsConnect(root,manual) {
  const apiLogin=payload=>api('admin/facebook-login',payload);
  const box=root.querySelector('#faConnect');
  box.innerHTML=`<div class="ac-top"></div>
    <div class="ac-msg" role="status" tabindex="-1"></div>
    <div class="ac-sync"></div>`;
  const top=box.querySelector('.ac-top'), note=box.querySelector('.ac-msg'), sync=box.querySelector('.ac-sync');
  const dialog=document.createElement('dialog');
  dialog.className='ac-dialog';
  dialog.setAttribute('aria-labelledby','acTitle');
  root.append(dialog);
  let config, pending=false, syncing=false, reloadNeeded=false, syncState;
  function say(text,bad=false,focus=false) {
    note.classList.toggle('ac-error',bad);
    note.setAttribute('role',bad?'alert':'status');
    note.textContent=text;
    if (focus) note.focus();
  }
  function syncView() {
    if (!syncState) return;
    const s=syncState;
    const active=document.activeElement===sync.querySelector('input');
    sync.innerHTML=`<div class="row between">
      <label class="check"><input id="acSync" type="checkbox" ${s.enabled?'checked':''} ${syncing?'disabled':''}>
        স্বয়ংক্রিয় রিপোর্ট আপডেট</label>
      <span>${s.running?'আপডেট চলছে…':s.checkedAt?'শেষ চেষ্টা · '+adsTimestamp(s.checkedAt):s.enabled?'চালু':'বন্ধ'}</span>
      </div><p>চালু করলে ড্যাশবোর্ড বা Facebook Ads খোলা থাকলে প্রতি ${bn(s.intervalMinutes)} মিনিট পর পর সংযুক্ত অ্যাকাউন্টগুলোর রিপোর্ট আনা হবে।</p>
      ${s.failed?`<p class="ac-error">${bn(s.failed)}টি অ্যাকাউন্টে আপডেট হয়নি। সংযোগ ও টোকেনের মেয়াদ দেখুন।</p>`:''}
      ${reloadNeeded?'<button type="button" data-ac="reload">নতুন রিপোর্ট দেখুন</button>':''}`;
    if (active) sync.querySelector('input').focus({preventScroll:true});
  }
  root.addEventListener('ads-sync',({detail:{state,problem}})=>{
    if (syncing) return;
    if (!state) {
      sync.innerHTML=`<p class="ac-error">${esc(problem)}</p><button type="button" data-ac="resync">সিঙ্কের অবস্থা দেখুন</button>`;
      return;
    }
    syncState=state;
    if (state.updated) {
      if (!pending && !manual.busy() && !dialog.open && !manual.editing() && !config?.pending &&
          !root.querySelector('.fa-list :focus')) manual.reload();
      else reloadNeeded=true;
    }
    syncView();
  });
  sync.onchange=async event=>{
    if (event.target.id!=='acSync' || syncing) return;
    const enabled=event.target.checked;
    syncing=true;
    event.target.disabled=true;
    try {
      syncState=await api('admin/ads-sync',{action:'configure',version:syncState.version,enabled});
      say(enabled?'স্বয়ংক্রিয় আপডেট চালু হয়েছে।':'স্বয়ংক্রিয় আপডেট বন্ধ হয়েছে।');
    } catch(error) {say(error.message,true);}
    finally {
      syncing=false;
      syncView();
      sync.querySelector('input')?.focus({preventScroll:true});
      queueAdsSync();
    }
  };

  function accountTools() {
    root.querySelectorAll('.fa-account').forEach((card,i)=>{
      const account=manual.list()[i], link=config?.connections.find(item=>item.id===account.id);
      const tools=card.querySelector('.ac-account');
      tools.innerHTML='';
      if (!link) return;
      const access=link.manage?'রিপোর্ট ও ক্যাম্পেইন নিয়ন্ত্রণ':'শুধু রিপোর্ট';
      const expires=link.expired?'মেয়াদ শেষ · আবার যুক্ত করুন':link.expiresAt?'মেয়াদ · '+adsTimestamp(link.expiresAt):'মেয়াদের তথ্য নেই';
      tools.innerHTML=`<div><b>Facebook · ${access}</b><p class="${link.expired?'ac-error':''}">${expires}</p></div>
        <div class="row">${link.manage && !link.expired?'<button type="button" class="ac-manage" aria-haspopup="dialog">ক্যাম্পেইন নিয়ন্ত্রণ</button>':''}
        <button type="button" class="ac-again">আবার লগইন</button></div>`;
      tools.querySelector('.ac-again').onclick=()=>begin(!!top.querySelector('#acManage')?.checked);
      const manage=tools.querySelector('.ac-manage');
      if (manage) manage.onclick=()=>{
        if (!pending && !manual.busy()) adsCampaigns(dialog,account);
      };
    });
  }
  function display() {
    if (!config) return;
    const p=config.pending;
    const action=config.configured?'Facebook দিয়ে যুক্ত করুন':'Facebook লগইন সেট করুন';
    top.innerHTML=p?`<div class="row between"><h3 tabindex="-1">বিজ্ঞাপন অ্যাকাউন্ট বাছুন</h3>
        <span class="fa-access">${p.manage?'ক্যাম্পেইন নিয়ন্ত্রণসহ':'শুধু রিপোর্ট'}</span></div>
      <p>এই লগইনে একটি অ্যাকাউন্ট বাছুন। আরও অ্যাকাউন্ট যুক্ত করতে আবার লগইন করুন।</p>
      <div class="ac-picker">${p.accounts.map((a,i)=>`<div class="row between">
        <div><b>${esc(a.name)}</b><p>ID ${esc(a.id)} · ${esc(a.currency)}</p></div>
        <button type="button" data-ac="link" data-index="${i}" aria-label="${esc(a.name)} · ${esc(a.id)} যুক্ত করুন">${manual.list().some(old=>old.id===a.id)?'সংযোগ বদলান':'যুক্ত করুন'}</button>
        </div>`).join('') || '<p>কোনো অ্যাকাউন্ট পাওয়া যায়নি। Facebook-এ বিজ্ঞাপন অ্যাকাউন্টের অনুমতি যাচাই করুন।</p>'}</div>
      <div class="row">${p.more?'<button type="button" data-ac="more">আরও দেখুন</button>':''}
        <button type="button" data-ac="cancel">বাতিল</button></div>`:`
      <div class="row between ac-login"><div><h3>Facebook দিয়ে সংযোগ</h3>
      <p>${config.configured?'Facebook-এ অনুমতি দিয়ে অ্যাকাউন্ট বাছুন। আলাদা টোকেন লাগবে না।':'একবার Meta অ্যাপ সেট করুন। এরপর Facebook দিয়ে অ্যাকাউন্ট যুক্ত করতে পারবেন।'}</p></div>
      <div class="row"><button type="button" class="ac-main" data-ac="${config.configured?'start':'setup'}">${icon('facebookAds')} ${action}</button>
      ${config.configured?'<button type="button" data-ac="setup" aria-haspopup="dialog">অ্যাপ সেটিংস</button>':''}</div></div>
      ${config.manageConfigured?`<label class="check"><input type="checkbox" id="acManage">ক্যাম্পেইন চালু, বিরতি ও দৈনিক বাজেট বদলানোর অনুমতি চাই</label>
        <p>আপনি প্রতিটি পরিবর্তন আলাদাভাবে নিশ্চিত করবেন।</p>`:'<p>ম্যানুয়াল সংযোগের জন্য Ad Account ID ও Access Token ব্যবহার করতে পারেন।</p>'}`;
    accountTools();
  }

  async function login(body) {
    if (pending || manual.busy()) return;
    pending=true;
    top.setAttribute('aria-busy','true');
    top.inert=true;
    manual.lock(true);
    if (body) say(body.action==='link'?'অ্যাকাউন্ট যাচাই হচ্ছে…':'Facebook সংযোগ যাচাই হচ্ছে…');
    try {
      const result=await apiLogin(body);
      if (!root.isConnected) return;
      if (body?.action==='start') {
        const url=new URL(result.url);
        if (url.origin!=='https://www.facebook.com' || url.username || url.password ||
            !/^\/(?:v\d+\.\d+\/)?dialog\/oauth$/.test(url.pathname) || !url.searchParams.get('state')) {
          throw new Error('Facebook লগইনের ঠিকানা যাচাই করা যায়নি।');
        }
        location.assign(url.href);
        return;
      }
      config=result;
      let message='';
      if (body?.action==='link') {
        await manual.reload();
        message='Facebook অ্যাকাউন্ট যুক্ত হয়েছে।';
      }
      display();
      if (body || note.classList.contains('ac-error')) say(message);
    } catch(error) {
      if (body?.action==='exchange') {
        try { config=await apiLogin(); display(); } catch {}
      }
      say(error.message,true,true);
      if (!config) top.innerHTML='<button type="button" data-ac="retry">আবার চেষ্টা করুন</button>';
    } finally {
      pending=false;
      manual.lock(false);
      top.removeAttribute('aria-busy');
      top.inert=false;
      if (body && root.isConnected && !note.classList.contains('ac-error')) {
        (top.querySelector('h3[tabindex]') || (note.textContent?note:top.querySelector('button')))?.focus();
      }
    }
  }
  function begin(manage) {
    if (manual.editing() && !confirm('লগইন করলে অসংরক্ষিত তথ্য মুছে যাবে। এগোবেন?')) return;
    login({action:'start',manage});
  }
  box.onclick=event=>{
    const button=event.target.closest('button[data-ac]');
    if (!button || pending || manual.busy()) return;
    const action=button.dataset.ac;
    if (action==='resync') return queueAdsSync();
    if (action==='reload') {
      if (!manual.editing() || confirm('অসংরক্ষিত তথ্য বাদ দিয়ে রিপোর্ট দেখবেন?')) manual.reload();
      return;
    }
    if (action==='setup') return setup();
    if (action==='retry') return login();
    if (action==='start') return begin(!!top.querySelector('#acManage')?.checked);
    if (action==='link') {
      const a=config.pending.accounts[Number(button.dataset.index)];
      const old=manual.list().find(row=>row.id===a.id);
      if (old && !confirm(a.name+' (ID '+a.id+') অ্যাকাউন্টের আগের টোকেন ও অনুমতি বদলে '+(config.pending.manage?'ক্যাম্পেইন নিয়ন্ত্রণসহ':'শুধু রিপোর্টের জন্য')+' যুক্ত করবেন?')) return;
      login({action,accountId:a.id,version:old?.version||''});
    } else if (['more','cancel'].includes(action)) login({action});
  };

  function setup() {
    const expected=location.origin+'/admin/facebook-ads';
    const id=(name,label,optional=false)=>`<label class="col">${label}
      <input type="text" inputmode="numeric" dir="ltr" maxlength="25" name="${name}" value="${esc(config[name])}"
        pattern="[1-9][0-9]*" ${optional?'':'required'}></label>`;
    dialog.innerHTML=`<div class="row between"><h2 id="acTitle">Facebook লগইন সেটিংস</h2>
      <button type="button" class="icon" data-close-ac aria-label="বন্ধ করুন">${icon('close')}</button></div>
      <form id="acSetup" method="post" autocomplete="off">
        <p><a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer">Meta অ্যাপ</a> খুলে Marketing API ও Facebook Login for Business সেট করুন। রিপোর্টের জন্য <b>ads_read</b> দিয়ে কনফিগারেশন তৈরি করুন।</p>
        <div class="ac-pair">${id('appId','App ID')}
          <label class="col">App Secret
            <input name="appSecret" type="password" maxlength="128" dir="ltr" autocomplete="new-password" spellcheck="false"
              ${config.configured?'placeholder="আগেরটি রাখতে খালি রাখুন"':'required'}>
          </label></div>
        ${id('configId','Configuration ID · শুধু রিপোর্ট')}
        <label class="col">Redirect URI
          <input name="redirectUri" type="url" dir="ltr" required autocomplete="off" spellcheck="false" readonly
            value="${esc(expected)}">
          <small>উপরের ঠিকানাটি হুবহু Meta-র Valid OAuth Redirect URIs-এ সেভ করুন।</small>
        </label>
        <details ${config.manageConfigured?'open':''}><summary>ক্যাম্পেইন নিয়ন্ত্রণ · ঐচ্ছিক</summary>
          <p>নিয়ন্ত্রণের জন্য আলাদা কনফিগারেশনে <b>ads_read</b> এবং <b>ads_management</b> রাখুন।</p>
          ${id('manageConfigId','Configuration ID · নিয়ন্ত্রণ',true)}
        </details>
        <p class="ac-msg" role="alert" tabindex="-1"></p>
        <div class="row between">
          <button type="button" data-close-ac>বাতিল</button>
          <button type="submit" class="primary">${icon('save')} সেটিংস সেভ করুন</button>
        </div>
      </form>`;
    const form=dialog.querySelector('form'), alert=form.querySelector('[role=alert]');
    form.elements.redirectUri.onclick=event=>event.target.select();
    form.elements.appId.oninput=()=>{ form.elements.appSecret.required=form.elements.appId.value!==config.appId; };
    form.onsubmit=async event=>{
      event.preventDefault();
      if (pending) return;
      pending=true;
      const data=Object.fromEntries(new FormData(form));
      form.elements.appSecret.value='';
      alert.textContent='সেভ হচ্ছে…';
      form.inert=true;
      try {
        config=await apiLogin({action:'configure',version:config.version,...data});
        display();
        dialog.close();
        say('Facebook লগইন সেটিংস সেভ হয়েছে।',false,true);
      } catch(error) {
        alert.textContent=error.message;
        alert.classList.add('ac-error');
      } finally {
        pending=false;
        form.inert=false;
        if (dialog.open) alert.focus();
      }
    };
    dialog.onclick=event=>{ if (!pending && event.target.closest('[data-close-ac]')) dialog.close(); };
    dialog.oncancel=event=>{if (pending) event.preventDefault();};
    dialog.showModal();
  }
  dialog.onclose=()=>{
    dialog.replaceChildren();
    dialog.onclick=dialog.oncancel=null;
  };
  let initial=true;
  return {
    refresh(){
      reloadNeeded=false;
      syncView();
      if (pending) return accountTools();
      const callback=initial && window.takeAdsCallback?.();
      initial=false;
      return login(callback || undefined);
    },
    replacesLogin:id=>!!config?.connections.some(item=>item.id===id)
  };
}

function adsCampaigns(dialog,account) {
  dialog.innerHTML=`<div class="row between">
      <h2 id="acTitle">ক্যাম্পেইন নিয়ন্ত্রণ</h2>
      <button type="button" class="icon" data-op="close" aria-label="বন্ধ করুন">${icon('close')}</button></div>
    <div><strong>${esc(account.name)}</strong><p>ID ${esc(account.id)} · ${esc(account.currency)}</p></div>
    <p class="ac-msg" role="status" tabindex="-1"></p>
    <div class="ac-content"></div>`;
  const panel=dialog.querySelector('.ac-content'), note=dialog.querySelector('.ac-msg');
  const state=s=>s==='ACTIVE'?'চালু':s==='PAUSED'?'বিরতিতে':esc(s);
  const price=amount=>amount==null?'—':esc(amount)+' '+esc(account.currency);
  const heading=r=>`<h3>${esc(r.name)}</h3><small>ID ${esc(r.id)}</small>`;
  let rows=[], after=null, ticket='', pending=false;
  async function call(data) {
    const result=await api('admin/ads-controls',{...data,accountId:account.id,version:account.version});
    if (result.currency && result.currency!==account.currency) throw new Error('মুদ্রা বদলেছে। অ্যাকাউন্ট আপডেট করুন।');
    return result;
  }
  function say(text,bad=false) {
    note.textContent=text;
    note.classList.toggle('ac-error',bad);
    note.setAttribute('role',bad?'alert':'status');
    if (text) note.focus();
  }
  async function list(next=false,message='') {
    const result=await call(next?{action:'list',after}:{action:'list'});
    after=result.after;
    rows=next?rows.concat(result.rows):result.rows;
    panel.innerHTML=`<div class="row between">
      <p>ক্যাম্পেইন বেছে পরিবর্তন দেখে নিন।</p>
      <button type="button" data-op="list">${icon('refresh')} তালিকা আনুন</button></div>
      ${rows.map((r,i)=>`<article data-index="${i}">
        <div class="row between"><div>${heading(r)}</div>
        <span class="${r.status==='ACTIVE'?'fa-access':'ac-muted'}">${state(r.status)}</span></div>
        <p>বর্তমান অবস্থা · ${state(r.effectiveStatus)} · দৈনিক বাজেট ${price(r.dailyBudget)}</p>
        <div class="row between"><button type="button" data-op="status">${r.status==='ACTIVE'?'বিরতি দিন':'চালু করুন'}</button>
          ${r.budgetEditable?`<div class="row ac-budget"><label class="col">নতুন বাজেট · ${esc(account.currency)}
              <input type="text" dir="ltr" maxlength="12" inputmode="decimal" autocomplete="off" placeholder="${esc(r.dailyBudget)}"></label>
            <button type="button" data-op="budget">বাজেট দেখুন</button></div>`:
            '<small>এই ক্যাম্পেইনের দৈনিক বাজেট এখানে বদলানো যাবে না।</small>'}
        </div></article>`).join('') || '<p>চালু বা বিরতিতে থাকা কোনো ক্যাম্পেইন নেই।</p>'}
      ${after?'<button type="button" data-op="more">আরও দেখুন</button>':''}`;
    say(message);
    if (!message) dialog.scrollTop=0;
  }
  async function preview(btn,changeBudget) {
    const article=btn.closest('article'), r=rows[Number(article.dataset.index)];
    const amount=article.querySelector('input');
    let change={status:r.status==='ACTIVE'?'PAUSED':'ACTIVE'};
    if (changeBudget) {
      const dailyBudget=amount.value.trim().replace(/[০-৯]/g,c=>'০১২৩৪৫৬৭৮৯'.indexOf(c));
      if (!/^\d{1,9}(\.\d{1,2})?$/.test(dailyBudget) || +dailyBudget<=0 || +dailyBudget===+r.dailyBudget) {
        amount.setCustomValidity('নতুন বাজেট লিখুন। দশমিকের পরে সর্বোচ্চ ২ ঘর দিন।');
        amount.oninput=()=>amount.setCustomValidity('');
        say('সঠিক নতুন বাজেট লিখুন। দশমিকের পরে সর্বোচ্চ ২ ঘর দিন।',true);
        return;
      }
      change={dailyBudget};
    }
    const {current,proposed,ticket:key,expiresAt}=await call({action:'preview',campaignId:r.id,...change});
    if (current.id!==r.id || proposed.id!==r.id || !key) throw new Error('ক্যাম্পেইনের তথ্য মিলছে না।');
    ticket=key;
    const value=row=>changeBudget?price(row.dailyBudget):state(row.status);
    panel.innerHTML=`<article class="ac-preview">
      <div>${heading(current)}</div>
      <strong>${changeBudget?'দৈনিক বাজেট':'ক্যাম্পেইনের অবস্থা'}</strong>
      <div class="ac-pair"><div><small>এখন</small><b>${value(current)}</b></div>
      <div><small>পরিবর্তনের পর</small><b>${value(proposed)}</b></div></div>
      <p>${changeBudget?'বর্তমান অবস্থা · '+state(current.status):
          current.dailyBudget?'দৈনিক বাজেট · '+price(current.dailyBudget):'সক্রিয় করার আগে Ads Manager-এ বাজেট যাচাই করুন।'}</p>
      <p>অনুমোদনের মেয়াদ · ${adsTimestamp(expiresAt)} (ঢাকা)</p>
      <p class="ac-alert">এটি সরাসরি Meta-তে কার্যকর হবে। বিজ্ঞাপন চালু বা বাজেট পরিবর্তনে টাকা খরচ হতে পারে।</p>
      <label><input type="checkbox" id="acConsent"> আমি অ্যাকাউন্ট ও পরিবর্তন যাচাই করেছি।</label>
      <div class="row between"><button type="button" data-op="list">ফিরে যান</button>
      <button type="button" class="primary" data-op="confirm" disabled>Meta-তে নিশ্চিত করুন</button></div>
    </article>`;
    const box=panel.querySelector('#acConsent');
    box.onchange=()=>{panel.querySelector('[data-op=confirm]').disabled=!box.checked;};
    say('নিশ্চিত করার আগে মিলিয়ে নিন।');
    dialog.scrollTop=0;
  }
  async function run(action,btn) {
    if (pending) return;
    if (action==='close') return dialog.close();
    pending=true;
    panel.inert=true;
    const confirm=action==='confirm';
    say(confirm?'Meta-তে পাঠানো হচ্ছে…':'তথ্য আসছে…');
    let saved=false;
    try {
      if (confirm) {
        if (!ticket || !panel.querySelector('#acConsent')?.checked) return;
        const key=ticket;
        ticket='';
        const result=await call({action:'confirm',ticket:key,confirm:true});
        if (!result.ok) throw new Error('Meta নিশ্চিত করেনি।');
        saved=true;
        await list(false,'Meta পরিবর্তন গ্রহণ করেছে।');
      } else if (action==='status' || action==='budget') await preview(btn,action==='budget');
      else {
        ticket='';
        await list(action==='more');
      }
    } catch(error) {
      ticket='';
      const message=confirm?(saved?'Meta পরিবর্তন গ্রহণ করেছে। তালিকা আবার দেখুন।':
        'ফলাফলের জন্য Ads Manager যাচাই করুন। আবার পাঠাবেন না। '):'';
      panel.innerHTML='<button type="button" data-op="list">তালিকা আবার আনুন</button>';
      say(message+error.message,true);
    } finally {
      pending=false;
      panel.inert=false;
      if (!note.textContent) panel.querySelector('button')?.focus({preventScroll:true});
    }
  }
  dialog.onclick=event=>{
    const button=event.target.closest('[data-op]');
    if (button) run(button.dataset.op,button);
  };
  dialog.oncancel=event=>{if (pending) event.preventDefault();};
  dialog.showModal();
  run('list');
}
