'use strict';

function mountFacebookAds(root) {
  if (!window.isSecureContext) {
    root.innerHTML = '<p class="box" role="alert">Facebook Ads যুক্ত করতে HTTPS বা লোকাল সার্ভার থেকে অ্যাডমিন প্যানেল খুলুন।</p>';
    return;
  }
  const route = 'admin/facebook-ads';
  const number = value => Number(value).toLocaleString('bn-BD');
  const day = date => new Date(date+'T00:00:00Z').toLocaleDateString('bn-BD',{
    timeZone:'UTC',day:'numeric',month:'short',year:'numeric'
  });
  let accounts = [], pending = false;
  root.innerHTML = `<section class="fa-panel">
    <div class="row between fa-heading">
      <div class="row"><span class="fa-mark">${icon('facebookAds')}</span><div>
        <h2>বিজ্ঞাপন অ্যাকাউন্ট</h2>
        <p class="muted">Meta থেকে গত ৭ দিনের খরচ, ইমপ্রেশন ও ক্লিক দেখুন।</p>
      </div></div>
      <button type="button" data-view="campaigns">${icon('campaigns')} ক্যাম্পেইন ও ROAS</button>
      <button type="button" data-ads="dashboard" data-view="dashboard">${icon('dashboard')} দৈনিক ফলাফল</button>
      <button type="button" id="faAdd" hidden>${icon('add')} ম্যানুয়ালি যোগ করুন</button>
    </div>
    <div id="faConnect"></div>
    <form class="fa-form" method="post" hidden autocomplete="off" aria-labelledby="faTitle">
      <div class="row between"><h3 id="faTitle">অ্যাকাউন্ট যুক্ত করুন</h3>
        <span class="fa-access">শুধু রিপোর্ট দেখার অনুমতি</span></div>
      <div class="fa-fields">
        <label class="col">Ad Account ID
          <input name="accountId" required inputmode="numeric" dir="ltr" placeholder="যেমন 123456789012345"
            maxlength="29" autocapitalize="none" spellcheck="false">
        </label>
        <label class="col">Access Token
          <input name="accessToken" type="password" autocomplete="new-password" autocapitalize="none"
            dir="ltr" spellcheck="false" required maxlength="4096" placeholder="Meta Access Token">
        </label>
      </div>
      <div class="row between fa-buttons">
        <small>টোকেন যাচাই করে এনক্রিপ্ট করে রাখা হবে।</small>
        <div class="row"><button type="button" id="faCancel">বাতিল</button>
        <button class="primary" type="submit">যাচাই করে যুক্ত করুন</button></div>
      </div>
    </form>
    <div class="fa-status" role="status">অ্যাকাউন্ট লোড হচ্ছে…</div>
    <div class="fa-list"></div>
    <details class="fa-help">
      <summary>Ad Account ID ও Access Token কোথায় পাব?</summary>
      <ol>
        <li><a href="https://adsmanager.facebook.com/" target="_blank" rel="noreferrer">Ads Manager</a> খুলে যে অ্যাকাউন্ট থেকে বিজ্ঞাপন চালান সেটি বাছুন। নিচে বাঁয়ে <b>Ad account settings → Account overview</b> থেকে অ্যাকাউন্ট নম্বর কপি করুন। <b>act_</b> থাকলেও চলবে।</li>
        <li><a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer">Meta for Developers</a>-এ নিজের Marketing API অ্যাপ খুলুন। প্রথমবার হলে <b>Create App</b> থেকে বিজ্ঞাপনের রিপোর্ট দেখার ব্যবহার বেছে নিন।</li>
        <li><a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noreferrer">Graph API Explorer</a> খুলুন। <b>Meta App</b> থেকে অ্যাপটি, তারপর <b>User or Page → User Token</b> বেছে নিন। <b>Permissions → Add a Permission → ads_read</b> দিয়ে <b>Generate Access Token</b> চাপুন। ওই বিজ্ঞাপন অ্যাকাউন্টে আপনার রিপোর্ট দেখার অনুমতি লাগবে।</li>
        <li>টোকেন কপি করে শুধু উপরের <b>Access Token</b> ঘরে দিন। <b>যাচাই করে যুক্ত করুন</b> চাপুন। Facebook পাসওয়ার্ড বা App Secret দেবেন না। টোকেন চ্যাটে বা স্ক্রিনশটে শেয়ার করবেন না।</li>
        <li>পরীক্ষার টোকেন সাধারণত ১–২ ঘণ্টার। <a href="https://developers.facebook.com/tools/debug/accesstoken/" target="_blank" rel="noreferrer">Access Token Debugger</a>-এ মেয়াদ দেখুন। <b>Extend Access Token</b> থাকলে দীর্ঘমেয়াদি টোকেন নিয়ে <b>টোকেন বদলান</b> চাপুন।</li>
        <li>ডলারে খরচ হলে <b>১ USD</b> এর পাশে ব্যাংক বা কার্ডের রেট টাকায় লিখে সেভ করুন। ড্যাশবোর্ডের <b>দৈনিক লাভ–ক্ষতি ও বিজ্ঞাপন</b> থেকে দিন বাছুন। নতুন ফল পেতে <b>Meta আপডেট</b> চাপুন।</li>
      </ol>
      <p>ম্যানুয়াল সংযোগ দিয়ে শুধু রিপোর্ট দেখা যায়। খাতায় বিজ্ঞাপন খরচ থাকলে ওই দিনের লাভ থেকে Meta-র খরচ দ্বিতীয়বার বাদ দেয় না। ওয়েব কেনাকাটা দেখতে Meta Pixel বা Conversions API দিয়ে Purchase ইভেন্ট পাঠানো থাকতে হবে।</p>
    </details>
  </section>`;
  const find = selector=>root.querySelector(selector);
  const form=find('form'), add=find('#faAdd'), cancel=find('#faCancel'), status=find('.fa-status');
  const submit=find('[type=submit]'), idField=form.elements.accountId, token=form.elements.accessToken;
  let editing=null;
  function editor(open, account=null, focus=true) {
    editing=account;
    form.reset();
    form.hidden=!open;
    add.hidden=open;
    cancel.hidden=accounts.length===0;
    idField.readOnly=!!account;
    idField.value=account?.id||'';
    find('#faTitle').textContent=account ? 'টোকেন বদলান · '+account.name : 'ম্যানুয়ালি যুক্ত করুন';
    submit.textContent=account ? 'যাচাই করে সেভ করুন' : 'যাচাই করে যুক্ত করুন';
    if(focus) (open ? (account ? token : idField) : add).focus();
  }
  function render() {
    find('.fa-list').innerHTML=accounts.map((a,i)=>{
      const r=a.report;
      const spend=r ? Number(r.spend).toLocaleString('bn-BD',{minimumFractionDigits:2,maximumFractionDigits:4}) : '';
      const checked=new Date(a.checkedAt).toLocaleString('bn-BD',{
        timeZone:'Asia/Dhaka',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'
      });
      return `<article class="fa-account" data-ads-account="${i}">
        <div class="row between">
          <div><h3>${esc(a.name)}</h3>
          <p class="fa-meta">ID ${esc(a.id)} · ${esc(a.currency)} · ${esc(a.timezone)}</p></div>
          <a href="https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${encodeURIComponent(a.id)}"
            target="_blank" rel="noreferrer">Ads Manager ${icon('newTab')}</a>
        </div>
        ${r ? `<p class="fa-period">${day(r.date_start)} – ${day(r.date_stop)}</p>
          <div class="fa-metrics">
            <div><small>বিজ্ঞাপনের খরচ</small><strong>${spend} ${esc(a.currency)}</strong></div>
            <div><small>ইমপ্রেশন</small><strong>${number(r.impressions)}</strong></div>
            <div><small>ক্লিক</small><strong>${number(r.clicks)}</strong></div>
          </div>` : '<p class="fa-period">গত ৭ দিনে এই অ্যাকাউন্টে বিজ্ঞাপনের তথ্য নেই।</p>'}
        ${a.currency==='BDT'?'':`<div class="fa-rate">
          <label>১ ${esc(a.currency)} = ৳ <input type="text" inputmode="decimal" data-fa-rate
            value="${esc(a.bdtRate||'')}" maxlength="13" placeholder="টাকায় রেট" autocomplete="off"></label>
          <button type="button" data-ads="rate">রেট সেভ করুন</button>
          <small>কার্ড বা ব্যাংকের রেট দিন। এই রেটেই সাত দিনের আনুমানিক খরচ দেখাবে।</small>
        </div>`}
        <div class="ac-account"></div>
        <div class="row between fa-actions">
          <small>শেষ যাচাই ${checked} (ঢাকা)</small>
          <div class="row">
            <button type="button" data-ads="refresh">${icon('refresh')} আপডেট</button>
            <button type="button" data-ads="renew">টোকেন বদলান</button>
            <button type="button" data-ads="disconnect" class="remove">সংযোগ সরান</button>
          </div>
        </div>
      </article>`;
    }).join('');
  }
  function announce(message,error=false) {
    status.textContent=message;
    status.hidden=!message;
    status.classList.toggle('fa-error',error);
    status.setAttribute('role',error ? 'alert' : 'status');
  }
  const lock=value=>root.querySelectorAll('#faAdd,.fa-form button,.fa-form input,.fa-list button,.fa-rate input')
    .forEach(el=>el.disabled=value);
  const connection=mountAdsConnect(root,{
    list:()=>accounts, busy:()=>pending, lock, reload:()=>request(),
    editing:()=>!!(editing || idField.value || token.value ||
      [...root.querySelectorAll('.fa-rate input')].some(field=>field.value!==field.defaultValue))
  });
  async function request(payload) {
    if (pending) return;
    pending=true;
    const action=payload?.action;
    const previousSubmit=submit.textContent;
    let success=false;
    lock(true);
    if (action==='connect') submit.textContent='যাচাই হচ্ছে…';
    announce(!action ? 'অ্যাকাউন্ট লোড হচ্ছে…' : action==='disconnect' ? 'সংযোগ সরানো হচ্ছে…' : action==='rate' ? 'রেট সেভ হচ্ছে…' : 'Meta থেকে তথ্য যাচাই হচ্ছে…');
    try {
      const result=await api(route,payload);
      if (!root.isConnected) return;
      accounts=result.accounts;
      success=true;
      render();
      editor(accounts.length===0,null,false);
      announce(!action ? '' : action==='disconnect' ? 'Mahera থেকে সংযোগ সরানো হয়েছে।'
        : action==='rate' ? 'রেট সেভ হয়েছে। ড্যাশবোর্ডে দৈনিক হিসাব দেখুন।'
        : action==='refresh' ? 'রিপোর্ট আপডেট হয়েছে।' : 'অ্যাকাউন্ট যাচাই করে সেভ করা হয়েছে।');
    } catch (error) {
      if (!root.isConnected) return;
      submit.textContent=previousSubmit;
      announce(error.message,true);
      if (!action) {
        const retry=document.createElement('button');
        retry.type='button';
        retry.textContent='আবার চেষ্টা করুন';
        retry.onclick=()=>request();
        status.append(' ',retry);
      }
    } finally {
      pending=false;
      lock(false);
      if (success) connection.refresh();
    }
  }
  add.onclick=()=>{announce('');editor(true)};
  cancel.onclick=()=>{announce('');editor(false)};
  form.onsubmit=event=>{
    event.preventDefault();
    if (pending) return;
    const id=idField.value.trim().replace(/^act_/,'');
    if(!/^[1-9][0-9]{0,24}$/.test(id)) {
      announce('Ad Account ID হিসেবে শুধু নম্বর দিন।',true);
      idField.focus();
      return;
    }
    if (!editing && accounts.some(a=>a.id===id)) {
      token.value='';
      announce('এই অ্যাকাউন্ট আগেই যুক্ত আছে। প্রয়োজনে টোকেন বদলান।',true);
      return;
    }
    const accessToken=token.value.trim();
    token.value='';
    request({action:'connect',accountId:id,accessToken,version:editing?.version||''});
  };
  find('.fa-list').onclick=event=>{
    const btn=event.target.closest('[data-ads]');
    if(!btn || pending) return;
    const account=accounts[Number(btn.closest('[data-ads-account]').dataset.adsAccount)];
    const action=btn.dataset.ads;
    if(action==='rate') {
      const field=btn.closest('.fa-rate').querySelector('input');
      const bdtRate=field.value.trim().replace(/[০-৯]/g,c=>'০১২৩৪৫৬৭৮৯'.indexOf(c));
      if (!/^\d{1,6}(?:\.\d{1,6})?$/.test(bdtRate) || Number(bdtRate)<=0) {
        announce('টাকায় সঠিক রেট দিন। যেমন ১২১.৫০',true);
        field.focus();
        return;
      }
      request({action,accountId:account.id,version:account.version,bdtRate});
      return;
    }
    if(action==='renew') {
      if (connection.replacesLogin(account.id) &&
          !confirm('ম্যানুয়াল টোকেন সেভ করলে এই অ্যাকাউন্টের Facebook লগইন ও নিয়ন্ত্রণের অনুমতি সরে যাবে। এগোবেন?')) return;
      announce('');
      editor(true,account);
      return;
    }
    if(action==='disconnect' && !confirm(account.name+' (ID '+account.id+') এর সংযোগ ও সংরক্ষিত রিপোর্ট Mahera থেকে সরাবেন? Meta-তে বিজ্ঞাপন চলতে থাকবে।'))return;
    request({action,accountId:account.id,version:account.version});
  };
  request();
}

