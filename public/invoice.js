'use strict';

// Build a temporary customer copy from the saved sale, never today's catalogue.
function printOrderInvoice(order,site) {
  if (!order?.id || !site?.brand || typeof window.print!=='function' ||
      document.querySelector('#invoiceSheet,#stickerPreview[open],#packingDialog[open]')) return false;
  const {manual,total,fee,createdAt} = order;
  const items = manual ? manual.items : [order];
  const discount = manual?.discount ?? order.discount ?? 0;
  const advance = manual?.advance ?? order.webAdvance?.amount ?? 0;
  const amount = value=>Number.isSafeInteger(value) && value>=0;
  const date = new Date(createdAt);
  if (!createdAt || !Number.isFinite(date.getTime()) || !Array.isArray(items) || !items.length ||
      !items.every(i=>i?.product && amount(i.quantity) && i.quantity>0 && amount(i.unitPrice)) ||
      ![total,fee,discount,advance].every(amount)) return false;
  const subtotal = items.reduce((sum,i)=>sum+i.quantity*i.unitPrice,0);
  const cod = orderDue(order);
  if (discount>subtotal || subtotal-discount+fee!==total || !amount(cod) || total-advance!==cod) return false;

  // The table header repeats on continuation pages. Keep the totals identifiable, too.
  const reference = items.length>4 ? `<small class="iv-reference">${esc(order.id)}</small>` : '';
  const lines = items.map(i=>`<tr>
    <td><strong>${esc(i.product)}</strong><small>${esc(i.variant)}${i.size?' · সাইজ '+esc(i.size):''}</small></td>
    <td>${bn(i.quantity)}</td><td>${money(i.unitPrice)}</td><td>${money(i.quantity*i.unitPrice)}</td>
  </tr>`).join('');
  const sum = (label,value)=>`<div><dt>${label}</dt><dd>${value<0?'−':''}${money(Math.abs(value))}</dd></div>`;
  // COD is the amount specified for delivery, not a live receivable after delivery or return.
  const sheet = document.createElement('article');
  sheet.id = 'invoiceSheet';
  sheet.lang = 'bn';
  sheet.innerHTML = `<div class="iv-heading"><strong>${esc(site.brand)}</strong><h1>ইনভয়েস</h1></div>
    <div class="iv-details">
      <div><small>ক্রেতা ও ডেলিভারির ঠিকানা</small>
        <strong>${esc(order.name)}</strong><p>${esc(order.phone)}</p><p>${esc(order.address)}</p>
      </div>
      <div><small>অর্ডার নম্বর</small><strong>${esc(order.id)}</strong>
        <p>${esc(date.toLocaleDateString('bn-BD',{timeZone:'Asia/Dhaka',dateStyle:'long'}))}</p>
      </div>
    </div>
    <table>
      <thead><tr><th>পণ্যের বিবরণ${reference}</th><th>পরিমাণ</th><th>একক মূল্য</th><th>মোট মূল্য</th></tr></thead>
      <tbody>${lines}</tbody>
    </table>
    <dl>${sum('পণ্যের মোট মূল্য',subtotal)}${sum('ছাড়',-discount)}${sum('ডেলিভারি চার্জ',fee)}
      ${sum('সর্বমোট',total)}${sum('অগ্রিম পরিশোধ',-advance)}${sum('নির্ধারিত ক্যাশ অন ডেলিভারি',cod)}</dl>
    <p class="iv-thanks">কেনাকাটার জন্য আপনাকে ধন্যবাদ।${reference}</p>`;

  const events = new AbortController();
  const options = {signal:events.signal};
  const close = ()=>{
    events.abort();
    sheet.remove();
    document.documentElement.classList.remove('invoice-print');
  };
  try {
    document.body.append(sheet);
    // Never send the surrounding admin ledger to the printer if invoice.css failed.
    if (getComputedStyle(sheet).display!=='none') {
      close();
      return false;
    }
    document.documentElement.classList.add('invoice-print');
    for (const event of ['afterprint','pagehide','popstate']) window.addEventListener(event,close,options);
    document.getElementById('orderTools')?.addEventListener('close',close,options);
    // Some mobile print sheets close without firing afterprint.
    for (const event of ['pointerdown','keydown']) document.addEventListener(event,close,{...options,capture:true});
    window.print();
    return true;
  } catch {
    close();
    return false;
  }
}
