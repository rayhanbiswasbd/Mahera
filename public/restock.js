'use strict';

// A local buying plan for this stock snapshot. An edited quantity (including
// zero) stays put when the extra stock target changes. No ledger writes.
function mountRestock(container,data) {
  const low = data.stock.filter(item=>item.low && item.tracked)
    .sort((a,b)=>Number(b.active)-Number(a.active) || a.available-b.available);
  const suggested = (item,extra)=>Math.max(0,item.threshold-item.available+extra);
  const total = low.reduce((n,item)=>n+(item.active ? suggested(item,1) : 0),0);
  const panel = document.createElement('section');
  panel.id = 'restock';
  panel.className = 'box';
  panel.innerHTML = `<div>
    <h2>${icon('purchases')}ক্রয় পরিকল্পনা</h2>
    <small>${low.length ? bn(low.length)+'টি ভ্যারিয়েন্টে কম স্টক · প্রস্তাবিত ক্রয় '+bn(total)+' পিস'
      : 'হিসাব রাখা পণ্যের স্টক কমলে এখানে কেনার তালিকা পাবেন।'}</small>
    </div><button type="button" aria-haspopup="dialog" ${low.length?'':'disabled'}>তালিকা দেখুন ${icon('right')}</button>`;
  container.querySelector('.biz-layout').before(panel);
  if (!low.length) return;

  let dialog;
  panel.querySelector('button').onclick = ()=>{
    if (!dialog) {
      dialog = buildPlan();
      container.append(dialog);
    }
    dialog.showModal();
  };

  function priceNote({latestPurchase:last,previousPurchase:before}) {
    if (!last) return '<small>আগের ক্রয়দর নেই</small>';
    const delta = before && last.unitCost - before.unitCost;
    const change = delta ? ' · '+money(Math.abs(delta))+(delta>0?' বেড়েছে':' কমেছে') : '';
    const day = dashboardDate(last.date,{day:'numeric',month:'short',year:'numeric'});
    return `<small>শেষ ক্রয় ${money(last.unitCost)} · ${day}${change}</small>`;
  }

  function buildPlan() {
    const plan = document.createElement('dialog');
    plan.className = 'biz-dialog';
    plan.id = 'restockPlan';
    plan.setAttribute('aria-labelledby','restockTitle');
    const label = item=>[item.product,item.variant,item.size].filter(Boolean).join(' · ');
    plan.innerHTML = `<div class="biz-heading">
        <h2 id="restockTitle">${icon('purchases')}ক্রয় পরিকল্পনা</h2>
        <button type="button" class="icon" aria-label="বন্ধ করুন" data-close autofocus>${icon('close')}</button>
      </div>
      <div class="restock-body">
        <div class="restock-options">
          <label>সীমার ওপরে বাড়তি পিস
            <input id="restockExtra" inputmode="numeric" value="1" autocomplete="off" required></label>
          <small>সীমা ও বাড়তি পিস থেকে বিক্রিযোগ্য স্টক বাদ দিয়ে প্রস্তাব দেখানো হয়েছে।
            শেষ ক্রয়দর বদলে আনুমানিক দাম দিতে পারেন। কিনব ঘরে ০ দিলে ওই পণ্য বাদ যাবে।</small>
        </div>
        <table aria-label="কম স্টকের পণ্য ও প্রস্তাবিত ক্রয়">
          <thead><tr><th scope="col">পণ্য</th><th scope="col">বিক্রিযোগ্য</th><th scope="col">সীমা</th>
            <th scope="col">প্রস্তাব</th><th scope="col">কিনব</th>
            <th scope="col">দর (৳/পিস)</th><th scope="col">খরচ</th></tr></thead>
          <tbody>${low.map(item=>`<tr>
            <th scope="row"><b>${esc(item.product)}</b>
              <small>${esc([item.variant,item.size].filter(Boolean).join(' · '))}</small>
              ${priceNote(item)}
              ${item.active?'':'<small class="biz-warning">পুরোনো পণ্য · চাইলে যোগ করুন</small>'}</th>
            <td data-label="বিক্রিযোগ্য" class="biz-negative">${bn(item.available)}</td>
            <td data-label="সীমা">${bn(item.threshold)}</td>
            <td data-label="প্রস্তাব" class="restock-need"></td>
            <td data-label="কিনব"><input data-restock-qty inputmode="numeric" autocomplete="off" required
              aria-label="${esc(label(item))} কত পিস কিনবেন"></td>
            <td data-label="দর (৳/পিস)"><input data-restock-price inputmode="numeric" autocomplete="off"
              placeholder="দর দিন" aria-label="${esc(label(item))} প্রতি পিসের দর"
              value="${esc(item.latestPurchase?.unitCost ?? '')}"></td>
            <td data-label="খরচ" class="restock-cost"></td>
          </tr>`).join('')}</tbody>
        </table>
        <small class="restock-note">এটি শুধু পরিকল্পনা। স্টক ও খরচ বদলাবে না। কেনার পর ক্রয় পাতায় তথ্য দিন।</small>
      </div>
      <footer>
        <div role="status" aria-live="polite">
          <strong id="restockCount"></strong>
          <span id="restockEstimate"></span>
        </div>
        <button type="button" id="restockReset">রিসেট</button>
        <button type="button" id="restockCsv">তালিকা CSV</button>
        <button type="button" id="restockBudgetCsv" class="primary">বাজেট CSV</button>
      </footer>`;

    const extra = plan.querySelector('#restockExtra');
    const save = plan.querySelector('#restockCsv');
    const budget = plan.querySelector('#restockBudgetCsv');
    const status = plan.querySelector('#restockCount');
    const estimate = plan.querySelector('#restockEstimate');
    const inputs = [...plan.querySelectorAll('[data-restock-qty]')];
    const prices = [...plan.querySelectorAll('[data-restock-price]')];
    const needs = [...plan.querySelectorAll('.restock-need')];
    const costs = [...plan.querySelectorAll('.restock-cost')];
    function number(input,min,max=Number.MAX_SAFE_INTEGER) {
      const text = input.value.trim().replace(/[০-৯]/g,d=>'০১২৩৪৫৬৭৮৯'.indexOf(d));
      const n = Number(text);
      const ok = /^\d+$/.test(text) && Number.isSafeInteger(n) && n>=min && n<=max;
      input.setAttribute('aria-invalid',String(!ok));
      return ok?n:null;
    }

    // Price validation affects only the budget. The original quantity list
    // remains usable even when no supplier quote has been entered yet.
    function update(recalculate,rows,withPrices=false) {
      const buffer = number(extra,1);
      let issue = buffer===null?'বাড়তি পিসে ১ বা বেশি পূর্ণসংখ্যা দিন।':'';
      let units = 0, count = 0, amount = 0, unpriced = 0, priceIssue = '';
      low.forEach((item,i)=>{
        const input = inputs[i];
        const price = prices[i];
        const need = buffer===null ? null : suggested(item,buffer);
        if (need!==null && !Number.isSafeInteger(need)) issue = 'বাড়তি পিসের সংখ্যা অনেক বড়।';
        if (recalculate) {
          needs[i].textContent = Number.isSafeInteger(need) ? bn(need) : '—';
          if (!input.dataset.edited && Number.isSafeInteger(need)) input.value = item.active?need:0;
        }
        const qty = number(input,0);
        if (qty===null && !issue) issue = 'কেনার পরিমাণে ০ বা বেশি পূর্ণসংখ্যা দিন।';
        const row = [item.slug,item.product,item.variant,item.size,item.available,item.threshold,need,qty];
        costs[i].textContent = '—';
        if (!qty || !price.value.trim()) price.removeAttribute('aria-invalid');
        if (!qty) return;
        count++;
        units += qty;
        if (rows && !withPrices) rows.push(row);
        if (!price.value.trim()) {
          unpriced += qty;
          return;
        }
        const rate = number(price,1,1000000);
        if (rate===null) {
          priceIssue = 'দর ১ থেকে ১০,০০,০০০ টাকার মধ্যে পূর্ণসংখ্যায় লিখুন।';
          return;
        }
        const cost = qty*rate;
        if (!Number.isSafeInteger(cost) || !Number.isSafeInteger(amount+cost)) {
          priceIssue = 'বাজেটের অঙ্ক অনেক বড়। পরিমাণ বা দর কমান।';
          return;
        }
        amount += cost;
        costs[i].textContent = money(cost);
        if (withPrices) rows.push([...row,rate,cost]);
      });
      if (!Number.isSafeInteger(units)) issue = 'কেনার পরিমাণ অনেক বড়।';
      save.disabled = !!issue || !count;
      budget.disabled = save.disabled || !!priceIssue || !!unpriced;
      status.classList.toggle('biz-negative',!!issue);
      status.textContent = issue || (count ? bn(count)+'টি ভ্যারিয়েন্ট · '+bn(units)+' পিস' : 'কোনো পণ্য বাছাই করা হয়নি।');
      estimate.classList.toggle('biz-negative',!!priceIssue);
      estimate.textContent = save.disabled ? '' : priceIssue || (unpriced ?
        (amount?'আংশিক '+money(amount)+' · ':'')+bn(unpriced)+' পিসের দর বাকি' :
        'আনুমানিক বাজেট '+money(amount));
    }

    plan.oninput = event=>{
      if (event.target.matches('[data-restock-qty]')) event.target.dataset.edited = '1';
      update(event.target===extra);
    };
    plan.querySelector('#restockReset').onclick = ()=>{
      for (const input of inputs) delete input.dataset.edited;
      for (const price of prices) price.value = price.defaultValue;
      extra.value='1';
      update(true);
    };
    const headers = ['পণ্য কোড','পণ্য','প্যাকেজ','সাইজ','বিক্রিযোগ্য','সীমা','প্রস্তাব','কিনব'];
    save.onclick = ()=>{
      const rows = [];
      update(false,rows);
      if (!save.disabled) downloadCsv('mahera-restock-'+data.today+'.csv',headers,rows);
    };
    budget.onclick = ()=>{
      const rows = [];
      update(false,rows,true);
      if (!budget.disabled) downloadCsv('mahera-restock-budget-'+data.today+'.csv',
        [...headers,'প্রতি পিসের দর','আনুমানিক খরচ'],rows);
    };
    update(true);
    return plan;
  }
}
