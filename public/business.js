'use strict';

// Each screen owns its filters and unsaved request ID. All balances come from the server.
function mountBusiness(container, view) {
  container.dataset.page = view;
  const labels = {
    adjustment:'স্টক সমন্বয়', threshold:'স্টক সতর্কতা', purchase:'পণ্য ক্রয়',
    expense:'খরচ', payment:'কুরিয়ার পেমেন্ট'
  };
  const kinds = {stock:['adjustment','threshold'], purchases:['purchase'], expenses:['expense'], payments:['payment']};
  const requestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
    n=>n.toString(16).padStart(2,'0')).join('');
  let data, entries, receivables, limit;
  const find = selector => container.querySelector(selector);
  const input = (name, title, attrs = '') => `<label class="col">${title}
    <input name="${name}" ${attrs}></label>`;
  const number = (name,title,min=0,max=10000000,value='') => input(name,title,
    `type="number" inputmode="numeric" step="1" min="${min}" max="${max}" value="${value}" required`);
  const pick = (name, title, choices) => `<label class="col">${title}<select name="${name}" required>${choices}</select></label>`;
  const option = (key,label) => `<option value="${esc(key)}">${esc(label)}</option>`;
  const heading = (glyph,title) => `<h2>${icon(glyph)}${title}</h2>`;
  const pretty = date => dashboardDate(date,{day:'numeric',month:'short',year:'numeric'});
  const summary = metrics => `<dl class="biz-summary box">${metrics.map(([title,value,tone='']) =>
    `<div><dt>${title}</dt><dd class="${tone}">${value}</dd></div>`).join('')}</dl>`;
  const balance = (label,value,tone='') => `<div class="biz-line ${tone}"><dt>${label}</dt><dd>${value}</dd></div>`;
  const empty = text => `<p class="biz-empty muted">${text}</p>`;

  const pair = (first,second) => `<div class="biz-pair">${first}${second}</div>`;
  const itemLabel = item => [item.product,item.variant,item.size].filter(Boolean).join(' · ');
  const units = n => bn(n)+'টি';
  const sum = (rows,key) => rows.reduce((total,row)=>total+row[key],0);
  const field = name => find('#bizEntry').elements.namedItem(name);

  function range() {
    const date = (name,title) => input(name,title,`type="date" required min="1900-01-01" max="${data.today}" value="${data[name]}"`);
    return `<form id="bizRange">
      ${date('from','শুরু')}${date('to','শেষ')}
      <button type="submit">${icon('date')} দেখুন</button>
      <button type="button" data-month>এই মাস</button>
    </form>`;
  }

  function metrics() {
    const {stock,summary:s} = data;
    const valid = entries.filter(row=>!row.voided);
    switch (view) {
      case 'stock': return summary([
        ['মজুত পণ্য',units(sum(stock,'onHand'))],['অর্ডারে সংরক্ষিত',units(sum(stock,'reserved'))],
        ['বিক্রির জন্য আছে',units(sum(stock,'available'))],['কম স্টক',units(stock.filter(i=>i.low).length),'biz-negative']
      ]);
      case 'purchases': return summary([
        ['মোট ক্রয়',money(s.purchases)],['কেনা পণ্য',units(sum(valid,'quantity'))],
        ['সরবরাহকারী',units(new Set(valid.map(row=>row.supplier)).size)],['ক্রয় এন্ট্রি',units(valid.length)]
      ]);
      case 'expenses': return summary([
        ['মোট খরচ',money(s.expenses)],['খরচের খাত',units(new Set(valid.map(row=>row.category)).size)],
        ['খরচের এন্ট্রি',units(valid.length)],['বৃহত্তম খরচ',money(valid.reduce((max,row)=>Math.max(max,row.amount),0))]
      ]);
      case 'payments': return summary([
        ['এখন পাওনা',money(s.due)],['বকেয়া অর্ডার',units(receivables.length)],
        ['নির্বাচিত সময়ে প্রাপ্তি',money(s.paid),'biz-positive'],['নির্বাচিত সময়ে ফি',money(s.fees)]
      ]);
      case 'profit': return summary([
        ['ডেলিভারি',units(s.delivered)],['ফেরত বাদে মোট আয়',money(s.revenue-s.refunds)],
        [s.missing?'জানা ব্যয়':'মোট ব্যয়',money(s.cost+s.loss+s.expenses+s.fees+s.returnExpenses+s.exchangeCost-s.recovery)],
        [s.profit==null?'হিসাবের অবস্থা':s.profit<0?'নিট ক্ষতি':'নিট লাভ',
          `<span id="bizProfit">${s.profit==null?'অসম্পূর্ণ':money(Math.abs(s.profit))}</span>`,
          s.profit==null?'biz-warning':s.profit<0?'biz-negative':'biz-positive']
      ]);
    }
  }

  function entryFields() {
    const date = input('date','তারিখ',`type="date" min="1900-01-01" value="${data.today}" max="${data.today}" required`);
    const note = input('note','নোট', 'maxlength="240"');
    const cost = number('unitCost','একক ক্রয়মূল্য (৳)',1,1000000);
    const qty = number('quantity','পরিমাণ',1,10000);
    const sku = () => pick('sku','পণ্য, প্যাকেজ ও সাইজ',option('','বেছে নিন')+
      data.stock.map(row=>option(row.sku,itemLabel(row)+(row.active?'':' (পুরোনো পণ্য)'))).join(''));
    switch (view) {
      case 'stock':
        return pick('kind','কাজ',option('adjustment','স্টক যোগ বা বিয়োগ')+option('threshold','সতর্কতার সীমা')) +
          sku() + `<p id="bizAvailable" class="muted" aria-live="polite"></p>
          <fieldset data-fields="adjustment">${date}
            ${pair(pick('direction','ধরন',option('1','যোগ করুন')+option('-1','বিয়োগ করুন')),qty)}
            ${cost}${input('note','কারণ','required maxlength="240" placeholder="যেমন, প্রারম্ভিক মজুত"')}
            <small>এখানে শুরুর মজুত বা সংশোধন লিখুন। নতুন পণ্য কিনলে ক্রয় পাতায় তথ্য দিন।</small>
          </fieldset>
          <fieldset data-fields="threshold" hidden disabled>
            ${number('threshold','ন্যূনতম স্টক',0,10000)}
            <small>বিক্রির জন্য থাকা সংখ্যা এই সীমা বা তার নিচে এলে সতর্কতা দেখাবে।</small>
          </fieldset>`;
      case 'purchases':
        return date + input('supplier','সরবরাহকারীর নাম','required maxlength="120"') +
          input('reference','চালান নম্বর','maxlength="100"') + sku() + pair(qty,cost) + note +
          '<dl class="biz-line biz-total"><dt>মোট ক্রয়মূল্য</dt><dd id="bizAmount" aria-live="polite"></dd></dl>';
      case 'expenses':
        return date + pick('category','খরচের খাত',option('','বেছে নিন')+data.categories.map(c=>option(c,c)).join('')) +
          number('amount','খরচ (৳)',1,100000000) + note;
      case 'payments':
        return pick('orderId','অর্ডার নম্বর',option('','বেছে নিন')+
          receivables.map(row=>option(row.id,`${row.id} · ${money(row.due)}`)).join('')) +
          '<p id="bizAvailable" class="muted" aria-live="polite"></p>' + date +
          pair(number('amount','পেয়েছেন (৳)',0,1000000000),number('fee','কুরিয়ার ফি (৳)',0,1000000000,0)) +
          input('reference','লেনদেনের রেফারেন্স','required maxlength="100"') + note +
          '<dl class="biz-line biz-total"><dt>বাকি পাওনা</dt><dd id="bizAmount" aria-live="polite"></dd></dl>';
    }
  }

  function entryForm() {
    const disabled = (view==='payments' && !receivables.length) ||
      (['stock','purchases'].includes(view) && !data.stock.length);
    const title = {stock:'স্টক পরিবর্তন',purchases:'নতুন ক্রয়',expenses:'খরচ যোগ করুন',payments:'পেমেন্ট লিখুন'};
    return `<form class="box" id="bizEntry" autocomplete="off">
      <div class="biz-heading">${heading('add',title[view])}</div>
      ${disabled ? empty(view==='payments'?'এই মুহূর্তে কোনো পাওনা নেই।':'আগে পণ্য তালিকায় পণ্য যোগ করুন।') :
        `<div class="biz-body">
          ${entryFields()}
          <p role="alert" class="error" hidden></p>
          <button type="submit" class="primary">${icon('save')} সেভ করুন</button>
        </div>`}
    </form>`;
  }

  function table(title, columns, rows, cells, message) {
    if (!rows.length) return empty(message);
    return `<table class="biz-table" aria-label="${title}">
      <thead><tr>${columns.map(name=>`<th scope="col">${name}</th>`).join('')}</tr></thead>
      <tbody>${rows.slice(0,limit).map(row=>`<tr>${cells(row).map((cell,i)=>
        `<td data-label="${columns[i]}">${cell}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>${rows.length>limit ? `<button type="button" data-more class="biz-more">আরও দেখুন (${bn(rows.length-limit)})</button>` : ''}`;
  }

  function history() {
    const name = {stock:'স্টক পরিবর্তনের ইতিহাস', purchases:'ক্রয়ের তালিকা', expenses:'খরচের তালিকা', payments:'পেমেন্টের তালিকা'}[view];
    const details = row => {
      switch (row.kind) {
        case 'payment': return [esc(row.orderId),`${esc(row.reference)} · ফি ${money(row.fee)}`,money(row.amount)];
        case 'expense': return [esc(row.category),'',money(row.amount)];
        case 'threshold': return [esc(itemLabel(row)),'সতর্কতার সীমা',units(row.threshold)];
        case 'adjustment': return [esc(itemLabel(row)), row.quantity>0?`প্রতি পিস ${money(row.unitCost)}`:'বিয়োগ',
          (row.quantity>0?'+':'')+units(row.quantity)];
        case 'purchase': return [esc(itemLabel(row)),`${esc(row.supplier)} · ${bn(row.quantity)} × ${money(row.unitCost)}${row.reference?' · '+esc(row.reference):''}`,
          money(row.quantity*row.unitCost)];
      }
    };
    const cols = ['তারিখ','বিবরণ',view==='stock'?'পরিমাণ':'টাকা','অবস্থা'];
    return `<section class="box" id="bizHistory">
      <div class="biz-heading">${heading('clock',name)}<small>${pretty(data.from)} – ${pretty(data.to)}</small></div>
      ${table(name,cols,entries,row=>{
        const [title,detail,value] = details(row);
        return [pretty(row.date),`<b>${title}</b>${detail?`<small>${detail}</small>`:''}${row.note?`<small>${esc(row.note)}</small>`:''}${row.voided?`<small>বাতিলের কারণ · ${esc(row.voidNote)}</small>`:''}`,
          row.voided?`<s>${value}</s>`:`<strong>${value}</strong>`,
          row.voided?'<span class="biz-negative">বাতিল</span>':
            `<button type="button" class="remove" data-void="${row.id}" aria-label="${title} · ${value} বাতিল করুন">বাতিল</button>`];
      },'এই সময়ে কোনো এন্ট্রি নেই।')}
    </section>`;
  }

  // Both dates are local calendar days from the server. The payment report
  // range changes cash flow only, never the age of today's unpaid invoices.
  function waitingDays(row) {
    if (!row.deliveryDay) return null;
    const days = (Date.parse(data.today)-Date.parse(row.deliveryDay))/86400000;
    return Number.isInteger(days) && days>=0 ? days : null;
  }

  function matchesAge(order,age) {
    if (!age) return true;
    if (order.status!=='delivered' || order.due<=0) return false;
    const days = waitingDays(order);
    if (days===null) return age==='unknown';
    if (age==='recent') return days<7;
    if (age==='week') return days>=7 && days<15;
    return age==='older' && days>=15;
  }

  function agingControls() {
    return `<div class="biz-aging">
      <label class="col">ডেলিভারির পর বকেয়া
        <select id="bizAge">
          <option value="">সব সময়</option>
          <option value="recent">০–৬ দিন</option>
          <option value="week">৭–১৪ দিন</option>
          <option value="older">১৫ দিন বা বেশি</option>
          <option value="unknown">তারিখ অজানা</option>
        </select>
      </label>
      <label class="col">কুরিয়ার
        <select id="bizCarrier">
          <option value="">সব কুরিয়ার</option>
          <option value="booked">Steadfast</option>
          <option value="unknown">কুরিয়ার অনির্দিষ্ট</option>
        </select>
      </label>
      <div class="biz-age-result">
        <div><strong id="bizOutstanding" role="status"></strong>
          <small>আজ পর্যন্ত বকেয়া · উপরের সময়সীমা শুধু পেমেন্টের জন্য।</small></div>
        <button type="button" id="dueDownload" disabled>${icon('install')} বকেয়া CSV</button>
      </div>
    </div>`;
  }

  function listPanel() {
    const stock = view==='stock';
    return `<section class="box" id="${stock?'bizStock':'bizOrders'}">
      <div class="biz-heading">${stock?heading('products','বর্তমান স্টক'):heading('steadfast','অর্ডার অনুযায়ী পাওনা')}
        <button type="button" aria-pressed="false" id="${stock?'bizLow':'bizDue'}">${stock?'কম স্টক':'শুধু বকেয়া'}</button>
      </div>
      <div class="biz-search">${icon('search')}
        <input type="search" id="bizSearch" placeholder="${stock?'পণ্য, প্যাকেজ বা সাইজ':'অর্ডার নম্বর বা পণ্য'}" aria-label="${stock?'স্টকে খুঁজুন':'অর্ডার খুঁজুন'}">
      </div>
      ${stock?'':agingControls()}
      <div id="bizResults"></div>
    </section>`;
  }

  function listRows() {
    const stock = view==='stock';
    const active = find('#bizLow,#bizDue').getAttribute('aria-pressed')==='true';
    const normalize = str => str.normalize('NFC').replace(/[০-৯]/g,d=>'০১২৩৪৫৬৭৮৯'.indexOf(d)).toLowerCase();
    const term = normalize(find('#bizSearch').value.trim());
    const results = find('#bizResults');
    const filter = text => normalize(text).includes(term);
    if (stock) {
      const rows = data.stock.filter(row=>(!active||row.low) && filter(itemLabel(row)+' '+row.slug));
      results.innerHTML = table('বর্তমান স্টক',['পণ্য','মজুত','সংরক্ষিত','বিক্রিযোগ্য','সীমা'],rows,row=>{
        const product = `<button type="button" class="biz-link" data-sku="${esc(row.sku)}">
          ${row.cover?`<img src="${esc(row.cover)}" width="35" height="44" loading="lazy" alt="">`:''}
          <span><b>${esc(row.product)}</b><small>${esc([row.variant,row.size].filter(Boolean).join(' · '))}</small>
            ${row.active?'':'<small>পুরোনো পণ্য</small>'}</span></button>`;
        const available = row.tracked ? `<strong class="${row.low?'biz-negative':'biz-positive'}">${bn(row.available)}</strong>
          ${row.low?'<small class="biz-negative">কম স্টক</small>':''}` : '<small>গণনা হয়নি</small>';
        return [product, row.tracked?bn(row.onHand):'—', bn(row.reserved),available,bn(row.threshold)];
      },'মিলে যাওয়া পণ্য নেই।');
    } else {
      const age = find('#bizAge').value;
      const carrier = find('#bizCarrier').value;
      const rows = data.orders.filter(row=>(!active || row.due>0) && matchesAge(row,age) &&
        (!carrier || (carrier==='booked')===!!row.carrier) && filter(row.id+' '+row.product+' '+row.carrier));
      if (active) rows.sort((a,b)=>(waitingDays(b) ?? -1)-(waitingDays(a) ?? -1));
      const unpaid = rows.filter(row=>row.status==='delivered' && row.due>0);
      find('#bizOutstanding').textContent = bn(unpaid.length)+'টি অর্ডারে পাওনা '+money(sum(unpaid,'due'));
      const download = find('#dueDownload');
      download.disabled = !unpaid.length;
      download.onclick = ()=>downloadCsv('mahera-due-'+data.today+'.csv',
        ['হিসাবের দিন','অর্ডার','ডেলিভারির দিন','অপেক্ষা (দিন)','কুরিয়ার','সিওডি','প্রাপ্ত টাকা','ফি','পাওনা'],
        unpaid.map(row=>[data.today,row.id,row.deliveryDay || '',waitingDays(row) ?? '',row.carrier || 'অনির্দিষ্ট',
          row.cod,row.paid,row.fees,row.due]));
      results.innerHTML = table('কুরিয়ারের হিসাব',['অর্ডার','সিওডি','পেয়েছেন','ফি','পাওনা'],rows,row=>{
        const id = row.due>0 ? `<button type="button" class="biz-link" data-collect="${esc(row.id)}">${esc(row.id)}</button>` : `<b>${esc(row.id)}</b>`;
        const days = waitingDays(row);
        const wait = row.due>0 ? `<small class="biz-wait${days>=15?' biz-negative':''}">${days===null?
          'ডেলিভারির তারিখ অজানা':days===0?'আজ ডেলিভারি':bn(days)+' দিন ধরে বকেয়া'}</small>` : '';
        const stamp = row.status==='delivered' && !row.deliveryDay ? 'অর্ডার '+pretty(row.date) : pretty(row.date);
        return [`${id}<small>${esc(row.product)}</small><small>${stamp} · ${esc(row.carrier||'কুরিয়ার অনির্দিষ্ট')}</small>${wait}`,
          money(row.cod),money(row.paid),money(row.fees),
          row.status!=='delivered'?'<strong class="biz-negative">যাচাই করুন</strong>':
          row.due?`<strong>${money(row.due)}</strong>`:'<span class="biz-positive">পরিশোধিত</span>'];
      },'মিলে যাওয়া অর্ডার নেই।');
    }
  }

  function expenseBreakdown() {
    const costs = data.entries.filter(row=>row.kind==='expense' && !row.voided);
    if (!costs.length) return '';
    return `<h3>খাত অনুযায়ী খরচ</h3><dl>${data.categories.map(name=>{
      const amount = sum(costs.filter(row=>row.category===name),'amount');
      return amount?balance(esc(name),money(amount)):'';
    }).join('')}</dl>`;
  }

  function profitReport() {
    const s = data.summary;
    const issues = [
      s.missing ? `${units(s.missing)} পণ্যের ক্রয়মূল্য নেই। সঠিক তারিখে ক্রয় বা প্রারম্ভিক স্টক লিখুন।` : '',
      s.returnIssues ? 'রিটার্নের ক্রয়মূল্য বা অর্ডারের পরিবর্তিত অবস্থা যাচাই করুন।' : '',
      s.partial ? `${units(s.partial)} আংশিক ডেলিভারি বিক্রিতে ধরা হয়নি।` : '',
      s.unmatched ? `${units(s.unmatched)} অর্ডারে ডেলিভারির সঙ্গে পেমেন্ট মিলছে না।` : ''
    ].filter(Boolean);
    return `<div class="biz-report">
      <section class="box">
        <div class="biz-heading">${heading('wallet','আয় ও ব্যয়')}<small>${pretty(data.from)} – ${pretty(data.to)}</small></div>
        <div class="biz-body">
          <dl>
            ${balance('ছাড়ের পর বিক্রি ও ডেলিভারি চার্জ',money(s.revenue))}
            ${balance('বিক্রীত পণ্যের ক্রয়মূল্য','− '+money(s.cost))}
            ${balance('হারানো পণ্য ও ঘাটতি','− '+money(s.loss))}
            ${balance('কুরিয়ার ফি','− '+money(s.fees))}
            ${balance('অন্যান্য খরচ','− '+money(s.expenses))}
            ${s.refunds ? balance('ক্রেতাকে টাকা ফেরত','− '+money(s.refunds)) : ''}
            ${s.recovery ? balance('মজুতে ফেরত পণ্যের ক্রয়মূল্য','+ '+money(s.recovery)) : ''}
            ${s.exchangeCost ? balance('বদলি পণ্যের ক্রয়মূল্য','− '+money(s.exchangeCost)) : ''}
            ${s.returnExpenses ? balance('রিটার্ন ও এক্সচেঞ্জের খরচ','− '+money(s.returnExpenses)) : ''}
            ${balance('লাভ বা ক্ষতি',s.profit===null?'অসম্পূর্ণ':money(s.profit),'biz-total')}
          </dl>
          <small>আগে কেনা পণ্যের ক্রয়মূল্য আগে ধরা হয়। অবিক্রীত পণ্যের দাম মজুতে থাকে।</small>
        </div>
      </section>
      <section class="box">
        <div class="biz-heading">${heading('info','হিসাবের বিবরণ')}</div>
        <div class="biz-body">
          ${issues.length ? `<div class="biz-alert">${issues.map(text=>`<p>${text}</p>`).join('')}</div>` : ''}
          ${(s.missingItems||[]).map(row=>`<p>${esc(itemLabel(row))} · ${units(row.quantity)}<br><small>প্রথম ঘাটতি ${pretty(row.firstDay)}</small></p>`).join('')}
          <p>বিক্রি ডেলিভারির তারিখে, খরচ ও কুরিয়ার ফি এন্ট্রির তারিখে দেখানো হয়।</p>
          ${s.legacy?`<small>ডেলিভারির তারিখ না থাকায় ${units(s.legacy)} পুরোনো অর্ডারের জন্য অর্ডারের তারিখ নেওয়া হয়েছে।</small>`:''}
          ${s.restocked || s.damaged ? `<p>ফেরত পণ্য · বিক্রিযোগ্য ${units(s.restocked)} · ক্ষতিগ্রস্ত ${units(s.damaged)}</p>
            <small>ডেলিভারি হওয়া অর্ডারের ক্ষতিগ্রস্ত পণ্যের ক্রয়মূল্য আগেই ব্যয়ে ধরা হয়েছে।</small>` : ''}
          ${expenseBreakdown()}
          <div class="row">
            <button type="button" data-view="returns">রিটার্ন সমন্বয় ${icon('right')}</button>
            <button type="button" data-view="purchases">ক্রয় দেখুন ${icon('right')}</button>
            <button type="button" data-view="expenses">খরচ দেখুন ${icon('right')}</button>
            <button type="button" data-view="payments">পেমেন্ট দেখুন ${icon('right')}</button>
          </div>
        </div>
      </section>
    </div>`;
  }

  function updateEntry(changed='') {
    if (view==='stock') {
      const kind = field('kind').value;
      for (const group of container.querySelectorAll('#bizEntry fieldset')) {
        group.hidden = group.disabled = kind!==group.dataset.fields;
      }
      const cost = field('unitCost');
      cost.disabled = cost.parentElement.hidden = field('direction').value==='-1';
      const item = data.stock.find(row=>row.sku===field('sku').value);
      if (changed==='sku' || changed==='kind') field('threshold').value = item?.threshold??'';
      find('#bizAvailable').textContent = item ? `মজুত ${units(item.onHand)} · সংরক্ষিত ${units(item.reserved)} · সীমা ${units(item.threshold)}` : '';
    } else if (view==='purchases') {
      find('#bizAmount').textContent = money(Number(field('quantity').value)*Number(field('unitCost').value));
    } else if (view==='payments') {
      const order = receivables.find(row=>row.id===field('orderId').value);
      const amount = field('amount');
      const due = order?.due??0;
      field('date').min = order?.date||'';
      const rest = due-Number(amount.value)-Number(field('fee').value);
      amount.setCustomValidity(order && rest<0 ? 'ফি ও প্রাপ্তির যোগফল পাওনার চেয়ে বেশি।' :
        order && rest===due ? 'প্রাপ্তি বা ফি লিখুন।' : '');
      find('#bizAvailable').textContent = order ? `${order.product} · পাওনা ${money(due)}` : '';
      find('#bizAmount').textContent = order ? money(rest) : '—';
    }
  }

  function render() {
    const both = view==='stock' || view==='payments';
    entries = data.entries.filter(row=>kinds[view]?.includes(row.kind));
    receivables = data.orders.filter(row=>row.status==='delivered' && row.due>0);
    const title = {stock:'স্টক পরিবর্তনের সময়সীমা',payments:'পেমেন্টের সময়সীমা',profit:'রিপোর্টের সময়সীমা',
      expenses:'খরচের সময়সীমা',purchases:'ক্রয়ের সময়সীমা'};
    container.innerHTML = `<div class="biz-tools"><h2>${title[view]}</h2>${range()}</div>
      ${metrics()}
      ${view==='payments' ? `<small>মোট পাওনার মধ্যে Steadfast-এ ${money(sum(receivables.filter(row=>row.carrier),'due'))} এবং কুরিয়ার অনির্দিষ্ট অর্ডারে ${money(sum(receivables.filter(row=>!row.carrier),'due'))}। টাকা হাতে পেলে এখানে লিখুন।</small>` : ''}
      ${view==='stock' && data.stock.some(item=>!item.tracked)
        ? '<small>যেসব পণ্যের মজুত গণনা হয়নি, সেগুলোর শুরুর মজুত ও ক্রয়মূল্য লিখুন।</small>' : ''}
      ${view==='payments' && data.summary.unmatched ? '<p class="biz-alert">ডেলিভারি হয়নি এমন অর্ডারে পেমেন্ট আছে। পেমেন্ট ও অর্ডারের অবস্থা যাচাই করুন।</p>' : ''}
      ${view==='profit' ? profitReport() : `<div class="biz-layout">
        ${entryForm()}${both?listPanel():history()}
      </div>${both?history():''}`}`;
    if (view==='stock') {
      mountInventory(container,data);
      mountRestock(container,data);
      mountStockControl(container,data,load);
    }
    if (view==='purchases' || view==='expenses') mountSpending(container,data,view);
    if (view==='payments') mountReconciliation(container,data,load,requestId);
    if (both) listRows();
    if (find('#bizEntry button[type=submit]')) updateEntry();
  }

  async function load(from='',to='') {
    container.setAttribute('aria-busy','true');
    const route = from?'admin/business?'+new URLSearchParams({from,to}):'admin/business';
    try {
      data = await api(route);
      if (!container.isConnected) return;
      limit = 20;
      render();
      setDirty(false);
    } catch (error) {
      if (container.isConnected) container.innerHTML = `<div class="box"><div class="biz-body">
        <p role="alert" class="error">${esc(error.message)}</p>
        <button type="button" data-month>এই মাস দেখুন</button>
      </div></div>`;
    } finally {
      container.setAttribute('aria-busy','false');
    }
  }

  function voidEntry(id) {
    const row = entries.find(entry=>entry.id===id);
    if (!row || row.voided || !confirmLeave()) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'biz-dialog';
    dialog.setAttribute('aria-labelledby','bizVoidHeading');
    dialog.innerHTML = `<form id="bizVoid" data-id="${id}" class="biz-body" autocomplete="off">
      <h2 id="bizVoidHeading">${labels[row.kind]} বাতিল করবেন?</h2>
      <p>${pretty(row.date)} · ${esc(row.orderId || row.category || itemLabel(row))}</p>
      <b>${row.amount!=null?money(row.amount):units(row.threshold??row.quantity)}${row.reference?' · '+esc(row.reference):''}</b>
      <small>এই এন্ট্রি হিসাব থেকে বাদ যাবে। তালিকায় বাতিলের কারণ থাকবে।</small>
      ${input('note','বাতিলের কারণ','required maxlength="240" autofocus')}
      <p role="alert" class="error" hidden></p>
      <div class="row"><button type="button" data-close>ফিরে যান</button>
        <button type="submit" class="remove">বাতিল নিশ্চিত করুন</button></div>
    </form>`;
    dialog.addEventListener('close',()=>dialog.remove());
    dialog.addEventListener('cancel',event=>{if (busy) event.preventDefault();});
    container.append(dialog);
    dialog.showModal();
  }

  container.addEventListener('submit',event=>{
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    const form = event.target;
    const values = Object.fromEntries(new FormData(form));
    if (form.id==='bizRange') {
      if (values.from>values.to) return notify('শেষ তারিখ শুরুর তারিখের আগে হতে পারে না।',true);
      if (confirmLeave()) run(()=>load(values.from,values.to));
      return;
    }
    const cancel = form.id==='bizVoid';
    const kind = cancel?'void':values.kind||kinds[view][0];
    const payload = {kind,date:data.today,...values};
    if (cancel) payload.entryId = Number(form.dataset.id);
    for (const key of ['quantity','threshold','amount','unitCost','fee']) {
      if (key in payload) payload[key] = Number(payload[key]);
    }
    if (kind==='adjustment') {
      payload.quantity *= Number(values.direction);
      delete payload.direction;
    }
    form.dataset.requestId ||= requestId();
    payload.requestId = form.dataset.requestId;
    run(async()=>{
      const alert = form.querySelector('[role=alert]');
      alert.hidden = true;
      form.inert = true;
      try {
        await api('admin/business',payload);
      } catch (error) {
        alert.hidden = false;
        alert.textContent = error.message;
        return;
      } finally {
        form.inert = false;
      }
      form.closest('dialog')?.close();
      setDirty(false);
      notify(cancel?'এন্ট্রি বাতিল হয়েছে।':'তথ্য সেভ হয়েছে।');
      if (cancel || (payload.date>=data.from && payload.date<=data.to)) await load(data.from,data.to);
      else await load(payload.date,payload.date);
    });
  });

  container.addEventListener('change',event=>{
    if (!['bizAge','bizCarrier'].includes(event.target.id)) return;
    if (find('#bizAge').value) find('#bizDue').setAttribute('aria-pressed','true');
    listRows();
  });

  container.addEventListener('input',event=>{
    const target = event.target;
    if (target.id==='bizSearch') return listRows();
    if (target.form?.id!=='bizEntry') return;
    setDirty(true);
    updateEntry(target.name);
  });

  container.addEventListener('click',event=>{
    const button = event.target.closest('button');
    if (!button || busy) return;
    const d = button.dataset;
    if (d.month!=null && confirmLeave()) run(()=>load());
    else if (d.close!=null) button.closest('dialog').close();
    else if (d.void!=null) voidEntry(Number(d.void));
    else if (d.more!=null) {
      limit += 20;
      if (button.closest('#bizHistory')) find('#bizHistory').outerHTML = history();
      else listRows();
    } else if (button.id==='bizLow' || button.id==='bizDue') {
      const enabled = button.getAttribute('aria-pressed')!=='true';
      button.setAttribute('aria-pressed',String(enabled));
      if (button.id==='bizDue' && !enabled) find('#bizAge').value='';
      listRows();
    } else if (d.sku || d.collect) {
      const target = field(d.sku?'sku':'orderId');
      target.value = d.sku || d.collect;
      target.dispatchEvent(new Event('input',{bubbles:true}));
      target.focus();
    }
  });
  load();
}
