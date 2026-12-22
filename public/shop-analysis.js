'use strict';

// Both views and their downloads use the already displayed report snapshot.
function mountShopAnalysis(root, data) {
  if (!root || !data.zones || !Array.isArray(data.variants)) return;
  const {from,to,variants,zones,products} = data;
  const find = selector=>root.querySelector(selector);
  const date = value=>dashboardDate(value,{day:'numeric',month:'short',year:'numeric'});
  const period = from===to ? date(from) : date(from)+' – '+date(to);
  const sizes = item=>item.size || 'সাইজ নেই';
  const average = row=>row.delivered ? Math.round(row.revenue / row.delivered) : null;
  const zonesByKey = {inside:'ঢাকার ভেতরে',outside:'ঢাকার বাইরে'};
  const metric = (key,title,value)=>`<div><dt>${title}</dt><dd data-metric="${key}">${value}</dd></div>`;
  const heading = (title,glyph,button,disabled,label)=>`<div class="insight-head">
    <div><h2>${icon(glyph)}${title}</h2><small>${period}</small></div>
    <button type="button" class="sa-csv" id="${button}" aria-label="${label} CSV ডাউনলোড" ${disabled?'disabled':''}>
      ${icon('install')} CSV ডাউনলোড</button></div>`;

  function zoneCard([key,name]) {
    const row = zones[key];
    const avg = average(row);
    const share = data.summary.revenue ? Math.round(1000 * row.revenue / data.summary.revenue) / 10 : null;
    return `<article data-zone="${key}">
      <div class="row between"><h3>${name}</h3>${share===null?'':`<span>বিক্রির ${bn(share)}%</span>`}</div>
      <dl class="sa-sales">${metric('revenue','মোট বিক্রি',money(row.revenue))}</dl>
      <progress aria-hidden="true" max="${data.summary.revenue || 1}" value="${row.revenue}"></progress>
      <dl class="sa-values">${metric('delivered','অর্ডার',bn(row.delivered))}
        ${metric('quantity','পিস',bn(row.quantity))}
        ${metric('fee','ডেলিভারি চার্জ',money(row.fee))}
        ${metric('average','গড় অর্ডার মূল্য',avg===null?'—':money(avg))}</dl>
    </article>`;
  }

  root.innerHTML = `<section class="insight-panel box" id="salesZones">
      ${heading('এলাকাভিত্তিক বিক্রি','steadfast','zoneCsv',!data.summary.delivered,'এলাকাভিত্তিক বিক্রির')}
      <div class="sa-zones">${Object.entries(zonesByKey).map(zoneCard).join('')}</div>
      <p class="sa-note">${data.summary.delivered ?
        'মোট বিক্রিতে ছাড় বাদ দিয়ে ক্রেতার ডেলিভারি চার্জ যোগ করা হয়েছে। গড় মূল্য নিকটতম টাকায় দেখানো হয়েছে।' :
        'এই সময়ে কোনো অর্ডার ডেলিভারি হয়নি।'}</p>
    </section>
    <section class="insight-panel box" id="salesVariants">
      ${heading('সাইজ ও প্যাকেজভিত্তিক বিক্রি','products','variantCsv',!variants.length,'সাইজ ও প্যাকেজের')}
      <div class="sa-filters">
        <label for="variantProduct">পণ্য বাছুন</label>
        <select id="variantProduct" ${variants.length?'':'disabled'}>
          <option value="">সব পণ্য</option>
          ${products.map(row=>`<option value="${esc(row.slug)}">${esc(row.product)}</option>`).join('')}
        </select>
        <button type="button" id="variantClear" disabled>সব দেখুন</button>
        <p id="variantTotals" role="status" aria-atomic="true"></p>
      </div>
      <div id="variantResults"></div>
    </section>`;

  const select = find('#variantProduct');
  const clear = find('#variantClear');
  let shown = variants;
  function renderVariants() {
    shown = select.value ? variants.filter(row=>row.slug===select.value) : variants;
    clear.disabled = !select.value;
    find('#variantCsv').disabled = !shown.length;
    const chart = new Map();
    let units = 0, value = 0;
    for (const row of shown) {
      const size = sizes(row);
      units += row.quantity;
      value += row.subtotal;
      chart.set(size,(chart.get(size) || 0)+row.quantity);
    }
    find('#variantTotals').textContent = shown.length ?
      `${bn(shown.length)}টি ধরন · ${bn(units)} পিস · পণ্যমূল্য ${money(value)}` : '';
    const bars = [...chart].sort((a,b)=>b[1]-a[1]);
    find('#variantResults').innerHTML = !shown.length ?
      '<p class="insight-empty">এই সময়ে কোনো পণ্য ডেলিভারি হয়নি।</p>' :
      `<div class="sa-breakdown">
        <div class="sa-sizes">
          <h3>কোন সাইজ কত পিস</h3>
          <ul id="sizeMix" tabindex="0" aria-label="সাইজ অনুযায়ী বিক্রি">
            ${bars.map(([size,qty])=>`<li data-size-row>
              <span>${esc(size)}</span><b>${bn(qty)} পিস</b>
              <progress aria-hidden="true" value="${qty}" max="${units}"></progress></li>`).join('')}
          </ul>
        </div>
        <div class="sa-scroll" tabindex="0" role="region" aria-label="পণ্য ও প্যাকেজের হিসাব">
          <table class="insight-table"><thead><tr><th scope="col">পণ্য ও প্যাকেজ</th><th scope="col">সাইজ</th>
            <th scope="col">পিস</th><th scope="col">পণ্যমূল্য</th></tr></thead>
          <tbody id="variantRows">${shown.map(row=>`<tr data-variant-row>
            <td><strong>${esc(row.product)}</strong><small>${esc(row.variant || '—')}</small></td>
            <td>${esc(sizes(row))}</td><td>${bn(row.quantity)}</td><td>${money(row.subtotal)}</td>
          </tr>`).join('')}</tbody></table>
        </div>
      </div>
      <p class="sa-note">পণ্যমূল্য ছাড় ও ডেলিভারি চার্জের আগে। পণ্য বাছলে শুধু এই অংশের হিসাব ও CSV বদলায়।</p>`;
  }
  select.onchange = renderVariants;
  clear.onclick = ()=>{
    select.value = '';
    renderVariants();
    select.focus({preventScroll:true});
  };
  find('#variantCsv').onclick = ()=>downloadCsv(`mahera-variants-${from}-${to}.csv`,
    ['শুরু','শেষ','পণ্য','প্যাকেজ','সাইজ','পিস','ছাড়ের আগে পণ্যমূল্য'],
    shown.map(row=>[from,to,row.product,row.variant,row.size,row.quantity,row.subtotal]));
  find('#zoneCsv').onclick = ()=>downloadCsv(`mahera-zones-${from}-${to}.csv`,
    ['শুরু','শেষ','এলাকা','অর্ডার','পিস','মোট বিক্রি','ডেলিভারি চার্জ','গড় অর্ডার মূল্য'],
    Object.entries(zonesByKey).map(([key,name])=>{
      const row = zones[key];
      return [from,to,name,row.delivered,row.quantity,row.revenue,row.fee,average(row) ?? ''];
    }));
  renderVariants();
}
