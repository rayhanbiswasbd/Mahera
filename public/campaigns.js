'use strict';

function adWarningText(row,watch,currency) {
  return row.warnings.map(code=>code==='roas'
    ? `ROAS ${bn(row.roas)}× · ন্যূনতম ${bn(watch.minRoas)}×`
    : `CPO ${bn(row.cpo)} ${esc(currency)} · সীমা ${bn(watch.maxCpo)} ${esc(currency)}`).join(' / ');
}

function campaignAlertSummary(watch,currency) {
  const latest=watch.latest;
  const time=v=>new Date(v).toLocaleString('bn-BD',{timeZone:'Asia/Dhaka',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
  const lines=[];
  if (watch.overBudget) {
    lines.push(`<p>দৈনিক বাজেট ছাড়িয়েছে। খরচ ${bn(watch.spent)} ${esc(currency)} · বাজেট ${bn(watch.budget)} ${esc(currency)}
      <small>· ${time(watch.checkedAt)} ঢাকা</small></p>`);
  }
  if (latest?.count) {
    lines.push(`<p>${bn(latest.count)}টি ক্যাম্পেইন দেখে নিন। ${esc(latest.from)} – ${esc(latest.to)}
      <small>· ${time(latest.checkedAt)} ঢাকা</small></p>
      <ul>${latest.items.map(item=>`<li>${esc(item.name)} · ${adWarningText(item,watch,currency)}</li>`).join('')}</ul>`);
  }
  return lines.length ? `<div class="cr-note cr-alert">${lines.join('')}</div>` : '';
}

function campaignMargin(row) {
  const c=row.costs;
  if (!c) return '';
  const incomplete=[];
  if (c.missing) incomplete.push(`${bn(c.missing)}টি পিসের ক্রয়মূল্য বাকি`);
  if (c.partial) incomplete.push('আংশিক ডেলিভারি অসম্পূর্ণ');
  if (c.mismatch) incomplete.push('রিটার্নের অবস্থা মিলছে না');
  if (row.spendBdt==null) incomplete.push('টাকার রেট বা সময় অঞ্চল যাচাই করুন');
  if (c.awaitingFees) incomplete.push(`${bn(c.awaitingFees)}টি বুকিংয়ের কুরিয়ার ফি খাতায় নেই`);
  const signed=n=>n==null?'—':(n<0?'−':'')+money(Math.abs(n));
  const parts=[
    ['ডেলিভারির মূল্য',row.shop.revenue],['বিক্রির ক্রয়মূল্য',-c.cost],
    ['কুরিয়ার ফি',-c.fees],['রিফান্ড',-c.refunds],['ফেরতের খরচ',-c.returnExpenses],
    ['নষ্ট বা হারানো পণ্য',-c.loss],['বদলি পণ্য',-c.exchangeCost],['ফেরত মজুতের মূল্য',c.recovery],
    ['Meta খরচ',row.spendBdt==null?null:-row.spendBdt]
  ];
  return `<div class="cr-profit">
    <details><summary>ক্যাম্পেইনের লাভ <b class="${row.profit==null?'':row.profit<0?'cr-neg':'cr-pos'}">${signed(row.profit)}</b></summary>
    <dl>${parts.map(([label,n])=>`<div><dt>${label}</dt><dd>${signed(n)}</dd></div>`).join('')}</dl></details>
    ${incomplete.length?`<small>${incomplete.join(' · ')}</small>`:''}
  </div>`;
}

async function mountCampaigns(root) {
  const route='admin/campaigns';
  const toolbar=`<div class="row between cr-heading">
    <div><h2>বিজ্ঞাপনের ফলাফল</h2><p class="muted">ক্যাম্পেইন ধরে খরচ, কেনাকাটা ও ডেলিভারি মিলিয়ে দেখুন।</p></div>
    <div class="row"><button type="button" data-view="utm">${icon('utm')} UTM লিংক</button>
    <button type="button" data-view="facebookAds">${icon('facebookAds')} Facebook Ads</button></div>
  </div>`;
  root.innerHTML=toolbar+'<p role="status">অ্যাকাউন্ট খোঁজা হচ্ছে…</p>';
  let data;
  try {
    data=await api(route);
  } catch (e) {
    root.innerHTML=toolbar+`<p role="alert">${esc(e.message)}</p><button type="button" data-view="campaigns">আবার চেষ্টা করুন</button>`;
    return;
  }
  if (!root.isConnected) return;
  const {today,accounts}=data;
  if (!accounts.length) {
    root.innerHTML=toolbar+`<section class="cr-box cr-empty">${icon('campaigns')}
      <h3>প্রথমে বিজ্ঞাপন অ্যাকাউন্ট যুক্ত করুন</h3>
      <p>Facebook Ads পেজে Ad Account ID এবং ads_read টোকেন দিয়ে অ্যাকাউন্ট যুক্ত করলে এখানে রিপোর্ট দেখতে পারবেন।</p>
      <button type="button" class="primary" data-view="facebookAds">অ্যাকাউন্ট যুক্ত করুন ${icon('right')}</button></section>`;
    return;
  }
  root.innerHTML=toolbar+`<section class="cr-box">
    <form id="campaignFilter">
      <label class="col">বিজ্ঞাপন অ্যাকাউন্ট<select name="account">${accounts.map(a=>`<option value="${esc(a.id)}">${esc(a.id)} · ${esc(a.currency)}</option>`).join('')}</select></label>
      <label class="col">শুরু<input type="date" name="from" required max="${today}"></label>
      <label class="col">শেষ<input type="date" name="to" required max="${today}"></label>
      <button class="primary" type="submit">${icon('refresh')} রিপোর্ট দেখুন</button>
    </form>
    <small id="crAccount"></small>
    <div class="row between cr-range">
      <div class="row" aria-label="দ্রুত তারিখ নির্বাচন">${[1,7,30].map(n=>`<button type="button" data-cr-range="${n}">${n===1?'আজ':'গত '+bn(n)+' দিন'}</button>`).join('')}</div>
      <small>সর্বোচ্চ ৯০ দিন · Meta অ্যাকাউন্টের সময় অনুযায়ী</small>
    </div>
    <details class="cr-watch">
      <summary>স্মার্ট বিজ্ঞাপন সতর্কতা <small id="crEnabled"></small></summary>
      <form id="crLimits" autocomplete="off">
        <label class="col">দৈনিক বাজেট <span></span><input name="budget" inputmode="decimal" placeholder="যেমন ৫০" maxlength="12"></label>
        <label class="col">ন্যূনতম ROAS <span>গুণ</span><input name="minRoas" inputmode="decimal" placeholder="যেমন ৩" maxlength="12"></label>
        <label class="col">সর্বোচ্চ CPO <span></span><input name="maxCpo" inputmode="decimal" placeholder="যেমন ১০" maxlength="12"></label>
        <button type="submit">সীমা সেভ করুন</button>
      </form>
      <p>দৈনিক বাজেট পুরো অ্যাকাউন্টের। Facebook Ads আপডেট করলে আজকের খরচ মিলবে। রিপোর্ট খুললে নির্বাচিত সময়ের প্রতিটি ক্যাম্পেইনের Meta ROAS ও CPO যাচাই হয়। তথ্য না এলে ওই অনুপাত যাচাই হয় না।</p>
      <p>সতর্কতা এখানেই ও নোটিফিকেশনে দেখবেন। বিজ্ঞাপন বদলাবে না। কোনো সীমা বন্ধ করতে ঘরটি খালি রেখে সেভ করুন।</p>
      <p id="crSaved" role="status"></p>
    </details>
    <div id="crWarnings" role="status"></div>
  </section>
  <p id="crStatus" role="status">নির্বাচিত সময়ের তথ্য আনতে রিপোর্ট দেখুন চাপুন।</p>
  <div id="crOutput"></div>
  <details class="cr-box cr-guide"><summary>ROAS ও প্রতি অর্ডারের খরচ কীভাবে হিসাব হয়?</summary>
    <p>Meta-র ওয়েব কেনাকাটার মূল্য ÷ বিজ্ঞাপনের খরচ = ROAS। ৪× মানে প্রতি ১ টাকা খরচে ৪ টাকার কেনাকাটা। বিজ্ঞাপন খরচ ÷ ওয়েব কেনাকাটার সংখ্যা = প্রতি অর্ডারের খরচ (CPO)।</p>
    <p>দোকানের জন্য লিংকে <b>utm_id</b> হিসেবে সংশ্লিষ্ট ক্যাম্পেইনের ID দিন। অর্ডার দেওয়ার তারিখ ধরে ওই ID-তে মেলা অর্ডার দেখা যায়। দোকানের CPO-তে সব মেলা অর্ডার এবং ROAS-এ শুধু এখন ডেলিভারি হওয়া অর্ডারের মূল্য ধরা হয়। এতে চার্জ ও ছাড় অন্তর্ভুক্ত, পরবর্তী রিফান্ড বাদ যায়নি।</p>
    <p>একই ID-তে মেলা অর্ডারের ডেলিভারি মূল্য থেকে বিক্রীত পণ্যের ক্রয়মূল্য, কুরিয়ার ফি, ক্ষতি, রিফান্ড, ফেরতের খরচ, বদলি পণ্য ও Meta খরচ বাদ যায়। বিক্রিযোগ্য ফেরত পণ্যের ক্রয়মূল্য যোগ হয়। খাতায় নথিভুক্ত পরবর্তী সমন্বয়ও ধরা হয়।</p>
    <p>Meta ও দোকানের হিসাব আলাদা উৎসের। দুটি যোগ করা হয় না। ফল না এলে বা ভাগ করা সম্ভব না হলে ‘—’ দেখায়। লাভ জানতে পণ্যভিত্তিক লাভ দেখুন।</p>
  </details>`;
  const form=root.querySelector('form'), fields=form.elements;
  const out=root.querySelector('#crOutput'), status=root.querySelector('#crStatus');
  const presets=root.querySelectorAll('[data-cr-range]');
  const ago=n=>new Date(Date.parse(today)-(n-1)*86400000).toISOString().slice(0,10);
  let busy=false;
  const limits=root.querySelector('#crLimits'), saved=root.querySelector('#crSaved');
  const keys=['budget','minRoas','maxCpo'];
  let selected;
  function showWatch(a) {
    const w=a.watch;
    root.querySelector('#crWarnings').innerHTML=campaignAlertSummary(w,a.currency);
    root.querySelector('#crEnabled').textContent=w.revision?'চালু':'বন্ধ';
    if (selected===a.id) return;
    selected=a.id;
    saved.textContent='';
    for (const key of keys) {
      const field=limits.elements[key];
      field.value=w[key]??'';
      if (key!=='minRoas') field.closest('label').querySelector('span').textContent=a.currency;
    }
  }
  const lock=value=>[...form.elements,...presets,...limits.elements].forEach(el=>el.disabled=value);
  limits.onsubmit=async event=>{
    event.preventDefault();
    if (busy) return;
    const a=accounts.find(a=>a.id===fields.account.value);
    const body={action:'limits',accountId:a.id,version:a.version,revision:a.watch.revision};
    for (const key of keys) {
      const field=limits.elements[key], value=field.value.trim().replace(/[০-৯]/g,c=>'০১২৩৪৫৬৭৮৯'.indexOf(c));
      if (value && (!/^\d{1,9}(?:\.\d{1,2})?$/.test(value) || Number(value)<=0)) {
        saved.textContent='ধনাত্মক সংখ্যা লিখুন। দশমিকের পরে সর্বোচ্চ দুই ঘর রাখুন।';
        field.focus();
        return;
      }
      body[key]=value||null;
    }
    busy=true;
    lock(true);
    saved.textContent='সেভ হচ্ছে…';
    try {
      const result=await api(route,body);
      if (!root.isConnected) return;
      a.watch=result.watch;
      selected=null;
      reset();
      saved.textContent=a.watch.revision?'সীমা সেভ হয়েছে। নতুন ফল পেতে রিপোর্ট দেখুন।':'সতর্কতা বন্ধ হয়েছে।';
    } catch(error) {
      saved.textContent=error.message;
    } finally {
      lock(false);
      busy=false;
    }
  };
  function reset() {
    const current=accounts.find(a=>a.id===fields.account.value);
    showWatch(current);
    root.querySelector("#crAccount").textContent=current.name+" · "+current.timezone;
    out.replaceChildren();
    status.textContent='নির্বাচিত সময়ের তথ্য আনতে রিপোর্ট দেখুন চাপুন।';
    status.classList.remove('cr-error');
    presets.forEach(b=>b.setAttribute('aria-pressed',String(fields.from.value===ago(Number(b.dataset.crRange)) && fields.to.value===today)));
  }
  function range(n) {
    fields.from.value=ago(n);
    fields.to.value=today;
    reset();
  }
  presets.forEach(b=>b.onclick=()=>range(Number(b.dataset.crRange)));
  form.oninput=reset;
  range(7);
  form.onsubmit=async e=>{
    e.preventDefault();
    if (busy) return;
    const a=accounts.find(a=>a.id===fields.account.value);
    const from=fields.from.value,to=fields.to.value;
    if (from>to || Date.parse(to)-Date.parse(from)>=90*86400000) {
      status.textContent='শুরু ও শেষ তারিখ ঠিক করে সর্বোচ্চ ৯০ দিন বাছুন।';
      status.classList.add('cr-error');
      return;
    }
    busy=true;
    out.replaceChildren();
    status.textContent='Meta থেকে রিপোর্ট আসছে…';
    status.classList.remove('cr-error');
    lock(true);
    try {
      const report=await api(route,{accountId:a.id,version:a.version,from,to});
      if (!root.isConnected) return;
      status.textContent=dashboardDate(from,{day:'numeric',month:'short',year:'numeric'})+' – '+
        dashboardDate(to,{day:'numeric',month:'short',year:'numeric'})+' · '+report.timezone+
        ' · '+bn(report.rows.length)+'টি ক্যাম্পেইন';
      a.watch=report.watch;
      showWatch(a);
      renderCampaigns(out,report);
    } catch (error) {
      status.textContent=error.message;
      status.classList.add('cr-error');
    } finally {
      lock(false);
      busy=false;
    }
  };
}

function renderCampaigns(out,report) {
  const {rows,currency,totals:t,aligned,rate}=report;
  if (!rows.length) {
    out.innerHTML='<p class="cr-box">এই সময়ে কোনো ক্যাম্পেইনের ফল পাওয়া যায়নি। অন্য সময় বেছে দেখুন।</p>';
    return;
  }
  const fmt=n=>n==null?'—':bn(n);
  const ratio=n=>n==null?'—':fmt(n)+'×';
  const cost=n=>n==null?'—':currency==='BDT'?money(n):fmt(n)+' '+esc(currency);
  const bdt=n=>n==null?'—':money(n);
  const cell=(title,value,detail='')=>`<div><small>${title}</small><strong>${value}</strong>${detail?`<small>${detail}</small>`:''}</div>`;
  const shop=s=>`<div class="cr-shop">
    <b>দোকান · UTM</b>
    ${s.shop ? `<span>অর্ডার ${bn(s.shop.orders)} · ডেলিভারি ${bn(s.shop.delivered)} · বাতিল ${bn(s.shop.cancelled)}</span>
      <span>ডেলিভারির মূল্য ${bdt(s.shop.revenue)}</span>
      <span>ROAS ${ratio(s.shopRoas)} · CPO ${bdt(s.shopCpo)}</span>` : '<span>এই ID দিয়ে অর্ডার পাওয়া যায়নি।</span>'}
  </div>`;
  out.innerHTML=`<section class="cr-box cr-summary">
    <h3>Meta · সব ক্যাম্পেইন</h3>
    <div class="cr-stats">
      ${cell('বিজ্ঞাপনে খরচ',cost(t.spend),currency!=='BDT' && t.spendBdt!==null?'প্রায় '+bdt(t.spendBdt):'')}
      ${cell('ওয়েব কেনাকাটা',fmt(t.purchases))}
      ${cell('কেনাকাটার মূল্য',cost(t.value))}
      ${cell('ROAS',ratio(t.roas))}
      ${cell('প্রতি অর্ডারে খরচ',cost(t.cpo))}
    </div>
    ${shop(t)}${campaignMargin(t)}
    <p class="cr-explain">${bn(rows.filter(row=>row.shop).length)}টি ক্যাম্পেইনে UTM অর্ডার মিলেছে। মোট ফলে সব ক্যাম্পেইনের বিজ্ঞাপন খরচ একবার ধরা হয়েছে। শুধু মেলা অর্ডারের বর্তমান বিক্রি ও নথিভুক্ত সরাসরি খরচ ধরা হয়। সাধারণ খরচ অন্তর্ভুক্ত নেই।</p>
    ${!aligned?'<p class="cr-note">সময় অঞ্চল ঢাকার সঙ্গে মেলেনি। দোকানের অনুপাত গণনা করা হয়নি।</p>':
       !rate?'<p class="cr-note">দোকানের অনুপাত দেখতে Facebook Ads পেজে টাকার রেট দিন।</p>':''}
  </section>
  <div class="row between cr-controls">
    <input type="search" aria-label="ক্যাম্পেইন খুঁজুন" placeholder="নাম বা ID দিয়ে খুঁজুন">
    <div class="row">
      <select aria-label="ক্যাম্পেইন সাজান"><option value="spend">বেশি খরচ আগে</option><option value="profit">বেশি লাভ আগে</option><option value="roas">বেশি ROAS আগে</option>
        <option value="cpo">কম CPO আগে</option><option value="purchases">বেশি কেনাকাটা আগে</option></select>
      <button type="button" id="crCsv">CSV ডাউনলোড</button>
    </div>
  </div>
  <div class="cr-cards"></div>`;
  const search=out.querySelector('input'), sort=out.querySelector('select'), csv=out.querySelector('#crCsv');
  const visible=()=>{
    const term=search.value.trim().toLowerCase(),name=sort.value;
    return rows.filter(r=>r.id.includes(term)||r.name.toLowerCase().includes(term))
      .sort((a,b)=>a[name]==null ? (b[name]==null?0:1) : b[name]==null ? -1 :
        (name==='cpo'?1:-1)*(a[name]-b[name]));
  };
  function draw() {
    const list=visible();
    csv.disabled=!list.length;
    out.querySelector('.cr-cards').innerHTML=list.map(r=>`<article class="cr-box cr-row">
      <div class="row between"><div><h3>${esc(r.name)}</h3><small>ID ${esc(r.id)}</small></div>
        <div class="cr-badge">ROAS ${ratio(r.roas)}</div></div>
      <div class="cr-columns">
        ${cell('খরচ',cost(r.spend))}${cell('ওয়েব কেনাকাটা',fmt(r.purchases))}
        ${cell('কেনাকাটার মূল্য',cost(r.value))}${cell('CPO',cost(r.cpo))}
        ${cell('ইমপ্রেশন',fmt(r.impressions))}${cell('ক্লিক',fmt(r.clicks))}
      </div>${shop(r)}${campaignMargin(r)}
      ${r.warnings.length?`<p class="cr-note">${adWarningText(r,report.watch,currency)}</p>`:''}
    </article>`).join('') || '<p>এই নামে বা ID-তে ক্যাম্পেইন নেই।</p>';
  }
  search.oninput=sort.onchange=draw;
  csv.onclick=()=>downloadCsv('campaigns-'+report.from+'-'+report.to+'.csv',
    ['Campaign ID','Campaign','Currency','Spend','Impressions','Clicks','Website purchases','Purchase value','ROAS','CPO',
      'Spend BDT','UTM orders','Delivered','Delivered value BDT','UTM ROAS','UTM CPO BDT',
      'FIFO BDT','Courier fees BDT','Loss BDT','Refunds BDT','Return expenses BDT','Replacement BDT',
      'Recovered cost BDT','Unpriced units','Unsettled partial','Campaign profit BDT','Alert flags'],
    visible().map(r=>[r.id,r.name,currency,r.spend,r.impressions,r.clicks,r.purchases,r.value,r.roas,r.cpo,
      r.spendBdt,r.shop?.orders,r.shop?.delivered,r.shop?.revenue,r.shopRoas,r.shopCpo,
      r.costs?.cost,r.costs?.fees,r.costs?.loss,r.costs?.refunds,r.costs?.returnExpenses,r.costs?.exchangeCost,
      r.costs?.recovery,r.costs?.missing,r.costs?.partial,r.profit,r.warnings.join(' ')]));
  draw();
}