// Day selection is local. Automatic refresh is opt-in and separate from the manual button.
let faSelectedDate = null;
let faSyncing = false;

function dailyAdsDashboard(report) {
  if (!report?.days?.length) return '';
  const {days,connected,checkedAt} = report;
  const active = days.find(d=>d.date===faSelectedDate) || days[0];
  const stamp = checkedAt && dashboardDate(checkedAt,{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
  const tabs = days.map((d,i)=>{
    const day = dashboardDate(d.date,{day:'numeric',month:'short'});
    const value = d.net===null ? '—' : (d.net<0?'−':d.net>0?'+':'')+money(Math.abs(d.net));
    return `<button type="button" data-fa-day="${d.date}" aria-pressed="${active===d}" aria-label="${day} · ${value}">
      <span>${i===0?'আজ':i===1?'গতকাল':day}</span>
      <strong class="${d.net<0?'fd-loss':d.net>0?'fd-gain':''}">${value}</strong></button>`;
  }).join('');
  return `<section id="faDaily" aria-labelledby="fdHeading" class="dash-panel fa-daily">
    <div class="row between fd-head">
      <div class="row">${icon('facebookAds')}<h2 id="fdHeading">দৈনিক লাভ–ক্ষতি ও বিজ্ঞাপন</h2></div>
      <div class="row fd-tools">
        ${connected ? `<button type="button" id="faSync" ${faSyncing?'disabled':''}>${icon('refresh')} Meta আপডেট</button>` : ''}
        <button type="button" data-view="facebookAds">${connected?'Facebook Ads':'Facebook Ads যুক্ত করুন'} ${icon('right')}</button>
      </div>
    </div>
    <div class="fd-days" role="group" aria-label="দিন অনুযায়ী লাভ–ক্ষতি">${tabs}</div>
    <div class="fd-body" aria-live="polite">${dailyAdsContent(active)}</div>
    ${connected ? `<div class="fd-foot"><small>${bn(connected)}টি অ্যাকাউন্ট · ${connected>1?'সবচেয়ে পুরোনো আপডেট':'শেষ আপডেট'} ${stamp} (ঢাকা)</small>
      <small>Meta-র কেনাকাটা ও দোকানের ডেলিভারি আলাদা। ‘—’ মানে তথ্য নেই।</small></div>` : ''}
    <div class="fd-links">
      <button type="button" data-view="campaigns">${icon('campaigns')} ক্যাম্পেইন ও ROAS</button>
      <button type="button" data-view="utm">${icon('utm')} UTM ট্র্যাকিং</button>
      <button type="button" data-view="productProfit">${icon('productProfit')} পণ্যভিত্তিক লাভ</button>
    </div>
    <p class="fd-status" role="status">${faSyncing?'Meta থেকে তথ্য আসছে…':''}</p>
  </section>`;
}

function dailyAdsContent(d) {
  const info = d.meta;
  const metric = (label,value,sub='')=>`<div><small>${label}</small><strong>${value}</strong>${sub?`<small>${sub}</small>`:''}</div>`;
  const price = n=>n===null?'—':money(n);
  const reported = n=>n===null?'—':bn(n);
  const label = d.net===null ? 'নিট ফল' : d.net<0 ? 'ক্ষতি' : d.net>0 ? 'লাভ' : 'লাভ–ক্ষতি';
  const pending = d.bookProfit===null ? 'হিসাব অসম্পূর্ণ' : d.source==='rate' ? 'রেট দিন'
    : d.source==='zone' ? 'খরচ লিখুন' : 'আপডেট করুন';
  const spending = d.source==='manual' ? d.adExpense : d.source==='book' ? 0 : d.metaSpend;
  const raw = info ? Object.entries(info.spend).filter(([currency])=>d.metaSpend===null || currency!=='BDT')
    .map(([currency,value])=>bn(value)+' '+esc(currency)).join(' + ') : '';
  const notes = [];
  if (d.bookProfit===null) {
    const issues={missing:'পণ্যের ক্রয়মূল্য',partial:'আংশিক ডেলিভারি',unmatched:'কুরিয়ার পেমেন্ট',returnIssues:'রিটার্ন'};
    notes.push('লাভ–ক্ষতি পেজে '+d.issues.map(key=>issues[key]).join(', ')+' মিলিয়ে নিন।');
  }
  if (d.source==='manual') notes.push('খরচে লেখা বিজ্ঞাপনের অঙ্কই ধরা হয়েছে। Meta-র খরচ আবার কাটা হয়নি।');
  if (d.source==='book') notes.push('দোকানের খাতার হিসাব। বিজ্ঞাপনের ফল দেখতে Facebook Ads যুক্ত করুন।');
  if (d.missing) notes.push('এই দিনের পুরো রিপোর্ট পেতে Meta আপডেট চাপুন।');
  if (d.zone) notes.push('সময় অঞ্চল আলাদা। Meta-র ফল অ্যাকাউন্টের তারিখ অনুযায়ী। ঢাকার দিনের মোট বিজ্ঞাপন খরচ খাতায় লিখুন।');
  if (d.rate) notes.push('টাকায় খরচ দেখতে Facebook Ads পেজে রেট দিন।');
  if (d.legacy) notes.push('পুরোনো অর্ডারের ডেলিভারির তারিখ না থাকায় অর্ডারের তারিখ ধরা হয়েছে।');
  const date = dashboardDate(d.date,{weekday:'short',day:'numeric',month:'short'});
  const details = d.details.length<2?'':`<details class="fd-accounts"><summary>অ্যাকাউন্ট অনুযায়ী ফলাফল</summary>
    ${d.details.map(a=>`<div><b>${esc(a.name)}</b><span>${esc(a.timezone)}</span>${a.spend===null?'রিপোর্ট নেই':
        `<span>${bn(a.spend)} ${esc(a.currency)} · ক্লিক ${bn(a.clicks)} · ইমপ্রেশন ${bn(a.impressions)} · কেনাকাটা ${reported(a.purchases)} · কথোপকথন ${reported(a.messages)}</span>`}</div>`).join('')}</details>`;
  return `<div class="fd-totals">
    <div class="fd-net ${d.net<0?'fd-red':d.net>0?'fd-green':''}">
      <small>${d.source==='meta'?'আনুমানিক ':''}${label} · ${date}</small>
      <strong>${d.net===null?pending:money(Math.abs(d.net))}</strong></div>
    ${metric('ডেলিভারির বিক্রি',money(d.revenue),bn(d.delivered)+'টি অর্ডার')}
    ${metric('পণ্য ও অন্যান্য খরচ',price(d.otherCost),'রিটার্ন সমন্বয়সহ')}
    ${metric('বিজ্ঞাপন খরচ',price(spending),d.source==='manual'||d.source==='book'?'খাতায় লেখা':raw||'Meta থেকে')}
  </div>
  ${notes.length?`<p class="fd-note">${notes.join(' ')}</p>`:''}
  ${info?`<div class="fd-results">
    ${metric('Meta খরচ',d.metaSpend===null?raw:price(d.metaSpend))}
    ${metric('ইমপ্রেশন',bn(info.impressions))}
    ${metric('ক্লিক',bn(info.clicks))}
    ${metric('ক্লিকের হার',info.impressions?bn(Number((100*info.clicks/info.impressions).toFixed(2)))+'%':'—')}
    ${metric('প্রতি ক্লিক',info.clicks && d.metaSpend!==null?money(Number((d.metaSpend/info.clicks).toFixed(2))):'—')}
    ${metric('কথোপকথন',reported(info.messages))}
    ${metric('ওয়েব কেনাকাটা',reported(info.purchases))}
  </div>`:''}${details}`;
}

function bindDailyAds(panel, report) {
  const card = panel.querySelector('#faDaily');
  if (!card || card.onclick) return;
  card.onclick = async event=>{
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.faDay) {
      const day = report.days.find(d=>d.date===button.dataset.faDay);
      faSelectedDate = day===report.days[0] ? null : day.date;
      card.querySelectorAll('[data-fa-day]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
      card.querySelector('.fd-body').innerHTML=dailyAdsContent(day);
      return;
    }
    if (button.id!=='faSync' || faSyncing) return;
    faSyncing=true;
    button.disabled=true;
    card.querySelector('.fd-status').textContent='Meta থেকে তথ্য আসছে…';
    let message = 'রিপোর্ট আপডেট হয়েছে।';
    try {
      const {accounts} = await api('admin/facebook-ads');
      const errors=[];
      for (const a of accounts) {
        if (!panel.isConnected) return;
        try {
          await api('admin/facebook-ads',{action:'refresh',accountId:a.id,version:a.version});
        } catch (error) {
          errors.push(a.name+' — '+error.message);
        }
      }
      if (errors.length) message='কিছু রিপোর্ট আপডেট হয়নি। '+errors.join(' ');
    } catch (error) {
      message=error.message;
    } finally {
      faSyncing=false;
    }
    if (!panel.isConnected) return;
    await loadDashboard();
    const status = panel.querySelector('.fd-status');
    if (status) status.textContent=message;
    const sync = panel.querySelector('#faSync');
    if (sync) {
      sync.disabled=false;
      sync.focus({preventScroll:true});
    }
  };
}
