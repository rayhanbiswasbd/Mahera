'use strict';

// The order list holds the item snapshots. Do not mix current catalogue prices,
// customer details or private notes into either the dialog or the print job.
function openPackingList(selected) {
  if (!selected.length || document.getElementById('packingDialog')) return;
  const orders = selected.filter(o=>!o.blacklisted && ['confirmed','rts'].includes(o.status));
  const skipped = selected.length-orders.length;
  const totals = new Map();
  let pieces = 0;
  const lines = order=>order.manual?.items ?? [order];
  for (const order of orders) {
    for (const {slug,product,variant,size,quantity} of lines(order)) {
      // Same identity as businessSku(), including the selected size.
      const key=JSON.stringify([slug,variant,size]);
      if (!totals.has(key)) totals.set(key,{product,variant,size,quantity:0});
      totals.get(key).quantity+=quantity;
      pieces+=quantity;
    }
  }
  const line = item=>`<div class="pk-line">
    <div><b>${esc(item.product)}</b>
      <small>${esc(item.variant)}${item.size?' · সাইজ '+esc(item.size):''}</small>
    </div>
    <strong>${bn(item.quantity)} পিস</strong></div>`;
  const count = bn(orders.length)+'টি অর্ডার · '+bn(pieces)+' পিস';
  const summary = [...totals.values()].map(line).join('');
  const invoices = orders.map(order=>`<article class="pk-invoice">
      <label><input type="checkbox" aria-label="${esc(order.id)} প্যাক করা হয়েছে">
        <b>${esc(order.id)}</b><span>প্যাক বাকি</span></label>
      ${lines(order).map(line).join('')}
    </article>`).join('');

  const dialog = document.createElement('dialog');
  dialog.id = 'packingDialog';
  dialog.setAttribute('aria-labelledby','packingTitle');
  dialog.innerHTML = `<div class="pk-head">
    <div><h2 id="packingTitle">প্যাকিং তালিকা</h2><small>${count}</small></div>
    <button type="button" class="icon" data-pk-close aria-label="বন্ধ করুন" autofocus>${icon('close')}</button>
  </div>
  <div class="pk-content">
    ${skipped?`<p class="pk-warning">${bn(skipped)}টি অর্ডার বাদ পড়েছে। শুধু অনুমোদিত বা পাঠানোর জন্য প্রস্তুত (RTS) অর্ডার নিন। ব্ল্যাকলিস্টে থাকা নম্বরের অর্ডার বাদ যায়।</p>`:''}
    ${orders.length?`<section class="pk-group"><h3>পণ্য সংগ্রহ</h3>${summary}</section>
      <section class="pk-group"><h3>অর্ডার ধরে প্যাকিং</h3>${invoices}</section>`:''}
  </div>
  ${orders.length?`<div class="pk-footer">
    <div><b role="status"></b><small>তালিকা বন্ধ করলে টিক মুছে যাবে। অর্ডারের অবস্থা বদলাবে না।</small></div>
    <button type="button" class="primary" data-pk-print>${icon('print')} প্রিন্ট করুন</button>
  </div>`:''}`;

  // Keep a simple flow document for multi-page printing. Only copy the two
  // approved item sections. Neither private order rows nor warnings are printed.
  const paper = document.createElement('div');
  paper.id = 'packingSheet';
  paper.setAttribute('aria-hidden','true');
  if (orders.length) {
    paper.innerHTML=`<h2>প্যাকিং তালিকা</h2><p>${count}</p>`;
    for (const group of dialog.querySelectorAll('.pk-group')) paper.append(group.cloneNode(true));
    const boxes = [...dialog.querySelectorAll('input')];
    const printed = [...paper.querySelectorAll('input')];
    const progress = dialog.querySelector('[role=status]');
    function update() {
      let done=0;
      boxes.forEach((box,i)=>{
        printed[i].checked=box.checked;
        const label=box.checked?'প্যাক হয়েছে':'প্যাক বাকি';
        box.parentElement.querySelector('span').textContent=label;
        printed[i].parentElement.querySelector('span').textContent=label;
        if (box.checked) done++;
      });
      progress.textContent = done===orders.length ? 'সব অর্ডার প্যাক হয়েছে' :
        bn(orders.length)+'টির মধ্যে '+bn(done)+'টি প্যাক হয়েছে';
    }
    update();
    dialog.onchange=update;
    dialog.querySelector('[data-pk-print]').onclick=()=>window.print();
  }
  const close = ()=>dialog.close();
  dialog.querySelector('[data-pk-close]').onclick=close;
  dialog.onclose=()=>{
    document.documentElement.classList.remove('packing-open');
    paper.remove();
    dialog.remove();
    window.removeEventListener('popstate',close);
    window.removeEventListener('pagehide',close);
  };
  window.addEventListener('popstate',close);
  window.addEventListener('pagehide',close);
  document.body.append(paper,dialog);
  dialog.showModal();
  // Isolate private order rows even on print engines without :has().
  document.documentElement.classList.add('packing-open');
}
