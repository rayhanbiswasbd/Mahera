'use strict';

// Use the displayed range and exact ledger labels, just like the page totals.
// Supplier names are part of the owner report. References and notes stay in history.
function mountSpending(container, data, view) {
  const purchases = view==='purchases';
  const {from,to} = data;
  const byName = new Map();
  let total = 0;
  for (const entry of data.entries) {
    if (entry.voided || entry.kind!==(purchases?'purchase':'expense')) continue;
    const name = purchases ? entry.supplier : entry.category;
    if (!byName.has(name)) byName.set(name,{name,amount:0,units:0,rows:[]});
    const group = byName.get(name);
    group.amount += entry.amount;
    group.units += purchases ? entry.quantity : 0;
    group.rows.push(entry);
    total += entry.amount;
  }
  const groups = [...byName.values()].sort((a,b)=>b.amount-a.amount);
  const share = group=>total ? Math.round(group.amount*1000/total)/10 : 0;
  const pretty = day=>dashboardDate(day,{day:'numeric',month:'short',year:'numeric'});
  const period = from===to ? pretty(from) : pretty(from)+' – '+pretty(to);
  const title = purchases?'সরবরাহকারী অনুযায়ী ক্রয়':'খাত অনুযায়ী খরচ';
  const action = purchases?'সরবরাহকারীর নামসহ CSV':'খাত অনুযায়ী CSV';
  const panel = document.createElement('details');
  panel.id = 'spending';
  panel.className = 'box';
  panel.innerHTML = `<summary>
    ${icon(view)}
    <span><b>${title}</b><small>${period}</small></span>
    <span class="sp-action">${icon('down')}</span>
  </summary>
  ${groups.length ? `<div class="sp-tools">
    <small>বাতিল এন্ট্রি বাদ দেওয়া হয়েছে। বিস্তারিত দেখতে ${purchases?'সরবরাহকারীর নাম':'খাত'} চাপুন।</small>
    <button type="button" id="spendingCsv">${icon('install')} ${action}</button>
  </div>` : '<p class="sp-empty">এই সময়ে কোনো কার্যকর এন্ট্রি নেই।</p>'}`;
  container.querySelector('.biz-layout').before(panel);
  if (!groups.length) return;

  // Build line details on demand, independent of the history's display limit.
  function lines(group) {
    return `<ul aria-label="${esc(group.name)} এন্ট্রি">${group.rows.map(row=>{
      const label = [row.product,row.variant,row.size].filter(Boolean).join(' · ');
      return `<li>
        <time datetime="${esc(row.date)}">${pretty(row.date)}</time>
        ${purchases ? `<span>${esc(label)}<small>${bn(row.quantity)} পিস × ${money(row.unitCost)}</small></span>` : ''}
        <b>${money(row.amount)}</b></li>`;
    }).join('')}</ul>`;
  }

  for (const group of groups) {
    const detail = document.createElement('details');
    detail.className = 'sp-group';
    detail.innerHTML = `<summary>
      <span><b>${esc(group.name)}</b>
        <small>${bn(group.rows.length)}টি এন্ট্রি${purchases?' · '+bn(group.units)+' পিস':''}</small></span>
      <span class="sp-bar"><progress aria-hidden="true" value="${group.amount}" max="${total}"></progress>${bn(share(group))}%</span>
      <strong>${money(group.amount)}</strong>${icon('down')}
    </summary>`;
    detail.addEventListener('toggle',()=>{
      if (detail.open && !detail.querySelector('ul')) detail.insertAdjacentHTML('beforeend',lines(group));
    });
    panel.append(detail);
  }
  panel.querySelector('#spendingCsv').onclick = ()=>{
    const header = ['শুরু','শেষ',purchases?'সরবরাহকারী':'খাত','এন্ট্রি',...(purchases?['পিস']:[]),'মোট টাকা','মোটের ভাগ (%)'];
    const rows = groups.map(group=>[from,to,group.name,group.rows.length,...(purchases?[group.units]:[]),
      group.amount,share(group)]);
    downloadCsv(`mahera-${purchases?'suppliers':'expenses'}-${from}-${to}.csv`,header,rows);
  };
}
