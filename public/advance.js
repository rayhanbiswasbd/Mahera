'use strict';

function orderDue(order) {
  return order.due ?? order.manual?.due ?? order.total;
}

function advanceSummary(order,index,web) {
  const paid = order.webAdvance;
  const collected = paid ? `<small class="advance-paid">অগ্রিম ${money(paid.amount)}</small>` : '';
  const due = web && !paid ? '' : `<small class="advance-due">${paid?'বাকি':'Due'} ${money(orderDue(order))}</small>`;
  const trigger = !order.manual && (paid || order.advanceEditable) ?
    `<button type="button" data-advance="${index}" aria-haspopup="dialog" aria-controls="advanceDialog"
      aria-label="${paid?'অগ্রিমের বিবরণ':'অগ্রিম যোগ করুন'} ${esc(order.id)}">${paid?'বিবরণ':'+ অগ্রিম'}</button>` : '';
  return collected+due+trigger;
}

function advanceDialog() {
  return '<dialog id="advanceDialog" class="parcel-dialog edit-order" aria-labelledby="advanceTitle"></dialog>';
}

function openAdvance(order,opener) {
  const dialog = document.getElementById('advanceDialog');
  const paid = order.webAdvance;
  const editable = order.advanceEditable;
  if (order.manual || (!paid && !editable) || dialog.open) return;
  const title = paid ? 'অগ্রিমের বিবরণ' : 'অগ্রিম যোগ করুন';
  const stamp = paid && new Date(paid.recordedAt).toLocaleString('bn-BD',
    {timeZone:'Asia/Dhaka',dateStyle:'medium',timeStyle:'short'});
  dialog.innerHTML = `<form id="advanceForm" class="stack" autocomplete="off">
    <div class="row between">
      <div class="grow"><h2 id="advanceTitle">${icon('wallet')} ${title}</h2>
        <small>${esc(order.id)} · ${esc(order.name)}</small></div>
      <button type="button" class="icon" data-dismiss aria-label="বন্ধ করুন">${icon('close')}</button>
    </div>
    <div class="advance-balance">
      <div><small>অর্ডারের মোট</small><strong>${money(order.total)}</strong></div>
      <div><small>কুরিয়ারে বাকি</small><output aria-label="কুরিয়ারে বাকি">${money(orderDue(order))}</output></div>
    </div>
    ${paid ? `<small>${esc(stamp)} · ${money(paid.amount)} অগ্রিম সেভ করা হয়েছে।${editable?' সংশোধন করলে আগের অঙ্কটি বদলে যাবে।':''}</small>` : ''}
    <div class="advance-fields">
      <label>অগ্রিম টাকা
        <input name="amount" inputmode="numeric" maxlength="10" placeholder="যেমন ৫০০" required value="${paid?.amount ?? ''}"></label>
      <label>পেমেন্ট পদ্ধতি
        <select name="method" required><option value="">বেছে নিন</option>
          <option value="bkash">বিকাশ</option><option value="nagad">নগদ</option></select></label>
    </div>
    <label>লেনদেনের আইডি
      <input name="transactionId" maxlength="64" required spellcheck="false" autocapitalize="characters"
        placeholder="TrxID" value="${esc(paid?.transactionId ?? '')}"></label>
    ${editable ? `<label class="advance-check"><input type="checkbox" name="verified" required>
      <span>অ্যাপে লেনদেনের আইডি ও টাকার অঙ্ক মিলিয়ে টাকা পাওয়া নিশ্চিত করেছি।</span></label>
      <p role="alert" hidden></p>
      <div class="advance-actions">
        ${paid?'<button type="button" class="remove" data-void>অগ্রিম বাতিল</button>':''}
        <button type="submit" class="primary" disabled>${paid?'সংশোধন সেভ করুন':'অগ্রিম সেভ করুন'}</button>
      </div>` : '<small>অর্ডারের বর্তমান অবস্থায় অগ্রিম পরিবর্তন করা যাবে না।</small>'}
  </form>`;
  const form = dialog.querySelector('form');
  const {amount,transactionId,verified} = form.elements;
  const method = form.elements.namedItem('method');
  method.value = paid?.method || '';
  dialog.oncancel = event=>{ if (busy) event.preventDefault(); };
  dialog.onclose = ()=>{
    if (dialog.open) return;
    dialog.replaceChildren();
    dialog.onclose = null;
    if (opener.isConnected) opener.focus({preventScroll:true});
  };
  if (!editable) {
    form.onsubmit = event=>{ event.preventDefault(); event.stopPropagation(); };
    amount.readOnly = transactionId.readOnly = true;
    method.disabled = true;
    dialog.showModal();
    return;
  }

  const submit = form.querySelector('[type=submit]');
  const error = form.querySelector('[role=alert]');
  const balance = form.querySelector('output');
  const digits = text=>text.trim().replace(/[০-৯]/g,d=>'০১২৩৪৫৬৭৮৯'.indexOf(d));
  function values() {
    const number = digits(amount.value);
    const value = /^\d+$/.test(number) ? Number(number) : 0;
    const valid = value>0 && value<=order.total;
    const reference = digits(transactionId.value).toUpperCase();
    amount.setCustomValidity(valid ? '' : '১ থেকে '+money(order.total)+' পর্যন্ত অগ্রিম দিন।');
    transactionId.setCustomValidity(/^[A-Z0-9][A-Z0-9-]{3,63}$/.test(reference) ? '' :
      '৪ থেকে ৬৪টি ইংরেজি অক্ষর, সংখ্যা বা হাইফেন দিন। শুরুতে অক্ষর বা সংখ্যা দিন।');
    balance.textContent = valid ? money(order.total-value) : number ? '—' : money(order.total);
    submit.disabled = !verified.checked;
    return {amount:value,method:method.value,transactionId:reference,verified:verified.checked};
  }
  form.oninput = event=>{
    error.hidden = true;
    if (event.target!==verified) verified.checked = false;
    values();
  };
  async function save(change) {
    if (busy) return;
    error.hidden = true;
    await run(async ()=>{
      try {
        const result = await api('admin/advance',{id:order.id,version:order.advanceVersion,...change});
        dialog.close();
        await loadOrders();
        const reprint = order.printed && result.due !== orderDue(order) ? ' নতুন স্টিকার প্রিন্ট করুন।' : '';
        notify((change.action==='void'?'অগ্রিম বাতিল হয়েছে।':'অগ্রিম সেভ হয়েছে।')+' কুরিয়ারে বাকি '+money(result.due)+reprint);
      } catch (e) {
        error.textContent = e.message;
        error.hidden = false;
      }
    });
    if (!dialog.open && dialog.isConnected) {
      const index = orders.findIndex(item=>item.id===order.id);
      const next = document.querySelector(`#orders [data-advance="${index}"]`) || document.getElementById('refresh');
      next?.focus({preventScroll:true});
    }
  }
  form.onsubmit = event=>{
    event.preventDefault();
    event.stopPropagation();
    const change = values();
    if (verified.checked && form.reportValidity()) save(change);
  };
  if (paid) form.querySelector('[data-void]').onclick = ()=>{
    if (!busy && confirm(`${order.id} থেকে ${money(paid.amount)} অগ্রিম বাতিল করবেন? কুরিয়ারে বাকি হবে ${money(order.total)}। এতে টাকা ফেরত পাঠানো হবে না।`)) {
      save({action:'void'});
    }
  };
  dialog.showModal();
}
