'use strict';

function mountReturnAnalytics(root) {
  const tabs={product:'পণ্য',size:'প্যাকেজ ও সাইজ',district:'জেলা',zone:'এলাকা',campaign:'ক্যাম্পেইন'};
  root.innerHTML=`<div class="row between">
    <div><h2>ফেরত, বদল ও বাতিল</h2><p class="muted">অর্ডার দেওয়ার তারিখ ধরে বর্তমান অবস্থা দেখুন।</p></div>
    <div class="row"><button type="button" data-view="returns">রিটার্ন ও এক্সচেঞ্জ</button>
      <button id="raCsv" disabled>CSV ডাউনলোড</button></div>
    </div>
    <form class="ra-panel" id="raDates">
      <label class="col">শুরু<input name="from" required type="date"></label>
      <label class="col">শেষ<input name="to" required type="date"></label>
      <button class="primary" type="submit">রিপোর্ট দেখুন</button>
    </form>
    <div role="status" id="raStatus"></div>
    <section id="raData" hidden>
      <div id="raStats"></div><div class="ra-panel">
      <div id="raCosts"></div><p id="raPending"></p></div>
      <div class="ra-panel">
        <div id="raTabs">${Object.entries(tabs).map(([id,label])=>`<button type="button" data-ra="${id}">${label}</button>`).join('')}</div>
        <div class="ra-tools"><input id="raQuery" type="search" placeholder="নাম বা ID দিয়ে খুঁজুন" aria-label="রিপোর্টে খুঁজুন">
          <select id="raSort" aria-label="তালিকা সাজান"><option value="returned">বেশি ফেরত আগে</option>
          <option value="rate">ফেরতের হার বেশি আগে</option><option value="cancelled">বেশি বাতিল আগে</option>
          <option value="exchange">বেশি বদল আগে</option><option value="loss">বেশি ক্ষতি আগে</option><option value="orders">বেশি অর্ডার আগে</option></select></div>
        <div id="raList"></div>
      </div>
      <details class="ra-panel"><summary>হিসাব কীভাবে হয়?</summary>
        <p>একটি বিভাগে একই অর্ডার একবার গণনা হয়। একাধিক পণ্যের অর্ডার একাধিক সারিতে আসতে পারে। প্রতি সারির হার সেই সারির মোট অর্ডারের ওপর।</p>
        <p>ফেরতের মধ্যে কুরিয়ার থেকে ফেরত, সম্পন্ন রিটার্ন ও আংশিক ডেলিভারিতে ফেরত আসা পণ্য আছে। বদল আলাদা। একই অর্ডারে ফেরত ও বদল দুটোই থাকতে পারে।</p>
        <p>বাতিল অর্ডারের মূল্য সম্ভাব্য বিক্রি। সম্পন্ন আবেদনের রিফান্ড, সমন্বয় করা অতিরিক্ত খরচ ও ক্ষতিগ্রস্ত পিস আলাদা দেখানো হয়। প্রতিটি সারির নথিভুক্ত ক্ষতিতে নষ্ট পণ্যের মূল ক্রয়মূল্য ও ফেরতের অতিরিক্ত খরচ রয়েছে। একাধিক পণ্যে খরচ ফেরত পিসের অনুপাতে ভাগ হয়। অজানা ক্রয়মূল্যে ‘—’ দেখায়। লাভের হিসাব দেখতে পণ্যভিত্তিক লাভ খুলুন।</p>
        <p>জেলা ঠিকানার শেষে বা জেলা ঘরে লেখা নাম মিলিয়ে দেখায়। অস্পষ্ট হলে ‘জেলা অজানা’ দেখবেন। ক্যাম্পেইন মেলে অর্ডারের UTM ট্যাগ থেকে।</p>
      </details>
    </section>`;
  const q=s=>root.querySelector(s), form=q('form'), data=q('#raData'), status=q('#raStatus');
  const csv=q('#raCsv'), search=q('#raQuery'), sort=q('#raSort');
  const rate=(n,d)=>d?Math.round(n*10000/d)/100:0;
  let report,group='product',visible=[];
  const metric=(label,value,percent='')=>`<div><small>${label}</small><strong>${value}</strong>${percent?`<small>${percent}</small>`:''}</div>`;
  const loss=(label,value,n)=>metric(label,bn(value),n?bn(rate(value,n))+'%':'');
  function draw() {
    if (!report) return;
    const term=search.value.trim().toLowerCase();
    const score=r=>sort.value==='rate'?rate(r.returned,r.orders):(r[sort.value]??-1);
    visible=report.groups[group].filter(r=>r.label.toLowerCase().includes(term)).sort((a,b)=>score(b)-score(a)||b.orders-a.orders);
    for (const button of root.querySelectorAll('[data-ra]')) button.setAttribute('aria-pressed',String(button.dataset.ra===group));
    csv.disabled=!visible.length;
    q('#raList').innerHTML=visible.map(r=>`<article class="ra-item"><div><h3>${esc(r.label)}</h3><small>নথিভুক্ত ক্ষতি ${r.loss==null?'—':money(r.loss)}</small></div>
      ${metric('অর্ডার',bn(r.orders))}${loss('ফেরত',r.returned,r.orders)}
      ${metric('বদল',bn(r.exchange))}${loss('বাতিল',r.cancelled,r.orders)}</article>`).join('')||'<p>কোনো অর্ডার পাওয়া যায়নি।</p>';
  }
  async function loadReport(query='') {
    report=null;
    data.hidden=true;
    csv.disabled=true;
    status.textContent='হিসাব হচ্ছে…';
    Array.from(form.elements).forEach(i=>i.disabled=true);
    try {
      report=await api('admin/return-analytics'+query);
      if (!root.isConnected) return;
      for (const name of ['from','to']) {
        form.elements[name].value=report[name];
        form.elements[name].max=report.today;
      }
      const s=report.summary;
      status.textContent='ঢাকা সময় · '+report.from+' – '+report.to;
      q('#raStats').innerHTML=metric('মোট অর্ডার',bn(s.orders))+loss('ফেরত',s.returned,s.orders)+
        metric('বদল',bn(s.exchange))+loss('বাতিল',s.cancelled,s.orders);
      q('#raCosts').innerHTML=metric('বাতিলের মূল্য',money(s.cancelledValue))+metric('ফেরত টাকা',money(s.refund))+
        metric('অতিরিক্ত খরচ',money(s.expense))+metric('ক্ষতিগ্রস্ত পিস',bn(s.damage),s.damageCost===null?'ক্রয়মূল্য অজানা':'ক্রয়মূল্য '+money(s.damageCost));
      q('#raPending').textContent=s.unposted?bn(s.unposted)+'টি সম্পন্ন আবেদন খাতায় সমন্বয় বাকি। খরচ ও ক্ষতির হিসাব অসম্পূর্ণ।':'';
      data.hidden=false;
      draw();
    } catch(e) {status.textContent=e.message;}
    finally {Array.from(form.elements).forEach(i=>i.disabled=false);}
  }
  root.querySelectorAll('[data-ra]').forEach(b=>b.onclick=()=>{group=b.dataset.ra;search.value='';draw();});
  search.oninput=sort.onchange=draw;
  form.oninput=()=>{data.hidden=true;csv.disabled=true;status.textContent='নতুন তারিখের জন্য রিপোর্ট দেখুন চাপুন।';};
  form.onsubmit=e=>{e.preventDefault();loadReport('?'+new URLSearchParams(new FormData(form)));};
  csv.onclick=()=>downloadCsv('returns-'+group+'-'+report.from+'-'+report.to+'.csv',
    [tabs[group],'Orders','Returns','Return %','Exchanges','Cancelled','Cancelled %','Recorded damage and extra return costs BDT'],
    visible.map(r=>[r.label,r.orders,r.returned,rate(r.returned,r.orders),r.exchange,r.cancelled,rate(r.cancelled,r.orders),r.loss]));
  loadReport();
}
