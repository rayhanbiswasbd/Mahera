'use strict';

// Only active, reviewed orders are offered for a new shipment. A shipment
// without a receipt still owns the invoice and must go through status lookup.
function courierExclusion(order) {
  if (order.shipment) {
    if (order.shipment.state==='booked') return 'বুকিং হয়েছে';
    if (order.shipment.state==='pending') return 'বুকিং চলছে';
    return 'বুকিং যাচাই প্রয়োজন';
  }
  if (order.blacklisted) return 'ব্ল্যাকলিস্টে আছে';
  if (!['new','confirmed','rts'].includes(order.status)) return statuses[order.status] || 'পাঠানো যাবে না';
  if (order.status==='new' && order.stage!=='processing') return webTabs[order.stage] || 'আগে অনুমোদন দিন';
  if ([...order.address].length>490 || [...order.name].length>100 || !/^01[3-9][0-9]{8}$/.test(order.phone)) {
    return 'নাম, ফোন বা ঠিকানা যাচাই করুন';
  }
  return '';
}

function openCourierActions(opener) {
  const dialog = document.getElementById('courierActions');
  const list = document.getElementById('orders');
  if (!dialog || dialog.open || busy || list.inert || !orders.length) return;
  const configured = list.dataset.configured==='true';
  const page = orders;
  let selection, ready, assigned, cod, stopped = false;
  const button = (action,label,symbol,disabled=false)=>`<button type="button" data-ca="${action}"
    ${disabled?'disabled':''}>${icon(symbol)}${label}</button>`;
  const close = '<button type="button" class="icon" data-ca="close" aria-label="বন্ধ করুন">'+icon('close')+'</button>';
  const header = (title,controls=close)=>`<div class="ca-head"><h2 tabindex="-1" id="caTitle">${title}</h2>${controls}</div>`;
  const line = (order,text,kind='')=>`<li class="${kind}"><b>${esc(order.id)}</b><span>${esc(text)}</span></li>`;
  const render = html=>{
    dialog.innerHTML = html;
    dialog.scrollTop = 0;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('#caTitle').focus({preventScroll:true});
  };
  function menu() {
    selection = pickedOrders();
    ready = selection.filter(o=>!courierExclusion(o));
    assigned = selection.filter(o=>o.shipment && o.shipment.state!=='pending');
    cod = ready.reduce((total,o)=>total+orderDue(o),0);
    const skipped = selection.filter(o=>courierExclusion(o));
    const all = selection.length<page.length ? button('all','Select All','checklist') : '';
    const title = header(bn(selection.length)+'টি নির্বাচিত',all+close);
    if (!selection.length) {
      render(title+`<div class="ca-body"><p>তালিকায় অর্ডার টিক দিন অথবা এই পাতার ${bn(page.length)}টি অর্ডার একসঙ্গে বাছুন।</p>
        ${configured?'':button('setup','Steadfast সেটআপ','site')}</div>`);
      return;
    }
    const reviewable = selection.every(o=>!o.manual && !o.shipment && ['new','confirmed','rts'].includes(o.status));
    const unknown = assigned.some(o=>o.shipment.state==='unknown');
    const pending = selection.some(o=>o.shipment?.state==='pending');
    const booking = configured
      ? button('book','Entry To Steadfast · '+bn(ready.length),'steadfast',!ready.length)
      : button('setup','Steadfast সেটআপ','site');
    const verify = unknown ? 'বুকিং যাচাই প্রয়োজন। আবার না পাঠিয়ে স্ট্যাটাস যাচাই করুন।' : '';
    render(title+`<div class="ca-body">
      <section class="ca-service">
        <div class="ca-metric"><div><small>বুকিংয়ের জন্য প্রস্তুত</small><strong>${bn(ready.length)}টি অর্ডার</strong></div>
          <div><small>সংগ্রহযোগ্য COD</small><strong>${money(cod)}</strong></div></div>
        ${verify?`<p class="ca-warning">${verify}</p>`:''}
        ${pending?'<p class="ca-warning">বুকিং চলছে। এক মিনিট পর তালিকা রিফ্রেশ করে স্ট্যাটাস যাচাই করুন।</p>':''}
        ${skipped.length?`<details><summary>${bn(skipped.length)}টি নতুন বুকিং থেকে বাদ</summary>
          <ul>${skipped.map(o=>line(o,courierExclusion(o))).join('')}</ul></details>`:''}
        ${booking}
        ${configured?button('sync','স্ট্যাটাস যাচাই · '+bn(assigned.length),'refresh',!assigned.length):''}
      </section>
      <section><h3>প্রিন্ট ও প্যাকিং</h3><div class="ca-grid">
        ${selection.length===1 ? button('invoice','Invoice','detail') : button('printed','Mark Printed','checklist')}
        ${button('sticker','Sticker 2″ × 3″','sticker')}
        ${button('packing','প্যাকিং','products')}
        ${button('sheet','Print Sheet','print')}
      </div></section>
      ${reviewable?`<section><h3>অর্ডার স্ট্যাটাস</h3><div class="ca-grid">
        ${button('approved','Approve','checklist')}${button('rts','Ready to Ship','steadfast')}
      </div></section>`:''}
      <section><h3>অন্যান্য কাজ</h3><div class="ca-grid">
        ${button('csv','Excel (CSV)','install')}${button('duplicates',search.duplicates?'সব অর্ডার':'Duplicates','copy')}
      </div></section>
    </div>`);
  }

  function preview() {
    const duplicate = new Set(ready.map(o=>o.phone)).size<ready.length;
    render(header('Steadfast বুকিং নিশ্চিত করুন')+`<div class="ca-body">
      <p>${bn(ready.length)}টি অর্ডার পাঠানো হবে। নাম, ঠিকানা ও অগ্রিম বাদে বাকি টাকা মিলিয়ে নিন।</p>
      ${duplicate?'<p class="ca-warning">একই ফোন নম্বরে একাধিক অর্ডার আছে।</p>':''}
      <ul>${ready.map(o=>`<li><b>${esc(o.id)}</b><strong>${money(orderDue(o))}</strong>
        <small>${esc(o.name)} · ${esc(o.phone)}<br>${esc(o.address)}</small></li>`).join('')}</ul>
      <div class="ca-metric"><b>মোট COD</b><strong>${money(cod)}</strong></div>
    </div><div class="ca-footer">${button('back','ফিরুন','returnArrow')}
      <button type="button" id="courierConfirm" data-ca="confirm">${icon('steadfast')} ${bn(ready.length)}টি পাঠান</button></div>`);
  }

  async function submit(booking) {
    const batch = booking ? ready : assigned;
    if (!configured || !batch.length || page!==orders || list.inert) return;
    queryId++;
    const title = booking ? 'Steadfast বুকিং' : 'স্ট্যাটাস যাচাই';
    render(header(title,'')+`<div class="ca-body"><p role="status"></p>
      ${button('stop','চলতি অনুরোধের পর থামুন','close',batch.length===1)}</div>`);
    const progress = dialog.querySelector('[role=status]');
    const results = [];
    let success = 0;
    // Use the server's single, durable invoice claim. Never retry a lost reply.
    for (const order of batch) {
      if (stopped) break;
      progress.textContent = bn(results.length+1)+' / '+bn(batch.length)+' · '+order.id;
      try {
        const {shipment} = booking ? await api('steadfast/book',snapshot(order))
          : await api('steadfast/status',{id:order.id});
        const state = shipment.deliveryStatus;
        const label = deliveryLabels[state] || state || 'যাচাই হয়েছে';
        results.push(line(order,[booking?'বুকিং হয়েছে':label,shipment.consignmentId,shipment.trackingCode].filter(Boolean).join(' · '),'ca-ok'));
        success++;
      } catch (error) {
        results.push(line(order,error.message,'ca-error'));
        // Only isolated validation or order conflicts allow the next invoice.
        // Stop on connectivity loss, expired sessions, rate limits and uncertain responses.
        if (![404,409,422].includes(error.status)) break;
      }
    }
    await loadOrders();
    const remaining = batch.length-results.length;
    render(header(title)+`<div class="ca-body" id="courierResult">
      <strong role="status">সফল ${bn(success)}টি · সমস্যা ${bn(results.length-success)}টি${remaining?' · বাকি '+bn(remaining)+'টি':''}</strong>
      ${booking && success<results.length?'<p class="ca-warning">ফল অনিশ্চিত হলে আবার পাঠানোর আগে স্ট্যাটাস যাচাই করুন।</p>':''}
      <ul>${results.join('')}</ul></div>`);
  }

  dialog.oncancel = event=>{ if (busy) event.preventDefault(); };
  dialog.onclose = ()=>{
    if (dialog.open) return;
    dialog.onclick = dialog.oncancel = dialog.onclose = null;
    dialog.replaceChildren();
    const target = opener.isConnected ? opener : document.getElementById('courierOpen');
    // The native dialog restores focus when possible. Its asynchronous close
    // event must not steal a subsequent click or keypress on another control.
    if (target && document.activeElement===document.body && !document.querySelector('dialog[open]')) {
      target.focus({preventScroll:true});
    }
  };
  dialog.onclick = event=>{
    event.stopPropagation();
    const control = event.target.closest('button[data-ca]');
    if (!control || control.disabled) return;
    const action = control.dataset.ca;
    if (action==='stop') {
      stopped = true;
      control.disabled = true;
      control.textContent = 'থামানো হচ্ছে…';
      return;
    }
    if (busy) return;
    if (action==='close' || list.inert || page!==orders) return dialog.close();
    if (action==='all') {
      list.querySelectorAll('[data-pick]').forEach(pick=>pick.checked=true);
      markSelected();
      return menu();
    }
    if (action==='back') return menu();
    if (action==='book') return preview();
    if (action==='confirm' || action==='sync') return run(()=>submit(action==='confirm'));
    dialog.close();
    if (action==='setup') navigate('steadfast');
    else if (action==='invoice') {
      if (!printOrderInvoice(selection[0],saved)) notify('ইনভয়েস প্রিন্ট করা যায়নি।',true);
    } else if (action==='sticker') previewStickers(selection,saved.brand);
    else if (action==='packing') openPackingList(selection);
    else if (action==='sheet') window.print();
    else if (action==='duplicates') document.getElementById('duplicates').click();
    else if (action==='csv') downloadCsv('mahera-orders.csv',['অর্ডার','স্ট্যাটাস','মোট','অগ্রিম বাদে COD','কনসাইনমেন্ট'],
      selection.map(o=>[o.id,statuses[o.status],o.total,orderDue(o),o.shipment?.consignmentId]));
    else if (['printed','approved','rts'].includes(action)) changeBatch(action,selection);
  };
  menu();
}
