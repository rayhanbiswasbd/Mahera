'use strict';

function customerActions(customer,index) {
  const blocked = customer.blacklisted;
  const label = blocked ? 'ব্ল্যাকলিস্টে' : index == null ? 'কল হিস্ট্রি ও ব্ল্যাকলিস্ট' : 'কল হিস্ট্রি';
  const count = customer.callCount ? ` · ${bn(customer.callCount)}${blocked?' কল':''}` : '';
  return `<button type="button" ${index == null ? 'data-profile-tools' : `data-customer-tools="${index}"`}
    class="customer-action${blocked?' customer-blocked':''}" aria-haspopup="dialog"
    aria-label="${blocked?'ব্ল্যাকলিস্টে · ':''}কল হিস্ট্রি ও ব্ল্যাকলিস্ট ${esc(customer.phone)}" title="কল হিস্ট্রি ও ব্ল্যাকলিস্ট">
    ${icon(blocked?'fraud':'phone')} ${label}${count}</button>`;
}

async function openCustomerTools(customer,opener,refresh) {
  if (!customer || document.querySelector('#customerDialog')) return;
  const {name,phone,id} = customer;
  const outcomes = {confirmed:'অর্ডার নিশ্চিত',answered:'কথা হয়েছে',missed:'ধরেননি',busy:'ব্যস্ত',
    callback:'পরে কল করতে বলেছেন',declined:'নিতে চান না',wrong:'ভুল নম্বর'};
  const stamp = date=>new Date(date).toLocaleString('bn-BD',
    {timeZone:'Asia/Dhaka',dateStyle:'medium',timeStyle:'short'});
  const send = payload=>api('admin/customer-tools',{phone,...payload});
  const dialog = document.createElement('dialog');
  dialog.id = 'customerDialog';
  dialog.className = 'parcel-dialog edit-order';
  dialog.setAttribute('aria-labelledby','customerTitle');
  dialog.innerHTML = `<header class="row between">
    <div class="grow"><h2 id="customerTitle">কল হিস্ট্রি ও ব্ল্যাকলিস্ট</h2>
      <small>${esc(name)}${id?' · '+esc(id):''}</small></div>
    <button type="button" class="icon" data-exit aria-label="বন্ধ করুন" autofocus>${icon('close')}</button>
    </header><a class="customer-dial" href="tel:${esc(phone)}">${icon('phone')} ${esc(phone)}</a>
    <div class="stack" data-content>তথ্য আসছে…</div><p role="alert" hidden></p>`;
  const find = query=>dialog.querySelector(query);
  const content = find('[data-content]');
  const error = find('[role=alert]');
  const close = ()=>dialog.close();
  const report = err=>{
    error.textContent = err.message;
    error.hidden = false;
    error.scrollIntoView({block:'nearest'});
  };
  let saving = false;
  find('[data-exit]').onclick = close;
  dialog.oncancel = event=>{ if (saving) event.preventDefault(); };
  dialog.onclose = ()=>{
    window.removeEventListener('popstate',close);
    dialog.remove();
    if (opener.isConnected) opener.focus({preventScroll:true});
  };
  window.addEventListener('popstate',close);
  document.body.append(dialog);
  dialog.showModal();

  let before;
  function appendHistory(data) {
    const list = find('[data-calls]');
    for (const call of data.calls) {
      before = call.id;
      list.insertAdjacentHTML('beforeend',`<li>
        <div class="row between"><strong>${esc(outcomes[call.outcome])}</strong><small>${stamp(call.calledAt)}</small></div>
        ${call.orderId?`<small>${esc(call.orderId)}</small>`:''}
        ${call.followUp?`<small> ফলোআপ · ${dashboardDate(call.followUp)}</small>`:''}
        ${call.note?`<p>${esc(call.note)}</p>`:''}</li>`);
    }
    if (!list.children.length) list.innerHTML = '<li class="muted">এই নম্বরে কোনো কল সেভ করা হয়নি।</li>';
    find('[data-older]').hidden = !data.more;
  }

  let state;
  try {
    state = await send({action:'read'});
  } catch (err) {
    content.replaceChildren();
    return report(err);
  }
  if (!dialog.open) return;
  const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  content.innerHTML = `
    ${state.blocked ? `<form class="customer-blocked" data-action="unblock">
      <strong>ব্ল্যাকলিস্টে আছে · কুরিয়ার বুকিং বন্ধ</strong>
      <p>${esc(state.reason)}</p><small>${stamp(state.updatedAt)}</small>
      <button type="submit">ব্ল্যাকলিস্ট থেকে সরান</button>
    </form>` : `<details><summary>${icon('fraud')} ব্ল্যাকলিস্টে যোগ করুন</summary>
      <form data-action="block">
        <small>নতুন অর্ডার আসবে। এই নম্বরে কুরিয়ার বুকিং বন্ধ থাকবে।</small>
        <label>কারণ<input name="reason" maxlength="300" required autocomplete="off"></label>
        <button type="submit" class="remove">ব্ল্যাকলিস্টে যোগ করুন</button>
      </form></details>`}
    <form data-action="call" autocomplete="off">
      <div class="customer-fields">
        <label>কলের ফলাফল<select name="outcome" required><option value="">বেছে নিন</option>
          ${Object.entries(outcomes).map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}
        </select></label>
        ${id?`<label>ফলোআপ <small>ঐচ্ছিক</small><input type="date" name="followUp"
          min="${new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Dhaka'})}">
          ${customer.followUp?`<small>বর্তমান · ${dashboardDate(customer.followUp)}। তারিখ দিলে বদলাবে।</small>`:''}</label>`:''}
      </div>
      <label>কলের নোট <small>ঐচ্ছিক</small><textarea name="note" rows="2" maxlength="500"></textarea></label>
      <small>শুধু কলের তথ্য সেভ হবে। অর্ডারের অবস্থা বদলাবে না।</small>
      <button type="submit" class="primary">${icon('save')} কল সেভ করুন</button>
    </form>
    <section><h3>এই নম্বরের কল হিস্ট্রি</h3><ol data-calls></ol>
      <button type="button" data-older>আগের কল দেখুন</button></section>`;
  appendHistory(state);
  find('[data-older]').onclick = async event=>{
    const button = event.currentTarget;
    button.disabled = true;
    error.hidden = true;
    try { appendHistory(await send({action:'read',before})); }
    catch (err) { report(err); }
    finally { button.disabled = false; }
  };

  dialog.onsubmit = async event=>{
    event.preventDefault();
    event.stopPropagation();
    if (saving) return;
    const form = event.target;
    const action = form.dataset.action;
    const values = Object.fromEntries(new FormData(form));
    if (action === 'call') {
      values.requestId = requestId;
      if (id) values.orderId = id;
      if (values.followUp) values.orderVersion = customer.version;
    } else {
      values.version = state.version;
      if (action === 'unblock' && !confirm('এই নম্বরে আবার কুরিয়ার বুকিং চালু করবেন?')) return;
    }
    saving = dialog.inert = true;
    error.hidden = true;
    let flags;
    try {
      flags = await send({action,...values});
    } catch (err) {
      report(err);
      return;
    } finally {
      saving = dialog.inert = false;
    }
    close();
    notify({block:'ব্ল্যাকলিস্টে যোগ হয়েছে।',unblock:'ব্ল্যাকলিস্ট থেকে সরানো হয়েছে।',call:'কল সেভ হয়েছে।'}[action]);
    if (opener.isConnected) await refresh(flags);
  };
}
