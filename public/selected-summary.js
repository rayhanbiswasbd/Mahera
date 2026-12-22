'use strict';

// Use the current page's receipt snapshots. A paid or closed order may still
// carry its original courier COD, so only sum that amount for open orders.
function renderSelectedSummary(selected) {
  const panel = document.getElementById('selectedSummary');
  if (!panel) return;
  panel.hidden = !selected.length;
  if (!selected.length) {
    panel.replaceChildren();
    return;
  }

  let pieces=0, inside=0, total=0, advance=0, cod=0, excluded=0;
  const phones = new Set();
  const repeated = new Set();
  for (const order of selected) {
    for (const item of order.manual?.items ?? [order]) pieces += item.quantity;
    if (order.zone==='inside') inside++;
    total += order.total;
    advance += order.manual?.advance ?? order.webAdvance?.amount ?? 0;
    if (!['new','confirmed','preorder','rts','shipped'].includes(order.status)) {
      excluded++;
      continue;
    }
    cod += orderDue(order);
    if (phones.has(order.phone)) repeated.add(order.phone);
    phones.add(order.phone);
  }

  const metric = (label,amount)=>`<div><dt>${label}</dt><dd>${money(amount)}</dd></div>`;
  panel.innerHTML = `<div class="ss-count">
    <strong>${bn(selected.length)}টি অর্ডার · ${bn(pieces)} পিস</strong>
    <span>ঢাকার ভেতরে ${bn(inside)}টি · বাইরে ${bn(selected.length-inside)}টি</span>
  </div>
  <dl>
    ${metric('মোট মূল্য',total)}
    ${metric('অগ্রিম',advance)}
    ${metric('চলতি অর্ডারের COD',cod)}
  </dl>
  ${excluded ? `<p>চলতি নয় এমন ${bn(excluded)}টি অর্ডার COD হিসাবে ধরা হয়নি।</p>` : ''}
  ${repeated.size ? `<p class="ss-warning">${icon('info')}<span>${bn(repeated.size)}টি নম্বরে একাধিক চলতি অর্ডার। পাঠানোর আগে মিলিয়ে নিন।</span></p>` : ''}`;
}
