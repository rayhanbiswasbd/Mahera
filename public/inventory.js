'use strict';

// This is the current ledger snapshot, even when the history date range is changed.
function mountInventory(container,data) {
  if (!data.stock.length || !data.stock.every(item=>Object.hasOwn(item,'fifoValue'))) return;
  const tracked = data.stock.filter(item=>item.tracked);
  const issues = item=>item.tracked && (item.unknownCost>0 || item.available<0 || !Number.isSafeInteger(item.fifoValue));
  const delta = item=>item.latestPurchase && item.previousPurchase ?
    item.latestPurchase.unitCost - item.previousPurchase.unitCost : null;
  const cost = item=>item.tracked && !item.shortage && (!item.unknownCost || item.unknownCost<item.onHand) && Number.isSafeInteger(item.fifoValue) ? item.fifoValue : null;
  const title = item=>[item.product,item.variant,item.size].filter(Boolean).join(' · ');
  const pretty = date=>dashboardDate(date,{day:'numeric',month:'short',year:'numeric'});
  const price = entry=>entry ? `${money(entry.unitCost)}<small>${pretty(entry.date)}</small>` : '—';
  const showMoney = n=>Number.isSafeInteger(n) ? money(n) : '—';
  function knownTotal(list) {
    let value = null;
    for (const item of list) {
      const part = cost(item);
      if (part!==null) value = (value ?? 0)+part;
    }
    return showMoney(value);
  }

  const panel = document.createElement('section');
  panel.className = 'box';
  panel.id = 'inventoryValue';
  const flagged = tracked.filter(issues).length;
  const goneUp = tracked.filter(item=>delta(item)>0).length;
  panel.innerHTML = `<div>
      <h2>${icon('wallet')} মজুতের জানা ক্রয়মূল্য</h2>
      <strong>${knownTotal(tracked)}</strong>
    </div>
    <div class="iv-highlights">
      <span>দাম বেড়েছে <b>${bn(goneUp)}টি</b></span>
      <span>যাচাই বাকি <b>${bn(flagged)}টি</b></span>
      <span>গণনা হয়নি <b>${bn(data.stock.length-tracked.length)}টি</b></span>
    </div>
    <button type="button" aria-haspopup="dialog">মূল্য ও দামের তুলনা ${icon('right')}</button>`;
  container.querySelector('.biz-layout').before(panel);

  const filters = {
    tracked:['হিসাব রাখা পণ্য',item=>item.tracked],
    positive:['মজুত আছে',item=>item.onHand>0],
    up:['ক্রয়মূল্য বেড়েছে',item=>delta(item)>0],
    down:['ক্রয়মূল্য কমেছে',item=>delta(item)<0],
    review:['যাচাই বাকি',issues],
    untracked:['গণনা হয়নি',item=>!item.tracked],
    all:['সব পণ্য',()=>true]
  };
  const open = panel.querySelector('button');
  open.onclick = ()=>{
    const dialog = document.createElement('dialog');
    dialog.id = 'inventoryDialog';
    dialog.className = 'biz-dialog';
    dialog.setAttribute('aria-labelledby','inventoryHeading');
    dialog.innerHTML = `<div class="biz-heading">
        <h2 id="inventoryHeading">${icon('stock')} মজুতের মূল্য</h2>
        <button type="button" class="icon" data-close aria-label="বন্ধ করুন" autofocus>${icon('close')}</button>
      </div>
      <div class="iv-body">
        <p class="iv-hint">${pretty(data.today)} পর্যন্ত বর্তমান মজুত। আগে কেনা পণ্য আগে বের হয়েছে ধরে (FIFO) হিসাব করা হয়েছে। সংরক্ষিত পিসও মজুতে আছে।</p>
        <div class="iv-filters">
          <label>পণ্য খুঁজুন<input type="search" id="inventorySearch" autocomplete="off" placeholder="নাম, প্যাকেজ বা সাইজ"></label>
          <label>তালিকা<select id="inventoryFilter">${Object.entries(filters).map(([key,[name]])=>
            `<option value="${key}">${name}</option>`).join('')}</select></label>
        </div>
        <div id="inventoryRows"></div>
        <p class="iv-hint">সর্বশেষ দুটি বহাল ক্রয়ের প্রতি পিসের দাম পাশাপাশি দেখানো হয়েছে। স্টক সমন্বয় এতে নেই। অজানা দাম ও ঘাটতির মূল্য মোটে যোগ হয়নি।</p>
      </div>
      <div class="iv-footer">
        <div role="status" id="inventoryTotals"></div>
        <button type="button" id="inventoryCsv" class="primary">${icon('install')} CSV নিন</button>
      </div>`;
    const find = selector=>dialog.querySelector(selector);
    const group = find('#inventoryFilter');
    const input = find('#inventorySearch');
    const save = find('#inventoryCsv');
    group.value = tracked.length ? 'tracked' : 'all';
    let rows = [];
    const normalize = value=>value.toLowerCase().replace(/[০-৯]/g,d=>'০১২৩৪৫৬৭৮৯'.indexOf(d)).trim();
    const units = (item,key)=>item.tracked ? bn(item[key]) : '—';

    function state(item) {
      if (!item.tracked) return 'গণনা হয়নি';
      const notes = [];
      if (item.shortage) notes.push('মজুতে ঘাটতি '+bn(item.shortage)+' পিস');
      if (item.reserved && item.available<0) notes.push('চাহিদার তুলনায় কম '+bn(-item.available)+' পিস');
      if (item.unknownCost) notes.push(bn(item.unknownCost)+' পিসের দাম অজানা');
      if (!Number.isSafeInteger(item.fifoValue)) notes.push('মূল্য যাচাই করুন');
      return notes.join(' · ');
    }
    function line(item) {
      const difference = delta(item);
      const change = difference===null ? '' : difference===0 ? '<small>অপরিবর্তিত</small>' :
        `<small class="${difference>0?'biz-negative':'biz-positive'}">${money(Math.abs(difference))} ${difference>0?'বেড়েছে':'কমেছে'}</small>`;
      return `<tr><th scope="row">${esc(item.product)}
          <small>${esc([item.variant,item.size].filter(Boolean).join(' · '))}${item.active?'':' · পুরোনো পণ্য'}</small>
          <small class="biz-negative">${state(item)}</small></th>
        <td data-label="মজুত">${units(item,'onHand')}<small>সংরক্ষিত ${units(item,'reserved')}</small></td>
        <td data-label="জানা মূল্য"><b>${showMoney(cost(item))}</b>${item.unknownCost?'<small>অসম্পূর্ণ</small>':''}</td>
        <td data-label="আগের দর">${price(item.previousPurchase)}</td>
        <td data-label="শেষ দর">${price(item.latestPurchase)}${change}</td></tr>`;
    }
    function render() {
      const query = normalize(input.value);
      const [,matches] = filters[group.value];
      rows = data.stock.filter(item=>matches(item) && normalize(title(item)+' '+item.slug).includes(query));
      rows.sort((a,b)=>group.value==='up' ? delta(b)-delta(a) : group.value==='down' ? delta(a)-delta(b) :
        (cost(b) ?? -1)-(cost(a) ?? -1));
      find('#inventoryRows').innerHTML = rows.length ? `<table aria-label="মজুত ও ক্রয়মূল্যের হিসাব">
        <thead><tr>${['পণ্য','মজুত','জানা মূল্য','আগের দর','শেষ দর'].map(t=>`<th scope="col">${t}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(line).join('')}</tbody></table>` :
        '<p class="biz-empty muted">এই তালিকায় কোনো পণ্য নেই।</p>';
      find('#inventoryTotals').textContent = `${bn(rows.length)}টি ভ্যারিয়েন্ট · জানা মূল্য ${knownTotal(rows)}`;
      save.disabled = !rows.length;
    }
    input.oninput = group.onchange = render;
    save.onclick = ()=>downloadCsv(`mahera-stock-value-${data.today}.csv`,
      ['তারিখ','পণ্য কোড','পণ্য','প্যাকেজ','সাইজ','মজুত','সংরক্ষিত','বিক্রিযোগ্য','জানা মূল্য','অজানা দামের পিস','আগের ক্রয়','আগের দর','শেষ ক্রয়','শেষ দর','দরের পরিবর্তন','যাচাই'],
      rows.map(item=>[data.today,item.slug,item.product,item.variant,item.size,
        ...['onHand','reserved','available'].map(key=>item.tracked?item[key]:''),
        cost(item),item.tracked?item.unknownCost:'',item.previousPurchase?.date,item.previousPurchase?.unitCost,
        item.latestPurchase?.date,item.latestPurchase?.unitCost,delta(item),state(item)]));
    dialog.addEventListener('close',()=>{
      dialog.remove();
      if (open.isConnected) open.focus({preventScroll:true});
    },{once:true});
    render();
    container.append(dialog);
    dialog.showModal();
  };
}
