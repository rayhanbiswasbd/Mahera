'use strict';

function mountUtm(root) {
  const labels = {source:'উৎস',medium:'মাধ্যম',campaign:'ক্যাম্পেইন',id:'ক্যাম্পেইন ID',content:'বিজ্ঞাপনের ধরন',term:'কিওয়ার্ড'};
  const placeholders = {source:'facebook',medium:'paid_social',campaign:'eid-offer',id:'120123456789012345',content:'video-1',term:'abaya'};
  const products = saved.products.filter(p=>p.active);
  const find = s=>root.querySelector(s);
  root.innerHTML=`<div class="row between ut-head">
      <div class="row"><i>${icon('utm')}</i><div><h2>প্রচারের লিংক ও অর্ডার</h2>
        <small>কোন লিংক থেকে কত অর্ডার ও বিক্রি হয়েছে দেখুন।</small></div></div>
      <button type="button" id="utToggle" class="primary" aria-expanded="false" aria-controls="utBuilder">${icon('add')} UTM লিংক তৈরি করুন</button>
    </div>
    <form id="utBuilder" class="ut-card" hidden autocomplete="off">
      <h3>লিংকের গন্তব্য ও প্রচারের তথ্য</h3>
      <div class="ut-fields">
        <label class="col">গন্তব্য
          <select name="slug"><option value="">হোমপেজ</option>
          ${products.map(p=>`<option value="${esc(p.slug)}">${esc(p.name)}</option>`).join('')}</select></label>
        ${Object.entries(labels).map(([key,title])=>{
          const required=['source','medium','campaign'].includes(key);
          return `<label class="col">${title}${required?' *':''}
            <input name="${key}" aria-describedby="utGuide" maxlength="120" ${required?'required':''}
              placeholder="${placeholders[key]}" value="${['source','medium'].includes(key)?placeholders[key]:''}">
            <small>utm_${key}</small></label>`;
        }).join('')}
      </div>
      <small id="utGuide">* চিহ্নিত ঘরগুলো পূরণ করুন। Meta বিজ্ঞাপনের সঙ্গে মিলাতে <b>utm_id</b> ঘরে Ads Manager-এর Campaign ID দিন। ফোন নম্বর, ইমেইল বা ব্যক্তিগত তথ্য লিখবেন না।</small>
      <div class="row"><button type="submit" class="primary">লিংক তৈরি করুন</button><small role="alert" id="utError"></small></div>
      <div id="utOutput" hidden>
        <label class="col">এই লিংকটি প্রচারে ব্যবহার করুন
          <textarea rows="3" dir="ltr" readonly id="utUrl"></textarea></label>
        <div class="row"><button type="button" id="utCopy">লিংক কপি করুন</button><small role="status" id="utNotice"></small></div>
      </div>
    </form>
    <section class="ut-card">
      <form id="utRange">
        <label class="col">শুরু<input type="date" name="from" required></label>
        <label class="col">শেষ<input type="date" name="to" required></label>
        <button type="submit">${icon('refresh')} রিপোর্ট দেখুন</button>
      </form>
      <p class="muted" id="utStatus" role="status"></p>
      <div id="utReport" hidden>
        <div class="ut-filters">
          <label class="col">উৎস<select id="utSource"></select></label>
          <label class="col">খুঁজুন<input type="search" id="utSearch" placeholder="ক্যাম্পেইন, ID বা কিওয়ার্ড"></label>
        </div>
        <div id="utResults" aria-live="polite"></div>
        <small>ঢাকা সময়ে অর্ডার দেওয়ার তারিখ অনুযায়ী শুধু UTM-সহ ওয়েব অর্ডার দেখানো হচ্ছে। একই ট্যাবের সর্বশেষ ট্যাগযুক্ত লিংকটি ধরা হয়। বিক্রির অঙ্কে ডেলিভারি চার্জ ও ছাড় আছে। পরে দেওয়া রিফান্ড এখানে বাদ যায় না।</small>
      </div>
    </section>`;

  const builder=find('#utBuilder'), toggle=find('#utToggle'), output=find('#utOutput'), url=find('#utUrl');
  const error=find('#utError'), notice=find('#utNotice');
  toggle.onclick=()=>{
    builder.hidden=!builder.hidden;
    toggle.setAttribute('aria-expanded',String(!builder.hidden));
    toggle.innerHTML=builder.hidden ? icon('add')+' UTM লিংক তৈরি করুন' : icon('close')+' বন্ধ করুন';
    if (!builder.hidden) builder.elements.slug.focus();
  };
  builder.oninput=()=>{
    output.hidden=true;
    error.textContent=notice.textContent=url.value='';
  };
  builder.onsubmit=event=>{
    event.preventDefault();
    const link=new URL('/'+builder.elements.slug.value,'https://'+saved.domain);
    error.textContent=notice.textContent='';
    for (const [key,label] of Object.entries(labels)) {
      const input=builder.elements.namedItem(key), value=input.value.trim();
      if (!value && !input.required) continue;
      const compact=value.replace(/[ -]/g,'').replace(/[০-৯]/g,c=>'০১২৩৪৫৬৭৮৯'.indexOf(c));
      if (!/^[\p{L}\p{M}\p{N}_.&+() -]{1,120}$/u.test(value) || /^(?:\+?88)?01[3-9]\d{8}$/.test(compact)) {
        error.textContent=label+' ঘরে অক্ষর, সংখ্যা, স্পেস বা হাইফেন দিয়ে একটি নাম দিন। ব্যক্তিগত তথ্য এড়িয়ে চলুন।';
        input.focus();
        return;
      }
      link.searchParams.set('utm_'+key,value);
    }
    output.hidden=false;
    url.value=link.href;
    url.focus();
    url.select();
  };
  find('#utCopy').onclick=async()=>{
    try {
      await navigator.clipboard.writeText(url.value);
      notice.textContent='লিংক কপি হয়েছে।';
    } catch {
      url.focus();
      url.select();
      notice.textContent='লিংকটি বাছাই করা আছে। কপি অপশনটি ব্যবহার করুন।';
    }
  };

  const range=find('#utRange'), report=find('#utReport'), status=find('#utStatus');
  const source=find('#utSource'), search=find('#utSearch'), results=find('#utResults');
  let rows=[],offset=0;
  const cell=(key,value)=>`<div><dt>${key}</dt><dd>${value}</dd></div>`;
  const keys={orders:'অর্ডার',delivered:'ডেলিভারি',cancelled:'বাতিল',revenue:'ডেলিভারির বিক্রি'};
  const metrics=r=>Object.entries(keys).map(([key,title])=>cell(title,key==='revenue'?money(r[key]):bn(r[key]))).join('');
  function render() {
    const text=search.value.trim().toLowerCase();
    const list=rows.filter(r=>(!source.value || r.source===source.value)
      && [r.campaign,r.campaignId,r.source,r.medium,r.term,r.content].some(v=>v.toLowerCase().includes(text)));
    const totals={orders:0,delivered:0,cancelled:0,revenue:0};
    for (const row of list) for (const key in totals) totals[key]+=row[key];
    const limit=12;
    const group=list.slice(offset,offset+limit);
    results.innerHTML=`<dl class="ut-totals">${metrics(totals)}</dl>
      ${!group.length ? `<p class="ut-empty">${rows.length?'এই ফিল্টারে কোনো অর্ডার নেই।':'এই সময়ে UTM লিংক থেকে অর্ডার আসেনি। উপরের বাটন থেকে প্রচারের লিংক তৈরি করুন।'}</p>` : ''}
      ${group.map(r=>`<article class="ut-item">
        <div><div class="row tight">${r.source?`<b class="ut-chip">${esc(r.source)}</b>`:''}
          ${r.medium?`<small>${esc(r.medium)}</small>`:''}</div>
          <h3>${esc(r.campaign || 'ক্যাম্পেইনের নাম নেই')}</h3>
          <small>${[r.campaignId && 'ID '+r.campaignId,r.content && 'বিজ্ঞাপন '+r.content,r.term && 'কিওয়ার্ড '+r.term].filter(Boolean).map(esc).join(' · ')}</small>
        </div><dl>${metrics(r)}</dl>
      </article>`).join('')}
      ${list.length>limit ? `<div class="row between">
        <button type="button" data-ut-step="-12" ${!offset?'disabled':''}>আগের</button>
        <small>${bn(offset+1)}–${bn(offset+group.length)} / ${bn(list.length)}</small>
        <button type="button" data-ut-step="12" ${offset+group.length>=list.length?'disabled':''}>পরের</button>
      </div>` : ''}`;
  }
  source.onchange=search.oninput=()=>{offset=0;render()};
  results.onclick=e=>{
    const button=e.target.closest('[data-ut-step]');
    if (!button) return;
    offset+=Number(button.dataset.utStep);
    render();
    results.querySelector('.ut-totals').scrollIntoView({block:'center'});
    const buttonNext=results.querySelector('[data-ut-step="'+button.dataset.utStep+'"]:enabled')||results.querySelector('[data-ut-step]:enabled');
    buttonNext?.focus({preventScroll:true});
  };
  async function load(payload) {
    report.hidden=true;
    status.textContent='রিপোর্ট লোড হচ্ছে…';
    for (const el of range.elements) el.disabled=true;
    try {
      const data=await api('admin/utm',payload);
      if (!root.isConnected) return;
      rows=data.rows;
      const current=source.value;
      source.innerHTML='<option value="">সব উৎস</option>'+[...new Set(rows.map(r=>r.source).filter(Boolean))].sort()
        .map(key=>`<option value="${esc(key)}" ${key===current?'selected':''}>${esc(key)}</option>`).join('');
      for (const key of ['from','to']) {
        range.elements[key].value=data[key];
        range.elements[key].max=data.today;
      }
      offset=0;
      render();
      report.hidden=false;
      status.textContent='';
    } catch (err) {
      status.textContent=err.message;
    } finally {
      for (const el of range.elements) el.disabled=false;
    }
  }
  range.onsubmit=e=>{
    e.preventDefault();
    load(Object.fromEntries(new FormData(range)));
  };
  load({});
}
