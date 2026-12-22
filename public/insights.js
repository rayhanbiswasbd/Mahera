'use strict';

// Customer queries and profile selections stay in memory. The shared shell guards navigation.
function mountInsights(container, view) {
  container.dataset.page = view;
  const action = view==='sales'?'admin/sales':'admin/clients';
  const find = selector => container.querySelector(selector);
  const pretty = day => dashboardDate(day,{day:'numeric',month:'short',year:'numeric'});
  const count = n => bn(n)+'টি';
  const rate = row => row.returnRate==null?'—':bn(row.returnRate)+'%';
  const head = (glyph,text) => `<h2>${icon(glyph)}${text}</h2>`;
  const summary = (values,boxed=true) => `<dl class="report-totals${boxed?' box':''}">${values.map(([label,value])=>
    `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
  const cell = (term,value) => `<div><dt>${term}</dt><dd>${value}</dd></div>`;
  const periods = {today:'আজ',yesterday:'গতকাল',week:'গত ৭ দিন',month:'এই মাস'};
  let search = {action:'list',q:'',page:1};
  let data;

  function table(title,headers,rows) {
    return `<table class="insight-table" aria-label="${title}">
      <thead><tr>${headers.map(text=>`<th scope="col">${text}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(row=>`<tr>${row.map((text,i)=>`<td data-label="${headers[i]}">${text}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>`;
  }

  function salesSummary() {
    const {summary:s,previous} = data;
    const range = period=>period.from===period.to ? pretty(period.from) : pretty(period.from)+' – '+pretty(period.to);
    const metric = (label,get,format,id='')=>{
      const value = get(s);
      const main = id ? `<span id="${id}">${format(value)}</span>` : format(value);
      if (!previous) return [label,main];
      const before = get(previous.summary);
      const difference = value-before;
      let trend = '';
      if (before>0 && difference) {
        const pct = Math.abs(difference)*100/before;
        const display = pct<0.1 ? '&lt;০.১' : bn(Math.round(pct*10)/10);
        trend = `<span class="${difference>0?'sales-up':'sales-down'}">${display}% ${difference>0?'বেশি':'কম'}</span>`;
      } else if (before>0) trend = '<span>অপরিবর্তিত</span>';
      return [label,main+`<small class="sales-change">${trend}<span>আগে ${format(before)}</span></small>`];
    };
    const net = row=>row.subtotal-row.discount;
    return `<section class="box" id="salesSummary">
      <div class="insight-head">
        <div>${head('sales',range(data))}
          <small id="salesPrevious">${previous?'তুলনা · '+range(previous):'আগের পুরো সময়ের তথ্য নেই।'}</small>
        </div>
        <button type="button" id="salesDownload">${icon('install')} CSV ডাউনলোড</button>
      </div>
      ${summary([
        metric('ডেলিভারি হয়েছে',row=>row.delivered,count),
        metric('বিক্রীত পণ্য',row=>row.quantity,count),
        metric('ছাড়ের পর পণ্যমূল্য',net,money),
        metric('চার্জসহ মোট বিক্রি',row=>row.revenue,money,'salesRevenue')
      ],false)}
    </section>`;
  }

  // Use the rendered snapshot, even when the owner has edited but not submitted the date inputs.
  function exportSales() {
    const {from,to,previous,days,products} = data;
    const headers = ['বিভাগ','শুরু','শেষ','বিবরণ','ডেলিভারি অর্ডার','পিস','ছাড়ের আগে পণ্যমূল্য','ছাড়',
      'ডেলিভারি চার্জ','মোট বিক্রি','আংশিক ডেলিভারি','অর্ডারের তারিখ ব্যবহৃত'];
    const total = ({from,to,summary:s},label)=>['সারাংশ',from,to,label,s.delivered,s.quantity,s.subtotal,
      s.discount,s.fee,s.revenue,s.partial,s.legacy];
    const group = (type,label,row,first=from,last=to)=>[type,first,last,label,row.delivered,row.quantity,
      '','','',row.revenue,'',''];
    const rows = [total(data,'নির্বাচিত সময়')];
    if (previous) rows.push(total(previous,'আগের সময়'));
    rows.push(group('উৎস','ওয়েব',data.web),group('উৎস','ম্যানুয়াল',data.manual));
    for (const day of days) rows.push(group('দিন','',day,day.date,day.date));
    for (const item of products) rows.push(['পণ্য',from,to,item.product,'',item.quantity,item.subtotal,'','','','','']);
    downloadCsv(`mahera-sales-${from}-${to}.csv`,headers,rows);
  }

  function salesReport() {
    const {summary:s,products,days,previous} = data;
    const max = days.reduce((n,d)=>Math.max(n,d.revenue),1);
    const dayInput = (name,title) => `<label class="col">${title}
      <input name="${name}" type="date" value="${data[name]}" min="1900-01-01" max="${data.today}" required></label>`;
    const empty = '<p class="insight-empty">এই সময়ে কোনো অর্ডার ডেলিভারি হয়নি।</p>';
    return `<div class="insight-toolbar">
      <div class="insight-presets" role="group" aria-label="সময়সীমা">
        ${Object.entries(periods).map(([key,label])=>
          `<button type="button" data-period="${key}" aria-pressed="${key===data.period}">${label}</button>`).join('')}
      </div>
      <form id="salesRange">
        ${dayInput('from','শুরু')}${dayInput('to','শেষ')}
        <button type="submit" class="primary">${icon('date')} দেখুন</button>
      </form>
    </div>
    ${salesSummary()}
    <div class="report-grid">
      <section class="insight-panel box" id="salesDays">
        <div class="insight-head">${head('profit','দিনভিত্তিক বিক্রি')}<small>${pretty(data.from)} – ${pretty(data.to)}</small></div>
        ${days.length ? `<div class="insight-scroll" tabindex="0" role="region" aria-label="ডেলিভারি হওয়া দিনের বিক্রি">
          ${days.map(row=>`<div class="insight-day">
            <div><b>${pretty(row.date)}</b><small>${count(row.delivered)} অর্ডার · ${count(row.quantity)} পণ্য</small></div>
            <progress aria-hidden="true" value="${row.revenue}" max="${max}"></progress>
            <strong>${money(row.revenue)}</strong>
          </div>`).join('')}
        </div>` : empty}
      </section>
      <section class="insight-panel box">
        <div class="insight-head">${head('wallet','বিক্রির হিসাব')}</div>
        <dl class="insight-breakdown">
          ${cell('পণ্যের দাম',money(s.subtotal))}
          ${cell('ছাড়','− '+money(s.discount))}
          ${cell('ডেলিভারি চার্জ','+ '+money(s.fee))}
          ${cell('সর্বমোট',money(s.revenue))}
        </dl>
        ${table('অর্ডারের উৎস',['উৎস','অর্ডার','মোট বিক্রি'],[
          ['ওয়েব',bn(data.web.delivered),money(data.web.revenue)],
          ['ম্যানুয়াল',bn(data.manual.delivered),money(data.manual.revenue)]
        ])}
      </section>
    </div>
    <section class="insight-panel box" id="salesProducts">
      <div class="insight-head">${head('products','পণ্যভিত্তিক বিক্রি')}<small>ছাড় ও ডেলিভারি চার্জের আগে</small></div>
      ${products.length ? table('পণ্যভিত্তিক বিক্রি',['পণ্য','পরিমাণ','পণ্যমূল্য'],
        products.map(row=>[esc(row.product),count(row.quantity),money(row.subtotal)])) : empty}
    </section>
    <div id="shopAnalysis"></div>
    <p class="insight-help">ঢাকার সময় অনুযায়ী ডেলিভারির তারিখে বিক্রি দেখানো হয়। অগ্রিম টাকা মোট বিক্রির অংশ।
      ${s.legacy?`${count(s.legacy)} পুরোনো অর্ডারের ডেলিভারির তারিখ না থাকায় অর্ডারের তারিখ ধরা হয়েছে।`:''}
      ${s.partial?`${count(s.partial)} আংশিক ডেলিভারি বিক্রিতে ধরা হয়নি।`:''}
      ${previous?.summary.legacy?`আগের সময়ে ${count(previous.summary.legacy)} অর্ডারের ক্ষেত্রে অর্ডারের তারিখ ধরা হয়েছে।`:''}
      ${previous?.summary.partial?`আগের সময়ে ${count(previous.summary.partial)} আংশিক ডেলিভারি বাদ গেছে।`:''}</p>`;
  }

  function pager(total) {
    const pages = Math.ceil(total/data.pageSize);
    return pages>1?`<div class="insight-pages">
      <button type="button" data-turn="-1" ${data.page===1?'disabled':''}>আগের</button>
      <small>${bn(data.page)} / ${bn(pages)}</small>
      <button type="button" data-turn="1" ${data.page>=pages?'disabled':''}>পরের</button>
    </div>`:'';
  }

  const help = '<p class="insight-help">মোট কেনাকাটায় ডেলিভারি হওয়া অর্ডারের চার্জসহ মূল্য দেখানো হয়। রিটার্নের হার হিসাব করা হয় ডেলিভারি হওয়া ও ফেরত আসা অর্ডারের মোট সংখ্যা থেকে।</p>';
  function customers() {
    return `${clientFilterForm(search)}
    ${summary([['মোট ক্রেতা',bn(data.total)+' জন'],['একাধিক অর্ডার',bn(data.repeatCount)+' জন'],['মোট কেনাকাটা',money(data.purchased)]])}
    <section class="insight-panel box" id="clientRows">
      <div class="insight-head">${head('user',search.q?'অনুসন্ধানের ফল':'ক্রেতার তালিকা')}<small>${clientSortText(search.sort)}</small></div>
      ${data.clients.length?table('ক্রেতার তালিকা',['ক্রেতা','সর্বশেষ অর্ডার','মোট অর্ডার','ডেলিভারি','রিটার্নের হার','কেনাকাটা'],
        data.clients.map((row,i)=>[
          `<button type="button" class="insight-link" data-client="${i}">
            <span><b>${esc(row.name)}</b><small>${esc(row.phone)}${row.blacklisted?' · <b class="customer-blocked">ব্ল্যাকলিস্টে</b>':''}</small></span>${icon('right')}
          </button>`,pretty(row.lastOrder),bn(row.orders),bn(row.delivered),rate(row),`<strong>${money(row.purchased)}</strong>`
        ])):`<p class="insight-empty">${search.segment?'এই ফিল্টারে কোনো ক্রেতা পাওয়া যায়নি।':search.q?'এই নাম বা নম্বরে ক্রেতা পাওয়া যায়নি।':search.blacklisted?'ব্ল্যাকলিস্ট ফাঁকা।':'অর্ডার এলে ক্রেতার তথ্য এখানে দেখা যাবে।'}</p>`}
      ${pager(data.total)}
    </section>${help}`;
  }

  function profile() {
    const row = data.client;
    return `<div class="insight-toolbar">
      <button type="button" data-client-back>${icon('back')} ক্রেতার তালিকা</button>
      <h2>${esc(row.name)}<small>${esc(row.phone)}</small></h2>
      ${customerActions(row)}
    </div>
    ${summary([['মোট অর্ডার',count(row.orders)],['ডেলিভারি',count(row.delivered)],['ফেরত',`${count(row.returned)} (${rate(row)})`],['মোট কেনাকাটা',money(row.purchased)]])}
    <div class="report-grid">
      <section id="clientHistory" class="insight-panel box">
        <div class="insight-head">${head('orders','অর্ডারের ইতিহাস')}</div>
        ${table('অর্ডারের ইতিহাস',['অর্ডার','পণ্য','অবস্থা','মোট বিল'],data.orders.map(order=>[
          `<b>${esc(order.id)}</b><small>${pretty(order.createdAt)}</small><small>${order.source==='manual'?'ম্যানুয়াল':'ওয়েব'}</small>`,
          order.items.map(item=>`<span>${esc([item.product,item.variant,item.size].filter(Boolean).join(' · '))} × ${bn(item.quantity)}</span>`).join(''),
          esc(statuses[order.status]),money(order.total)
        ]))}
        ${pager(row.orders)}
      </section>
      <form class="insight-panel box" id="clientNote" autocomplete="off">
        <div class="insight-head">${head('edit','ক্রেতার নোট')}</div>
        <div class="insight-note">
          <label class="col">অভ্যন্তরীণ নোট<textarea name="note" rows="5" maxlength="500"
            placeholder="ক্রেতার পছন্দ বা পরবর্তী করণীয়">${esc(data.note)}</textarea></label>
          <small>এই নোট শুধু অ্যাডমিন দেখতে পারবেন।</small>
          <p class="error" role="alert" hidden></p>
          <button type="submit" class="primary" disabled>${icon('save')} নোট সেভ করুন</button>
        </div>
      </form>
    </div>${help}`;
  }

  async function load(payload) {
    container.setAttribute('aria-busy','true');
    try {
      const next = await api(action,payload);
      if (!container.isConnected) return;
      data = next;
      if (payload.action==='list') search = payload;
      container.innerHTML = view==='sales'?salesReport():data.client?profile():customers();
      if (view==='sales') mountShopAnalysis(find('#shopAnalysis'),data);
      setDirty(false);
    } catch (error) {
      if (!container.isConnected) return;
      if (!data) container.innerHTML = `<p class="error" role="alert">${esc(error.message)}</p>
        <button type="button" data-retry>আবার চেষ্টা করুন</button>`;
      else notify(error.message,true);
    } finally {
      container.setAttribute('aria-busy','false');
    }
  }

  async function saveNote(form) {
    const note = form.elements.note.value;
    const alert = form.querySelector('[role=alert]');
    alert.hidden = true;
    try {
      const result = await api(action,{action:'note',phone:data.client.phone,note,version:data.version});
      if (!form.isConnected) return;
      data.note = result.note;
      data.version = result.version;
      form.elements.note.value = result.note;
      form.querySelector('button').disabled = true;
      setDirty(false);
      notify('নোট সেভ হয়েছে।');
    } catch (error) {
      alert.textContent = error.message;
      alert.hidden = false;
    }
  }

  function change(payload) {
    if (busy || !confirmLeave()) return;
    run(()=>load(payload)).then(()=>{
      if (!container.isConnected) return;
      container.focus({preventScroll:true});
      container.scrollIntoView({block:'start'});
    });
  }

  const initial = view==='sales'?{period:'month'}:search;
  container.tabIndex = -1;
  container.addEventListener('submit',event=>{
    event.preventDefault();
    event.stopPropagation();
    const form = event.target;
    if (form.id==='clientNote') return run(()=>saveNote(form));
    if (form.id==='clientSearch') return change(clientFilterValues(form,search));
    if (form.id==='salesRange') {
      const {from,to} = Object.fromEntries(new FormData(form));
      if (from>to) return notify('শেষ তারিখ শুরুর তারিখের আগে হতে পারে না।',true);
      change({period:'custom',from,to});
    }
  });
  container.addEventListener('input',event=>{
    if (event.target.name!=='note') return;
    const changed = event.target.value!==data.note;
    find('#clientNote button').disabled = !changed;
    setDirty(changed);
  });
  container.addEventListener('click',event=>{
    const button = event.target.closest('button');
    if (!button || busy) return;
    const d = button.dataset;
    if (button.id==='salesDownload') exportSales();
    else if (d.period) change({period:d.period});
    else if (d.client!=null) change({action:'profile',phone:data.clients[Number(d.client)].phone,page:1});
    else if (d.blockFilter!=null) change({...clientFilterValues(find('#clientSearch'),search),blacklisted:!search.blacklisted});
    else if (d.profileTools!=null) {
      // Keep any unsaved private note in its own editor.
      openCustomerTools(data.client,button,flags=>{
        Object.assign(data.client,flags);
        button.outerHTML = customerActions(data.client);
        find('[data-profile-tools]').focus({preventScroll:true});
      });
    }
    else if (d.retry!=null) change(initial);
    else if (d.clientBack!=null) change(search);
    else if (d.clearSearch!=null) change({action:'list',q:'',page:1});
    else if (d.turn) {
      const page = data.page+Number(d.turn);
      change(data.client?{action:'profile',phone:data.client.phone,page}:{...search,page});
    }
  });
  load(initial);
}
