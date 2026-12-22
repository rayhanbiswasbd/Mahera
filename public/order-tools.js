'use strict';

// Only the owner sees review stages. Customer messages use the public status.
async function openOrderTools(row, opener, site, repeat) {
  if (!row || document.getElementById('orderTools')) return;
  const id = row.id;
  const modal = document.createElement('dialog');
  modal.id = 'orderTools';
  modal.className = 'parcel-dialog';
  modal.setAttribute('aria-labelledby','otTitle');
  modal.innerHTML = `<header>
    <h2 id="otTitle">অর্ডারের বিস্তারিত</h2>
    <button type="button" class="icon" aria-label="বন্ধ করুন" autofocus>${icon('close')}</button>
  </header>
  <div class="ot-body" aria-busy="true"><p role="status">অর্ডার খুঁজছি…</p></div>`;
  const find = selector=>modal.querySelector(selector);
  const body = find('.ot-body');
  const close = ()=>modal.close();
  find('header button').onclick = close;
  window.addEventListener('popstate',close);
  window.addEventListener('pagehide',close);
  modal.addEventListener('close',()=>{
    window.removeEventListener('popstate',close);
    window.removeEventListener('pagehide',close);
    modal.remove();
    if (opener.isConnected) opener.focus({preventScroll:true});
  },{once:true});
  document.body.append(modal);
  modal.showModal();

  const stamp = at=>new Date(at).toLocaleString('bn-BD',{
    timeZone:'Asia/Dhaka',dateStyle:'medium',timeStyle:'short'
  });
  const stages = {processing:'যাচাই চলছে', incomplete:'অসম্পূর্ণ', good_no_response:'ভালো রেকর্ড, সাড়া নেই',
    no_response:'সাড়া নেই',advance_payment:'অগ্রিমের অপেক্ষায়',on_hold:'স্থগিত'};
  const state = (status,stage)=>status==='new' && stages[stage] ? stages[stage] : statuses[status] || status;
  const sources = {web:'ওয়েবসাইট', manual:'ম্যানুয়াল', admin:'অ্যাডমিন', review:'অর্ডার যাচাই', courier:'কুরিয়ার'};
  function timeline(history) {
    const list = history.events.map(event=>{
      const {fromStatus,toStatus,fromStage,toStage,source,at} = event;
      const label = fromStatus ? `${state(fromStatus,fromStage)} → ${state(toStatus,toStage)}` :
        `অর্ডার তৈরি · ${state(toStatus,toStage)}`;
      return `<li><strong>${esc(label)}</strong>
        <small>${esc(sources[source])} · ${esc(stamp(at))}</small></li>`;
    }).join('');
    return `<h3>স্ট্যাটাসের ইতিহাস</h3>
      ${list ? `<ol class="ot-history">${list}</ol>` : ''}
      ${history.legacy ? '<p class="ot-hint">আগের সব পরিবর্তনের রেকর্ড নেই। ইতিহাস চালুর পরের পরিবর্তন এখানে দেখা যাবে।</p>' : ''}`;
  }
  function summary(order) {
    const items = order.manual?.items ?? [order];
    const discount = order.manual?.discount ?? order.discount ?? 0;
    const advance = order.manual?.advance ?? order.webAdvance?.amount ?? 0;
    const active = ['new','confirmed','preorder','rts','shipped'].includes(order.status);
    const cost = (name,value)=>`<div><span>${name}</span><b>${value}</b></div>`;
    return `<div class="ot-contact">
      <strong>${esc(order.name)}</strong> <span>${esc(order.phone)}</span>
      <p>${esc(order.address)}</p>
      ${order.shipment?.state==='booked' && order.shipment.trackingCode ?
        `<small>কুরিয়ার ট্র্যাকিং কোড · ${esc(order.shipment.trackingCode)}</small>` : ''}</div>
      <ul class="ot-items">${items.map(item=>`<li>
        <div><strong>${esc(item.product)}</strong>
          <small>${esc([item.variant,item.size].filter(Boolean).join(' · '))} · ${bn(item.quantity)} × ${money(item.unitPrice)}</small></div>
        <b>${money(item.quantity*item.unitPrice)}</b></li>`).join('')}</ul>
      <div class="ot-cost">
        ${discount ? cost('ছাড়','−'+money(discount)) : ''}
        ${cost('ডেলিভারি চার্জ',money(order.fee))}
        ${cost('সর্বমোট',money(order.total))}
        ${advance ? cost('অগ্রিম',money(advance)) : ''}
        ${active && advance ? cost('বাকি',money(orderDue(order))) : ''}
      </div>`;
  }
  function templates(order) {
    const intro = `${site.brand} · অর্ডার ${id}`;
    const status = order.status==='new' ? 'অর্ডার পেয়েছি' : statuses[order.status];
    const trackPage = location.protocol==='https:' && location.hostname===site.domain.toLowerCase()
      && !location.hostname.endsWith('.trycloudflare.com') ? location.origin+'/order/track' : '';
    const trackingCode = order.shipment?.state==='booked' && order.shipment.trackingCode;
    return {
      status:`${intro}\nবর্তমান অবস্থা — ${status}।\nডেলিভারি চার্জসহ অর্ডারের মোট মূল্য ${money(order.total)}।`,
      track:`${intro}\nঅর্ডারের সর্বশেষ অবস্থা দেখতে ${trackPage || 'আমাদের ওয়েবসাইটের অর্ডার ট্র্যাকিং পেজে'} অর্ডার নম্বর ও অর্ডারের সময় দেওয়া মোবাইল নম্বর লিখুন।${trackingCode ? '\nকুরিয়ার ট্র্যাকিং কোড — '+trackingCode : ''}`,
      contact:`${intro}\nআপনার অর্ডার নিয়ে কথা বলতে চাই। কখন ফোন করলে আপনার সুবিধা হবে জানাবেন? ধন্যবাদ।`
    };
  }

  try {
    const [{orders},history] = await Promise.all([
      api('orders',{exactId:id}), api('admin/order-history',{id})
    ]);
    if (!modal.open) return;
    const order = orders.find(item=>item.id===id);
    if (!order || history.id!==id || history.status!==order.status) {
      throw new Error('অর্ডারের তথ্য বদলেছে। তালিকা রিফ্রেশ করে আবার খুলুন।');
    }
    const messages = templates(order);
    body.innerHTML = `<div class="ot-heading">
      <div><div class="ot-number"><strong>${esc(id)}</strong>
        <button type="button" class="icon" id="otCopyId" aria-label="অর্ডার নম্বর কপি করুন" title="অর্ডার নম্বর কপি করুন">${icon('copy')}</button>
      </div><span>${esc(state(order.status,order.manual ? null : order.stage))}</span></div>
      <small role="status" id="otCopyNote"></small>
      <small>${order.manual?'ম্যানুয়াল':'ওয়েবসাইট'} · ${esc(stamp(order.createdAt))}</small>
    </div>
    <div class="ot-nav" role="group" aria-label="অর্ডারের তথ্য">
      <button type="button" aria-pressed="true" aria-controls="otDetails">বিবরণ</button>
      <button type="button" aria-pressed="false" aria-controls="otHistory">ইতিহাস</button>
      <button type="button" aria-pressed="false" aria-controls="otMessage">বার্তা</button>
    </div>
    <section id="otDetails">
      ${summary(order)}
      <div class="ot-actions">
        <button type="button" id="printInvoice">${icon('print')} ইনভয়েস প্রিন্ট</button>
        <button type="button" class="primary" id="repeatOrder">${icon('orders')} আবার অর্ডার</button>
      </div>
      <small>আবার অর্ডার করলে বর্তমান দামে নতুন খসড়া খুলবে।</small>
    </section>
    <section id="otHistory" hidden>${timeline(history)}</section>
    <section id="otMessage" hidden>
      <label for="otTemplate">ক্রেতার জন্য বার্তা</label>
      <select id="otTemplate"><option value="status">অর্ডারের অবস্থা</option>
        <option value="track">অর্ডার ট্র্যাক করার নিয়ম</option>
        <option value="contact">কথা বলার সময় জানতে চাওয়া</option></select>
      <textarea id="otText" aria-label="বার্তার খসড়া" rows="5" readonly></textarea>
      <button type="button" class="primary" id="otCopy">বার্তা কপি করুন</button>
      <small>কপি করার পর নিজে পাঠান।</small>
    </section>
    <p role="status" id="otFeedback"></p>`;
    const feedback = (text,error=false)=>{
      const note = find('#otFeedback');
      note.textContent = text;
      note.classList.toggle('ot-error',error);
    };
    const copied = find('#otCopyNote');
    find('#otCopyId').onclick = async ()=>{
      try {
        await navigator.clipboard.writeText(id);
        copied.textContent = 'অর্ডার নম্বর কপি হয়েছে।';
      } catch {
        if (!modal.open) return;
        const range = document.createRange();
        range.selectNodeContents(find('.ot-number strong'));
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        copied.textContent = 'অর্ডার নম্বর নির্বাচন করা হয়েছে। হাতে কপি করুন।';
      }
    };
    const nav = modal.querySelectorAll('.ot-nav button');
    for (const button of nav) button.onclick = ()=>{
      for (const tab of nav) {
        tab.setAttribute('aria-pressed',String(tab===button));
        find('#'+tab.getAttribute('aria-controls')).hidden = tab!==button;
      }
      copied.textContent = '';
      feedback('');
      body.scrollTop = 0;
    };
    const preview = find('#otText');
    const template = find('#otTemplate');
    template.onchange = ()=>{
      preview.value = messages[template.value];
      feedback('');
    };
    template.onchange();
    find('#otCopy').onclick = async ()=>{
      const text = preview.value;
      try {
        await navigator.clipboard.writeText(text);
        if (preview.value===text) feedback('বার্তা কপি হয়েছে।');
      } catch {
        if (!modal.open || preview.value!==text || preview.closest('section').hidden) return;
        preview.focus();
        preview.select();
        feedback('বার্তা নির্বাচন করা হয়েছে। ফোন বা কিবোর্ড থেকে কপি করুন।');
      }
    };
    find('#printInvoice').onclick = ()=>{
      feedback('');
      if (!printOrderInvoice(order,site)) feedback('ইনভয়েস প্রিন্ট চালু করা যায়নি।',true);
    };
    const again = find('#repeatOrder');
    again.onclick = async ()=>{
      again.disabled = true;
      feedback('বর্তমান দাম যাচাই করছি…');
      try {
        const catalog = await api('admin/site');
        if (!modal.open) return;
        close();
        repeat(order,catalog);
      } catch (error) {
        again.disabled = false;
        feedback(error.message,true);
      }
    };
  } catch (error) {
    body.textContent = error.message;
    body.setAttribute('role','alert');
  } finally {
    body.setAttribute('aria-busy','false');
  }
}
