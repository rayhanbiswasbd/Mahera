'use strict';

function mountReturns(container, orderId='') {
  const route = 'admin/returns';
  const states = {requested:'নতুন আবেদন',approved:'অনুমোদিত',received:'পণ্য পাওয়া গেছে',completed:'সম্পন্ন',cancelled:'বাতিল'};
  const kinds = {return:'রিটার্ন',exchange:'এক্সচেঞ্জ'};
  const date = value => dashboardDate(value,{day:'numeric',month:'short',year:'numeric'});
  const find = selector=>container.querySelector(selector);
  const manual = `<p class="rt-help">আবেদন সম্পন্ন হলে ‘রিটার্ন সমন্বয়’ থেকে স্টক ও লাভ-ক্ষতির হিসাব মিলিয়ে নিন।
    এখানে তথ্য সেভ করলে স্বয়ংক্রিয়ভাবে টাকা ফেরত বা পণ্য পাঠানো হবে না।</p>`;
  const lines = item=>[item.product,item.variant,item.size].filter(Boolean).map(esc).join(' · ');
  const initial = {action:'list',status:'',type:'',q:'',page:1};
  let filter = initial, data, order;

  function createForm() {
    const available = order.items.some(item=>item.remaining>0);
    const issue = !order.eligible ? 'শুধু ডেলিভারি হওয়া, আংশিক ডেলিভারি বা ফেরত আসা অর্ডারে আবেদন করা যাবে।'
      : order.active ? 'এই অর্ডারের একটি আবেদন চলছে। আগে সেটির কাজ শেষ করুন।'
      : !available ? 'এই অর্ডারের সব পণ্যের রিটার্ন বা এক্সচেঞ্জ সম্পন্ন হয়েছে।' : '';
    return `<div class="row between">
      <h2>${esc(order.id)}</h2><button type="button" data-rt-back>তালিকায় ফিরুন</button>
    </div>
    <section class="rt-order box">
      <p>${date(order.createdAt)} · ${esc(statuses[order.status])}</p>
      <strong>অর্ডারের মোট ${money(order.total)}</strong>
      <span>আগে ফেরত দেওয়া হয়েছে ${money(order.refunded)}</span>
    </section>
    ${issue ? `<div class="box stack"><p role="status">${issue}</p>
      <button type="button" data-rt-history>এই অর্ডারের আবেদন দেখুন</button></div>` :
      `<form id="returnCreate" class="box stack">
        <label class="col">আবেদনের ধরন<select name="type">${options(kinds,'return')}</select></label>
        <div>
          <h3>পণ্যের পরিমাণ</h3>
          <p class="muted">যে পণ্য ফেরত আসবে না, তার পরিমাণ ০ দিন।</p>
          ${order.items.map(item=>`<label class="rt-line"><span>${lines(item)}
            <small>একক মূল্য ${money(item.unitPrice)} · ফেরতযোগ্য ${bn(item.remaining)}টি</small></span>
            <input name="quantity" type="number" inputmode="numeric" min="0" max="${item.remaining}"
              value="${item.remaining}" required ${item.remaining ? '' : 'readonly'}></label>`).join('')}
        </div>
        <label class="col">কারণ<textarea name="reason" rows="2" maxlength="500" required></textarea></label>
        <label class="col" hidden>বদলি পণ্যের বিবরণ
          <textarea name="replacement" rows="2" maxlength="300" placeholder="পণ্যের নাম, সাইজ ও পরিমাণ" disabled></textarea>
        </label>
        <p class="rt-help">আংশিক ডেলিভারি হলে ক্রেতা যে পণ্য পেয়েছেন তার পরিমাণ যাচাই করুন।</p>
        <button type="submit" class="primary">আবেদন সেভ করুন</button>
      </form>`}
    ${manual}`;
  }

  function progress(row,index) {
    const next = {requested:'approved',approved:'received',received:'completed'}[row.status];
    if (!next) return '';
    const action = {approved:'অনুমোদন দিন',received:'পণ্য বুঝে পেলাম',completed:'সম্পন্ন করুন'}[next];
    const exchange = row.type==='exchange';
    return `<form class="rt-action" data-rt-index="${index}">
      ${next==='completed' ? `<div class="rt-settle">
        <label class="col">ফেরত দেওয়া টাকা
          <input type="number" name="refund" min="0" max="${row.ceiling}" inputmode="numeric" required placeholder="০">
          <small>সর্বোচ্চ ${money(row.ceiling)}। টাকা ফেরত না দিলে ০ দিন।</small>
        </label>
        <label class="col">${exchange?'বদলি পাঠানোর রেফারেন্স':'টাকা ফেরতের রেফারেন্স'}
          <input type="text" name="reference" maxlength="160" ${exchange?'required':''} placeholder="${exchange?'কুরিয়ার বা পার্সেল নম্বর':'লেনদেন নম্বর বা রসিদ'}">
          <small>${exchange?'বদলি পাঠিয়ে থাকলে তবেই সম্পন্ন করুন।':'ক্রেতার পরিশোধিত টাকা যাচাই করে ফেরতের তথ্য লিখুন।'}</small>
        </label>
      </div>` : ''}
      <div class="row"><button type="submit" class="primary" data-next="${next}">${action}</button>
        <button type="button" class="remove" data-next="cancelled">বাতিল করুন</button></div>
    </form>`;
  }

  function adjustment(row,index) {
    if (row.status!=='completed') return '';
    const old = row.audit[0];
    const active = old && !old.void;
    const allowed = ['delivered','partial','returned'].includes(row.orderStatus);
    const changed = active && old.orderStatus!==row.orderStatus;
    const history = row.audit.map(entry=>`<div>
      <b>${date(entry.createdAt)} · ${entry.void?'বাতিল':'সমন্বয় #'+bn(entry.revision)}</b>
      <small>${esc(statuses[entry.orderStatus])}${entry.void?'':' · খরচ '+money(entry.expense)}</small>
      ${entry.void?'':row.items.map((item,i)=>`<small>${lines(item)} · বিক্রিযোগ্য ${bn(entry.resalable[i])}টি · ক্ষতিগ্রস্ত ${bn(item.quantity-entry.resalable[i])}টি
        ${entry.replacements[i]?' · বদলি '+lines(entry.replacements[i]):''}</small>`).join('')}
      ${entry.note?`<p>${esc(entry.note)}</p>`:''}
    </div>`).join('');
    const replacement = i=>{
      if (row.type!=='exchange') return '';
      const prior = active && old.replacements[i];
      const choices = [...data.options];
      if (prior && !choices.some(item=>item.sku===prior.sku)) choices.push(prior);
      return `<label class="col">বদলি পাঠিয়েছেন · ${bn(row.items[i].quantity)}টি
        <select name="replacementSku" required>
          <option value="">পণ্য ও সাইজ বেছে নিন</option>
          ${choices.map(item=>`<option value="${esc(item.sku)}" ${prior?.sku===item.sku?'selected':''}>${lines(item)}</option>`).join('')}
        </select>
      </label>`;
    };
    const impact = {
      delivered:`মজুতে বিক্রিযোগ্য পণ্য ফিরবে। বিক্রি থেকে ${money(row.refund)} বাদ যাবে। কুরিয়ারের পাওনা বদলাবে না।`,
      partial:row.partialSettled?'বিক্রিযোগ্য পণ্য স্টকে যোগ হবে। ফেরত টাকা ও খরচ লাভে সমন্বয় হবে।':'ফেরত আসা পণ্যের সংরক্ষণ ছাড়বে। আংশিক বিক্রি ও ফেরত দেওয়া টাকা লাভ-ক্ষতিতে ধরা হয় না।',
      returned:'পণ্য আগেই মজুতে ফিরেছে। শুধু ক্ষতিগ্রস্ত পণ্য বাদ যাবে। বিক্রি ও ফেরত দেওয়া টাকা লাভ-ক্ষতিতে ধরা হয় না।'
    }[row.orderStatus];
    return `<details class="rt-account">
      <summary>রিটার্ন সমন্বয় <span class="${active && !changed?'rt-posted':''}">${changed?'আবার যাচাই করুন':active?'হিসাবে যোগ হয়েছে':'বাকি আছে'}</span></summary>
      <form class="rt-adjust" data-rt-index="${index}">
        <p>${esc(statuses[row.orderStatus])} · ${impact || 'আগে অর্ডারের অবস্থা যাচাই করুন।'}</p>
        ${allowed ? row.items.map((item,i)=>`<section>
          <h4>${lines(item)} × ${bn(item.quantity)}</h4>
          <label class="rt-line"><span>বিক্রিযোগ্য পরিমাণ
            <small aria-live="polite">ক্ষতিগ্রস্ত ${active?bn(item.quantity-old.resalable[i])+'টি':'—'}</small></span>
            <input name="resalable" type="number" inputmode="numeric" min="0" max="${item.quantity}" required
              aria-label="${lines(item)} · বিক্রিযোগ্য পরিমাণ" value="${active?old.resalable[i]:''}">
          </label>
          ${replacement(i)}
        </section>`).join('') : ''}
        ${allowed?`<label class="col">অতিরিক্ত খরচ (৳)
          <input name="expense" type="number" inputmode="numeric" min="0" max="100000000" required value="${active?old.expense:0}">
          <small>যেমন ফেরত আনার ভাড়া। টাকা ফেরত, পণ্যের দাম বা আগে লেখা খরচ আবার যোগ করবেন না।</small>
        </label>`:''}
        ${allowed || active?`<label class="col">${old?'পরিবর্তনের কারণ':'নোট (ঐচ্ছিক)'}
          <input name="note" maxlength="240" ${old?'required':''}></label>
          <div class="row">
            ${allowed?`<button class="primary" type="submit">${active?'সংশোধন সেভ করুন':'হিসাবে যোগ করুন'}</button>`:''}
            ${active?'<button class="remove" type="submit" data-undo formnovalidate>সমন্বয় বাতিল</button>':''}
          </div>`:''}
      </form>
      ${history?`<details class="rt-audit"><summary>সমন্বয়ের ইতিহাস · ${bn(row.audit.length)}</summary>${history}</details>`:''}
    </details>`;
  }

  function card(row,index) {
    const timeline = [['আবেদন',row.createdAt],['অনুমোদন',row.approvedAt],['পণ্য গ্রহণ',row.receivedAt],
      [states[row.status],row.closedAt]].filter(([,stamp])=>stamp);
    return `<article class="box rt-case" data-return-status="${row.status}">
      <div class="row between">
        <h3>${esc(row.orderId)} · ${kinds[row.type]} <small>#${bn(row.id)}</small></h3>
        <span class="rt-state">${states[row.status]}</span>
      </div>
      <ul>${row.items.map(item=>`<li>${lines(item)} × ${bn(item.quantity)}</li>`).join('')}</ul>
      <dl><div><dt>কারণ</dt><dd>${esc(row.reason)}</dd></div>
        ${row.replacement?`<div><dt>বদলি পণ্য</dt><dd>${esc(row.replacement)}</dd></div>`:''}
        ${row.status==='completed'?`<div><dt>ফেরত দিয়েছেন</dt><dd>${money(row.refund)}</dd></div>`:''}
        ${row.reference?`<div><dt>রেফারেন্স</dt><dd>${esc(row.reference)}</dd></div>`:''}
      </dl>
      <div class="rt-dates">${timeline.map(([text,stamp])=>`<small>${text} · ${date(stamp)}</small>`).join('')}</div>
      ${progress(row,index)}${adjustment(row,index)}
    </article>`;
  }

  function listView() {
    const {counts:c,cases,page,pageSize,total,refunded} = data;
    const pages = Math.ceil(total/pageSize);
    const totals = [['নতুন আবেদন',bn(c.requested)],['প্রক্রিয়াধীন',bn(c.approved+c.received)],
      ['সম্পন্ন',bn(c.completed)],['মোট টাকা ফেরত',money(refunded)]];
    return `<dl class="box rt-counts">
      ${totals.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}
    </dl>
    <form id="returnLookup" class="box">
      <label class="col">নতুন রিটার্ন বা এক্সচেঞ্জ
        <input type="text" name="orderId" placeholder="অর্ডার নম্বর দিন" maxlength="100" required autocomplete="off" spellcheck="false">
      </label>
      <button class="primary" type="submit">${icon('search')} অর্ডার খুঁজুন</button>
    </form>
    ${manual}
    <div class="row between"><h2>আবেদন তালিকা · ${bn(total)}</h2>
      <button type="button" data-rt-reload>রিফ্রেশ</button>
    </div>
    <form id="returnFilters">
      <label class="col">অর্ডার নম্বর<input type="search" name="q" value="${esc(filter.q)}" maxlength="100" autocomplete="off"></label>
      <label class="col">ধরন<select name="type">${options({'':'সব ধরন',...kinds},filter.type)}</select></label>
      <label class="col">অবস্থা<select name="status">${options({'':'সব অবস্থা',open:'চলমান',pending:'সমন্বয় বাকি',...states},filter.status)}</select></label>
      <button type="submit" class="primary">দেখুন</button><button type="button" data-rt-clear>মুছুন</button>
    </form>
    ${cases.length?cases.map(card).join(''):'<p class="box rt-empty">কোনো আবেদন পাওয়া যায়নি।</p>'}
    ${pages>1?`<div class="row rt-pages">
      <button type="button" data-rt-page="-1" ${page<=1?'disabled':''}>আগের</button>
      <span>${bn(page)} / ${bn(pages)}</span>
      <button type="button" data-rt-page="1" ${page>=pages?'disabled':''}>পরের</button>
    </div>`:''}`;
  }

  async function load(payload) {
    container.setAttribute('aria-busy','true');
    try {
      const result = await api(route,payload);
      if (!container.isConnected) return;
      if (payload.action==='lookup') {
        order = result;
        container.innerHTML = createForm();
      } else {
        order = null;
        data = result;
        filter = {...payload,page:data.page};
        container.innerHTML = listView();
      }
      setDirty(false);
    } catch (error) {
      if (!container.isConnected) return;
      if (!data && !order) container.innerHTML = `<p class="error" role="alert">${esc(error.message)}</p>
        <button type="button" data-rt-clear>তালিকা দেখুন</button>`;
      else notify(error.message,true);
    } finally {
      container.setAttribute('aria-busy','false');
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

  function save(payload,form) {
    if (busy) return;
    const drafts = [...container.querySelectorAll('form[data-edited]')];
    if (drafts.some(other=>other!==form) && !confirmLeave()) return;
    if (payload.action==='adjust' && !confirm(payload.void
      ? 'স্টক ও লাভ-ক্ষতি থেকে এই সমন্বয় সরাবেন? আবেদনটি সম্পন্ন থাকবে।'
      : `বিক্রিযোগ্য ${bn(payload.resalable.reduce((sum,n)=>sum+n,0))}টি · অতিরিক্ত খরচ ${money(payload.expense)}। স্টক ও লাভ-ক্ষতি সমন্বয় করবেন?`)) return;
    if (payload.status==='cancelled' && !confirm('আবেদনটি বাতিল করবেন?')) return;
    if (payload.status==='completed' && !confirm(`ফেরতের পরিমাণ ${money(payload.refund)}। যাচাই করে আবেদনটি সম্পন্ন করবেন?`)) return;
    run(async()=>{
      const result = await api(route,payload);
      if (!container.isConnected) return;
      setDirty(false);
      data = order = null;
      container.innerHTML = '<p role="status">তালিকা লোড হচ্ছে…</p>';
      await load(payload.action==='create'?initial:filter);
      if (container.isConnected && data) notify(payload.action==='adjust'
        ? (payload.void?'সমন্বয় বাতিল হয়েছে।':'স্টক ও লাভ-ক্ষতি সমন্বয় হয়েছে।')
        : `আবেদন #${bn(result.id)} · ${states[result.status]}`);
    }).then(()=>{
      if (!container.isConnected || form.isConnected) return;
      container.focus({preventScroll:true});
      container.scrollIntoView({block:'start'});
    });
  }

  function advance(form,status) {
    const row = data.cases[Number(form.dataset.rtIndex)];
    const payload = {action:'update',id:row.id,from:row.status,status};
    if (status==='completed') {
      payload.refund = Number(form.elements.refund.value);
      payload.reference = form.elements.reference.value.trim();
      if (payload.refund && !payload.reference) {
        notify('টাকা ফেরতের রেফারেন্স দিন।',true);
        form.elements.reference.focus();
        return;
      }
    }
    save(payload,form);
  }

  container.tabIndex = -1;
  container.addEventListener('input',event=>{
    const form = event.target.closest('#returnCreate,.rt-action,.rt-adjust');
    if (event.target.name==='resalable') {
      const remaining = Number(event.target.max)-event.target.valueAsNumber;
      event.target.closest('label').querySelector('small').textContent = 'ক্ষতিগ্রস্ত '+
        (event.target.validity.valid ? bn(remaining)+'টি' : '—');
    }
    if (!form) return;
    form.dataset.edited = 'yes';
    setDirty(true);
  });
  container.addEventListener('change',event=>{
    if (!event.target.matches('#returnCreate [name=type]')) return;
    const replacement = find('[name=replacement]');
    replacement.required = event.target.value==='exchange';
    replacement.disabled = replacement.parentElement.hidden = !replacement.required;
  });
  container.addEventListener('submit',event=>{
    event.preventDefault();
    event.stopPropagation();
    const form = event.target;
    if (form.id==='returnLookup') change({action:'lookup',orderId:form.elements.orderId.value.trim()});
    else if (form.id==='returnFilters') change({...initial,...Object.fromEntries(new FormData(form))});
    else if (form.id==='returnCreate') {
      const values = new FormData(form);
      save({action:'create',orderId:order.id,orderStatus:order.status,revision:order.revision,
        type:values.get('type'),quantities:values.getAll('quantity').map(Number),
        reason:values.get('reason'),replacement:values.get('replacement') || ''},form);
    } else if (form.matches('.rt-adjust')) {
      const row = data.cases[Number(form.dataset.rtIndex)];
      const values = new FormData(form);
      const payload = {action:'adjust',id:row.id,revision:row.audit[0]?.revision||0,
        orderStatus:row.orderStatus,note:values.get('note').trim()};
      if (payload.revision && !payload.note) {
        notify('পরিবর্তনের কারণ লিখুন।',true);
        return form.elements.note.focus();
      }
      if (event.submitter?.hasAttribute('data-undo')) payload.void = true;
      else Object.assign(payload,{resalable:values.getAll('resalable').map(Number),
        replacements:values.getAll('replacementSku'),expense:Number(values.get('expense'))});
      save(payload,form);
    } else if (form.matches('.rt-action')) advance(form,form.querySelector('[type=submit]').dataset.next);
  });
  container.addEventListener('click',event=>{
    const button = event.target.closest('button');
    if (!button || busy) return;
    const d = button.dataset;
    if (d.rtClear!=null) change(initial);
    else if (d.rtReload!=null || d.rtBack!=null) change(filter);
    else if (d.rtHistory!=null) change({...initial,q:order.id});
    else if (d.rtPage) change({...filter,page:data.page+Number(d.rtPage)});
    else if (d.next==='cancelled') advance(button.form,'cancelled');
  });
  load(orderId?{action:'lookup',orderId}:initial);
}
