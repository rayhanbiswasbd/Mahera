'use strict';

function mountProductProfit(root) {
  const find = selector=>root.querySelector(selector);
  const amount = n=>n===null ? '—' : (n<0?'−':'')+money(Math.abs(n));
  const shade = n=>n>0?'pp-plus':n<0?'pp-minus':'';
  const margin = item=>item.net===null || !item.revenue ? null : Number((100*item.net/item.revenue).toFixed(2));
  const date = value=>dashboardDate(value,{day:'numeric',month:'short',year:'numeric'});
  const issueText = {
    missing:'পণ্যের ক্রয়মূল্য অসম্পূর্ণ।',partial:'আংশিক ডেলিভারি বাকি।',unmatched:'কুরিয়ার পেমেন্ট মিলিয়ে নিন।',
    returnIssues:'রিটার্নের হিসাব মিলিয়ে নিন।',refresh:'সব দিনের Meta রিপোর্ট পাওয়া যায়নি। প্রয়োজনে কম দিন বেছে অ্যাকাউন্ট আপডেট করুন।',
    rate:'Facebook Ads থেকে মুদ্রার রেট সেভ করুন।',zone:'Meta-র সময় অঞ্চল আলাদা। ঢাকার তারিখ ধরে বিজ্ঞাপন খরচ খাতায় লিখুন।'
  };
  let report, working=false, shown=[];
  root.innerHTML=`<div class="row between pp-title">
      <div class="row">${icon('productProfit')}<h2>পণ্যের আয় ও খরচ</h2></div>
      <button id="ppCsv" type="button" disabled>${icon('install')} CSV ডাউনলোড</button>
    </div>
    <form class="pp-range pp-box">
      <div class="row pp-presets">
        <button type="button" data-pp="today">আজ</button>
        <button type="button" data-pp="week">গত ৭ দিন</button>
        <button type="button" data-pp="month">এই মাস</button>
      </div>
      <label>শুরু<input type="date" name="from" required></label>
      <label>শেষ<input type="date" name="to" required></label>
      <button type="submit" class="primary">রিপোর্ট দেখুন</button>
    </form>
    <div id="ppInfo" role="status"></div>
    <div id="ppResults" hidden>
      <div id="ppTotals"></div>
      <div class="row between pp-title">
        <h3 id="ppCount"></h3>
        <label>সাজান
          <select id="ppSort">
            <option value="net">বেশি লাভ আগে</option>
            <option value="loss">কম লাভ আগে</option>
            <option value="revenue">বেশি বিক্রি আগে</option>
          </select>
        </label>
      </div>
      <section id="ppList" aria-label="পণ্যভিত্তিক হিসাব"></section>
      <details class="pp-method pp-box">
        <summary>লাভ কীভাবে হিসাব হয়েছে?</summary>
        <p>প্যাকেজ ও সাইজ এক করে পণ্য দেখানো হয়েছে। যে মজুত আগে এসেছে তার ক্রয়মূল্য আগে ধরা হয়। পুনরায় বিক্রিযোগ্য ফেরতের ক্ষেত্রে মূল ক্রয়মূল্য ফেরত যোগ হয়।</p>
        <p>এক অর্ডারের ছাড়, ডেলিভারি আয় ও কুরিয়ার ফি পণ্যের দামের অনুপাতে ভাগ হয়। রিফান্ড ও ফেরতের খরচ ফেরত আসা পণ্যেই ভাগ হয়। বদলি পণ্যের ক্রয়মূল্য সেই পণ্যে দেখা যায়।</p>
        <p>নির্বাচিত সময়ের সাধারণ খরচ ও বিজ্ঞাপন খরচ ডেলিভারির বিক্রি অনুযায়ী ভাগ করা হয়েছে। বিক্রি না থাকলে খরচ আলাদা থাকবে। এই ভাগ আনুমানিক।</p>
        <p>কোনো দিনে বিজ্ঞাপন খরচ খাতায় থাকলে সেটিই পুরো দিনের খরচ। বাকি দিনে সংযুক্ত Meta অ্যাকাউন্টের রিপোর্ট ও সেভ করা রেট ব্যবহার হয়। পণ্যভিত্তিক হিসাব খাতা বদলায় না।</p>
      </details>
    </div>`;
  const form=find('.pp-range'), info=find('#ppInfo'), results=find('#ppResults'), csv=find('#ppCsv');
  const fields=form.elements;
  function renderProducts() {
    const by=find('#ppSort').value;
    const rank=item=>by==='revenue'?item.revenue:item.net ?? item.bookProfit;
    shown=report.rows.slice().sort((a,b)=>{
      if(!a.slug || !b.slug) return Number(!a.slug)-Number(!b.slug);
      return (by==='loss'?1:-1)*(rank(a)-rank(b)) || b.revenue-a.revenue;
    });
    const count=shown.filter(item=>item.slug).length;
    find('#ppCount').textContent='পণ্যভিত্তিক ফল · '+bn(count)+'টি';
    find('#ppSort').disabled=count<2;
    find('#ppList').innerHTML=shown.map(item=>{
      const percent=margin(item);
      const details=[
        ['ছাড়ের আগের দাম',item.gross],['ছাড়',item.discount],['ডেলিভারি আয়',item.shipping],
        ['বিক্রির ক্রয়মূল্য',item.missing?null:item.cost],['ক্ষতি ও নষ্ট মজুত',item.loss],
        ['কুরিয়ার ফি',item.fees],['রিফান্ড',item.refunds],['রিটার্ন খরচ',item.returnExpenses],
        ['বদলি পণ্যের মূল্য',item.exchangeCost],['ফেরত মজুতের মূল্য',item.recovery],
        ['সাধারণ খরচের ভাগ',item.expenses],['খাতার বিজ্ঞাপন',item.ads],['খাতা অনুযায়ী লাভ',item.bookProfit],
        ['অতিরিক্ত Meta খরচ',item.meta]
      ];
      return `<details class="pp-item pp-box">
        <summary>
          <span class="pp-name"><b>${esc(item.product)}</b>
            <small>${!item.slug?'সাধারণ খরচ':bn(item.units)+'টি ডেলিভারি'}${item.missing?' · '+bn(item.missing)+'টির ক্রয়মূল্য নেই':''}${item.partial?' · আংশিক ডেলিভারি':''}</small>
          </span>
          <span><small>বিক্রি</small><b>${amount(item.revenue)}</b></span>
          <span><small>সরাসরি খরচ</small><b>${amount(item.missing?null:item.direct)}</b></span>
          <span class="pp-net ${shade(item.net)}"><small>নিট লাভ</small><b>${amount(item.net)}</b>${percent!==null?`<small>${bn(percent)}%</small>`:''}</span>
          ${icon('right')}
        </summary>
        <dl>${details.map(([title,value])=>`<div><dt>${title}</dt><dd>${amount(value)}</dd></div>`).join('')}</dl>
      </details>`;
    }).join('') || '<p class="pp-box muted">এই সময়ে কোনো বিক্রি বা খরচ নেই।</p>';
  }
  function render() {
    const r=report;
    fields.from.value=r.from;
    fields.to.value=r.to;
    fields.from.max=fields.to.max=r.today;
    fields.from.min=fields.to.min='1900-01-01';
    const warnings=r.issues.map(key=>issueText[key]).filter(Boolean);
    if (r.legacy) warnings.push('কিছু পুরোনো অর্ডারে ডেলিভারির বদলে অর্ডারের তারিখ ধরা হয়েছে।');
    const help=r.connected ? 'Meta রিপোর্টের সর্বশেষ সিঙ্ক '+date(r.checkedAt)+'।' : 'Meta সংযুক্ত নেই। শুধু খাতায় লেখা বিজ্ঞাপন খরচ ধরা হয়েছে।';
    find('#ppTotals').innerHTML=`<div class="row between pp-line"><strong>${date(r.from)} – ${date(r.to)}</strong><small>ঢাকা সময়</small></div>
      <div class="pp-stats pp-box">
      ${[['ডেলিভারির বিক্রি',r.revenue],['খাতা অনুযায়ী লাভ',r.bookProfit],['অতিরিক্ত Meta খরচ',r.meta],['আনুমানিক নিট লাভ',r.net]]
        .map(([label,value],i)=>`<div><small>${label}</small><strong class="${i===3?shade(value):''}">${amount(value)}</strong></div>`).join('')}
      </div>
      <p class="pp-caption">সাধারণ খরচ ${amount(r.expenses)} · খাতার বিজ্ঞাপন ${amount(r.ads)}। ${help}</p>
      ${warnings.length?`<p class="pp-warning">${warnings.join(' ')} ${r.net===null?'অসম্পূর্ণ হিসাবের ফল ‘—’ দেখানো হয়েছে।':''}</p>`:''}`;
    renderProducts();
  }
  async function request(from='',to='') {
    if(working) return;
    working=true;
    root.setAttribute('aria-busy','true');
    form.querySelectorAll('button,input').forEach(el=>el.disabled=true);
    csv.disabled=true;
    info.textContent='হিসাব আসছে…';
    try {
      const data=await api('admin/product-profit'+(from?'?'+new URLSearchParams({from,to}):''));
      if(!root.isConnected) return;
      report=data;
      render();
      results.hidden=false;
      info.textContent='';
    } catch(e) {
      info.textContent=e.message;
      results.hidden=true;
    } finally {
      working=false;
      root.setAttribute('aria-busy','false');
      form.querySelectorAll('button,input').forEach(el=>el.disabled=false);
      csv.disabled=results.hidden || !shown.length;
    }
  }
  form.onsubmit=e=>{
    e.preventDefault();
    if (fields.from.value>fields.to.value) {
      info.textContent='শেষের তারিখ শুরুর আগে হতে পারে না।';
      fields.to.focus();
      return;
    }
    request(fields.from.value,fields.to.value);
  };
  form.onclick=e=>{
    const key=e.target.closest('[data-pp]')?.dataset.pp;
    if (!key) return;
    if (!report) return request();
    const to=report.today;
    request(key==='today'?to:key==='week'?report.week:to.slice(0,8)+'01',to);
  };
  find('#ppSort').onchange=renderProducts;
  csv.onclick=()=>downloadCsv('mahera-product-profit-'+report.from+'-'+report.to+'.csv',
    ['পণ্য','পণ্য কোড','পরিমাণ','দাম','ছাড়','ডেলিভারি আয়','বিক্রি','ক্রয়মূল্য','ক্ষতি','কুরিয়ার ফি','রিফান্ড','ফেরতের খরচ','বদলি','ফেরত মজুত','সাধারণ খরচ','খাতার বিজ্ঞাপন','খাতার লাভ','অতিরিক্ত Meta খরচ','নিট লাভ','লাভ %','অজানা ক্রয়মূল্যের পরিমাণ','আংশিক পরিমাণ'],
    shown.map(r=>[r.product,r.slug,r.units,r.gross,r.discount,r.shipping,r.revenue,r.missing?null:r.cost,r.loss,r.fees,r.refunds,r.returnExpenses,r.exchangeCost,r.recovery,r.expenses,r.ads,r.bookProfit,r.meta,r.net,margin(r),r.missing,r.partial]));
  request();
}
