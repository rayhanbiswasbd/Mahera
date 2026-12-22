'use strict';

// Keep drafts and submitted request IDs local to one editor. Customer details are
// never written into browser storage. Only edited unit prices need an override.
function mountManual(container, {site, revision, onCreate, onFraud, repeatOrder}) {
  const products = new Map(site.products.filter(p=>p.active).map(p=>[p.slug,p]));
  const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), n=>n.toString(16).padStart(2,'0')).join('');
  const modes = {
    manual: ['ম্যানুয়াল','নতুন অর্ডার হিসেবে সেভ হবে।','অর্ডার তৈরি করুন'],
    approved: ['নিশ্চিত','ক্রেতার সম্মতি পাওয়া অর্ডার নিশ্চিত হিসেবে সেভ হবে।','নিশ্চিত অর্ডার তৈরি করুন'],
    preorder: ['প্রি-অর্ডার','পণ্য প্রস্তুত হলে অর্ডার তালিকা থেকে নিশ্চিত করুন।','প্রি-অর্ডার তৈরি করুন']
  };
  let mode = 'manual';
  const heading = (glyph, title) => `<h2>${icon(glyph)}${title}</h2>`;
  const required = '<span class="mo-required" aria-hidden="true">*</span>';
  const optional = '<small>ঐচ্ছিক</small>';
  const amount = (name,title,value=0) => `<label class="col">${title}
    <input type="number" name="${name}" required value="${value}" min="0" ${name==='fee'?'max="10000"':''} step="1" inputmode="numeric"></label>`;

  container.innerHTML = `<form id="manualForm" autocomplete="off">
    <div class="mo-modes box">
      <div role="group" aria-label="অর্ডারের ধরন">${Object.entries(modes).map(([key,[label]])=>
        `<button type="button" data-mode="${key}" aria-pressed="${key===mode}">${label}</button>`).join('')}</div>
      <small id="manualModeHint" role="status">${modes[mode][1]}</small>
    </div>
    <div class="mo-layout">
      <div class="mo-main">
        <section class="box mo-customer">
          <div class="mo-head">
            <div>${heading('user','ক্রেতা ও ডেলিভারি')}<p id="manualPhoneHint">সঠিক নম্বর দিলে আগের অর্ডার দেখাবে। ফ্রড চেক চালু থাকলে নম্বরটি স্বয়ংক্রিয়ভাবে যাচাই সেবায় যাবে।</p></div>
            <button type="button" id="manualFraud" disabled>${icon('search')} ফ্রড চেক</button>
          </div>
          <div class="mo-fields">
            <label class="col"><span>মোবাইল নম্বর ${required}</span>
              <input type="tel" name="phone" inputmode="tel" aria-describedby="manualPhoneHint" placeholder="01XXXXXXXXX" required maxlength="20"></label>
            <label class="col"><span>ক্রেতার নাম ${required}</span>
              <input name="name" placeholder="পুরো নাম" required minlength="2" maxlength="100"></label>
            <label class="col"><span>ইমেইল ${optional}</span>
              <input name="email" type="email" placeholder="name@example.com" maxlength="254"></label>
            <div id="manualHistory" role="status"></div>
            <div id="manualReport" aria-live="polite"></div>
            <label class="col mo-address"><span>ঠিকানা ${required}</span>
              <textarea name="address" required minlength="6" maxlength="490" aria-describedby="manualAddressHint" placeholder="বাড়ি, রাস্তা, এলাকা, থানা ও জেলা"></textarea>
              <small class="error" id="manualAddressHint" hidden></small></label>
            <label class="col mo-address"><span>ডেলিভারি নোট ${optional}</span>
              <textarea name="note" maxlength="480" placeholder="কুরিয়ারের জন্য নির্দেশনা"></textarea></label>
            <div class="mo-pair">
              <label class="col"><span>ডেলিভারি এলাকা ${required}</span>
                <select name="zone" required><option value="inside">ঢাকার ভেতরে</option><option value="outside">ঢাকার বাইরে</option></select></label>
              <label class="col">অর্ডারের উৎস
                <select name="source"><option value="">বেছে নিন</option><option>Facebook</option><option>WhatsApp</option>
                  <option>Instagram</option><option>ফোন</option><option>দোকান</option><option>অন্যান্য</option></select></label>
            </div>
            <label class="col">পেমেন্ট পদ্ধতি
              <select name="payment"><option>ক্যাশ অন ডেলিভারি</option><option>বিকাশ</option><option>নগদ</option>
                <option>ব্যাংক ট্রান্সফার</option><option>ক্যাশ</option></select></label>
            <label class="col">গুদাম বা শাখা<input name="branch" maxlength="120" placeholder="শাখার নাম"></label>
            <label class="col">লেনদেনের আইডি<input name="transactionId" maxlength="120" placeholder="TrxID"></label>
          </div>
        </section>
        <div class="mo-products">
          <section class="box">
            <div class="mo-head">${heading('products','পণ্য বাছাই')}<small id="manualFound"></small></div>
            <div class="mo-search">${icon('search')}<input type="search" id="manualSearch" placeholder="পণ্যের নাম লিখুন" aria-label="পণ্য খুঁজুন"></div>
            <div id="manualCatalog"></div>
          </section>
          <section class="box">
            <div class="mo-head">${heading('checkout','নির্বাচিত পণ্য')}<small id="manualCount"></small></div>
            <div id="manualLines"></div>
            <div id="manualEmpty">${icon('orders')}<p>তালিকা থেকে পণ্য বেছে নিন।</p></div>
          </section>
        </div>
      </div>
      <div class="mo-bill">
        <section class="box">
          <div class="mo-head">${heading('wallet','টাকার হিসাব')}</div>
          <div class="mo-costs">
            ${amount('discount','ছাড় (৳)')}${amount('fee','ডেলিভারি চার্জ (৳)',site.insideFee)}${amount('advance','অগ্রিম (৳)')}
          </div>
        </section>
        <section class="box mo-summary">
          <div class="mo-head">${heading('detail','অর্ডার সারাংশ')}</div>
          <dl>
            <div><dt>পণ্যের মূল্য</dt><dd id="manualSubtotal"></dd></div>
            <div><dt>ছাড়</dt><dd id="manualDiscount"></dd></div>
            <div><dt>ডেলিভারি চার্জ</dt><dd id="manualFee"></dd></div>
            <div class="mo-grand"><dt>সর্বমোট</dt><dd id="manualTotal"></dd></div>
            <div><dt>অগ্রিম</dt><dd id="manualAdvance"></dd></div>
            <div class="mo-due" aria-live="polite"><dt>বাকি টাকা</dt><dd id="manualDue"></dd></div>
          </dl>
          <p id="manualWarning" class="error" role="alert" hidden></p>
          <button type="submit" class="primary">${icon('save')} <span>${modes[mode][2]}</span></button>
          <small>Steadfast বুকিং অর্ডার তালিকা থেকে করতে হবে।</small>
        </section>
      </div>
    </div>
  </form>`;

  const form = container.querySelector('#manualForm');
  const find = selector => form.querySelector(selector);
  const field = name => form.elements.namedItem(name);
  const lines = find('#manualLines');
  const search = find('#manualSearch');
  const catalog = find('#manualCatalog');
  const history = find('#manualHistory');
  const fraud = find('#manualFraud');
  const phone = field('phone');
  const submit = find('button[type=submit]');
  const phoneNumber = () => phone.value.replace(/[০-৯]/g, d=>'০১২৩৪৫৬৭৮৯'.indexOf(d))
    .replace(/[\s()-]/g,'').replace(/^\+?880/,'0');
  let timer, fraudTimer, latest, lastNumber;
  let lookup = 0;

  function lookupCustomer(autoFraud = true) {
    const number = phoneNumber();
    const valid = /^01[3-9]\d{8}$/.test(number);
    phone.setCustomValidity(valid || !phone.value ? '' : 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।');
    // Formatting-only edits keep the existing result and any pending request.
    if (number === lastNumber) return;
    lastNumber = number;
    const token = ++lookup;
    clearTimeout(timer);
    clearTimeout(fraudTimer);
    latest = null;
    history.replaceChildren();
    // Detach any in-flight courier result, even if the same number is entered again.
    const report = find('#manualReport');
    report.replaceWith(report.cloneNode(false));
    fraud.disabled = !valid;
    if (!valid) return;
    if (autoFraud) fraudTimer = setTimeout(()=>checkFraud(number),750);
    timer = setTimeout(async ()=>{
      if (!form.isConnected) return;
      history.textContent = 'আগের অর্ডার খোঁজা হচ্ছে…';
      try {
        const data = await api('admin/customers',{phone:number});
        if (token !== lookup || !form.isConnected) return;
        latest = data.latest;
        history.textContent = data.total
          ? `আগের অর্ডার ${bn(data.total)}টি · ডেলিভারি ${bn(data.delivered)} · বাতিল ${bn(data.cancelled)}`
          : 'এই নম্বরে আগে কোনো অর্ডার নেই।';
        if (data.blacklisted) history.insertAdjacentHTML('afterbegin',
          '<strong class="customer-blocked" role="alert">ব্ল্যাকলিস্টে আছে · কুরিয়ার বুকিং বন্ধ</strong>');
        if (latest) history.insertAdjacentHTML('beforeend',
          '<button type="button" data-reuse>আগের নাম ও ঠিকানা নিন</button>');
      } catch (error) {
        if (token === lookup) history.textContent = error.message;
      }
    },350);
  }

  async function checkFraud(number) {
    if (!form.isConnected || fraud.disabled || number !== phoneNumber()) return;
    clearTimeout(fraudTimer);
    const report = find('#manualReport');
    fraud.disabled = true;
    report.textContent = 'ফ্রড চেক হচ্ছে…';
    try {
      // Check availability locally before sending a phone number for verification.
      const {available} = await api('admin/fraud-key',undefined,true);
      if (!report.isConnected || number !== phoneNumber()) return;
      if (!available) {
        report.textContent = 'ফ্রড চেক চালু করতে কুরিয়ার ও রিটার্ন → ফ্রড চেক থেকে API কী সেভ করুন।';
        return;
      }
      await onFraud(number,report,{compact:true,background:true});
    } catch (error) {
      if (report.isConnected) report.textContent = error.message;
    } finally {
      if (report.isConnected) fraud.disabled = false;
    }
  }
  fraud.addEventListener('click',()=>checkFraud(phoneNumber()));

  function renderCatalog() {
    const key = search.value.toLowerCase().trim();
    const results = [...products.values()].filter(p=>[p.name,p.english,p.slug].join(' ').toLowerCase().includes(key));
    find('#manualFound').textContent = bn(results.length)+'টি';
    catalog.innerHTML = results.map(p=>{
      const from = Math.min(...p.variants.map(v=>v.price));
      return `<button type="button" data-pick="${esc(p.slug)}" aria-label="${esc(p.name)} যোগ করুন">
        <span class="thumb">${preview(p.cover)}</span>
        <span><b>${esc(p.name)}</b><small>${money(from)}${p.variants.length>1?' থেকে':''}</small></span>
        ${icon('add')}</button>`;
    }).join('') || '<p class="muted">কোনো পণ্য পাওয়া যায়নি।</p>';
    catalog.scrollTop = 0;
  }

  function sizeInput(product, variant) {
    return variant.needsSize ? `<label class="col">সাইজ<select data-size required>
      <option value="">বাছাই</option>${product.sizes.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('')}
      </select></label>` : '';
  }

  let lineNumber = 0;
  const maxPrice = 1000000;
  const priceError = 'প্রতি পিসের দাম ১ থেকে ১০,০০,০০০ টাকার মধ্যে পূর্ণসংখ্যায় দিন।';
  function readPrice(input) {
    const text = input.value.trim().replace(/[০-৯]/g,d=>'০১২৩৪৫৬৭৮৯'.indexOf(d));
    const price = Number(text);
    return /^\d+$/.test(text) && price>=1 && price<=maxPrice ? price : null;
  }

  function updatePrice(row,original) {
    const input = row.querySelector('[data-price]');
    const price = readPrice(input);
    const invalid = price===null;
    input.setCustomValidity(invalid ? priceError : '');
    input.setAttribute('aria-invalid',String(invalid));
    row.querySelector('[data-price-step="-1"]').disabled = invalid || price===1;
    row.querySelector('[data-price-step="1"]').disabled = invalid || price===maxPrice;
    const info = row.querySelector('.mo-price-info');
    info.hidden = price===original;
    info.classList.toggle('error',invalid);
    info.querySelector('span').textContent = info.hidden ? '' : invalid ? priceError :
      `প্রতি পিসে ${money(Math.abs(price-original))} ${price<original?'কম':'বেশি'}`;
    info.querySelector('button').textContent = `মূল দামে ফিরুন (${money(original)})`;
    return price;
  }

  function addLine(product, selection = null) {
    if (lines.childElementCount >= 30) return notify('এক অর্ডারে সর্বোচ্চ ৩০টি পণ্যের সারি রাখা যাবে।', true);
    const index = selection?.index ?? 0;
    const priceId = 'manualPrice'+(++lineNumber);
    const variants = product.variants.map((v,i)=>`<option value="${i}">${esc(v.name)} · ${money(v.price)}</option>`);
    lines.insertAdjacentHTML('beforeend',`<div data-line="${esc(product.slug)}">
      <div class="mo-line-head"><b>${esc(product.name)}</b><strong></strong>
        <button class="remove icon" type="button" data-drop aria-label="${esc(product.name)} বাদ দিন">${icon('remove')}</button>
      </div>
      <div class="mo-line-inputs">
        <label class="col">প্যাকেজ<select data-variant>${variants.join('')}</select></label>
        <div class="mo-size">${sizeInput(product,product.variants[index])}</div>
        <label class="col mo-quantity">পরিমাণ<input type="number" inputmode="numeric" data-qty min="1" max="20" value="1" required></label>
        <div class="col mo-price">
          <label for="${priceId}">প্রতি পিসের দাম (৳)</label>
          <div class="mo-stepper">
            <button type="button" data-price-step="-1" aria-label="${esc(product.name)} ১ টাকা কমান">−</button>
            <input id="${priceId}" type="text" inputmode="numeric" data-price required
              aria-describedby="${priceId}Hint" value="${product.variants[index].price}">
            <button type="button" data-price-step="1" aria-label="${esc(product.name)} ১ টাকা বাড়ান">+</button>
          </div>
        </div>
      </div>
      <div class="mo-price-info" hidden>
        <span id="${priceId}Hint"></span>
        <button type="button" data-price-reset></button>
      </div>
    </div>`);
    const row = lines.lastElementChild;
    const variant = row.querySelector('[data-variant]');
    const size = row.querySelector('[data-size]');
    if (selection) {
      variant.value = index;
      if (size) size.value = selection.size;
      row.querySelector('[data-qty]').value = selection.quantity;
      return;
    }
    (size || variant).focus();
    setDirty(true);
    calculate();
  }

  // Web checkout accepts a slightly longer address. Keep all of it for review.
  function checkAddress() {
    const address = field('address');
    const tooLong = [...address.value].length > address.maxLength;
    address.setCustomValidity(tooLong ? 'ঠিকানা '+bn(address.maxLength)+' অক্ষরের মধ্যে লিখুন।' : '');
    const hint = find('#manualAddressHint');
    hint.textContent = tooLong ? address.validationMessage : '';
    hint.hidden = !tooLong;
  }

  function prefill(order) {
    for (const key of ['name','phone','address','zone']) field(key).value = order[key];
    checkAddress();
    field('fee').value = order.zone==='inside' ? site.insideFee : site.outsideFee;

    const skipped = [];
    for (const item of order.manual?.items ?? [order]) {
      // A historic variant index may now point to a different package.
      const product = products.get(item.slug);
      const matches = product?.variants.filter(v=>v.name===item.variant) || [];
      const variant = matches.length===1 ? matches[0] : null;
      const {size,quantity} = item;
      let reason;
      if (!product) reason = 'পণ্যটি এখন বিক্রির জন্য নেই';
      else if (!variant) reason = 'প্যাকেজ মেলেনি';
      else if (variant.needsSize ? !product.sizes.includes(size) : size!=='') reason = 'সাইজ মেলেনি';
      else if (!Number.isInteger(quantity) || quantity<1 || quantity>20) reason = 'পরিমাণ যাচাই করুন';
      if (reason) {
        const title = [item.product,item.variant,size].filter(Boolean).join(' · ');
        skipped.push(`<li>${esc(title)} × ${bn(quantity)} — ${reason}</li>`);
      } else {
        addLine(product,{index:product.variants.indexOf(variant),size,quantity});
      }
    }
    form.insertAdjacentHTML('afterbegin',`<section class="box mo-repeat" aria-labelledby="repeatTitle">
      <h2 id="repeatTitle">${icon('orders')} আগের অর্ডার থেকে নতুন খসড়া</h2>
      <p>বর্তমান দাম ও ডেলিভারি চার্জ প্রযোজ্য। আগের ছাড় ও অগ্রিম যোগ হয়নি।</p>
      ${skipped.length ? `<div class="mo-skipped">
        <strong>এই পণ্যগুলো যোগ হয়নি</strong>
        <ul>${skipped.join('')}</ul>
        <label><input type="checkbox" required> বাদ পড়া পণ্য যাচাই করেছি</label>
      </div>` : ''}
    </section>`);
    find('#manualPhoneHint').textContent = 'এই নম্বর যাচাই করতে ফ্রড চেক চাপুন। সেবা চালু থাকলে নতুন নম্বর স্বয়ংক্রিয়ভাবে যাচাই হবে।';
    lookupCustomer(false);
    setDirty(true);
  }

  function calculate() {
    const grouped = new Map();
    let subtotal = 0, quantity = 0, duplicate = false, priceConflict = false, invalidPrice = false;
    for (const row of lines.children) {
      const slug = row.dataset.line;
      const variant = Number(row.querySelector('[data-variant]').value);
      const size = row.querySelector('[data-size]')?.value || '';
      const count = Number(row.querySelector('[data-qty]').value);
      const original = products.get(slug).variants[variant].price;
      const price = updatePrice(row,original);
      const value = price===null ? null : price*count;
      row.querySelector('strong').textContent = value===null ? '—' : money(value);
      if (value===null) invalidPrice = true;
      else subtotal += value;
      quantity += count;
      const key = JSON.stringify([slug,variant,size]);
      if (!grouped.has(key)) {
        const item = {slug,variant,size,quantity:0};
        if (price!==null && price!==original) item.priceOverride = price;
        grouped.set(key,item);
      }
      const line = grouped.get(key);
      line.quantity += count;
      if (size || !row.querySelector('[data-size]')) {
        if (line.quantity>20) duplicate = true;
        if ((line.priceOverride ?? original)!==price) priceConflict = true;
      }
    }
    const discount = Number(field('discount').value);
    const fee = Number(field('fee').value);
    const advance = Number(field('advance').value);
    const total = subtotal + fee - discount;
    const due = total - advance;
    find('#manualEmpty').hidden = !!grouped.size;
    find('#manualCount').textContent = bn(quantity)+'টি';
    find('#manualSubtotal').textContent = invalidPrice ? '—' : money(subtotal);
    find('#manualDiscount').textContent = '− '+money(discount);
    find('#manualFee').textContent = money(fee);
    find('#manualTotal').textContent = invalidPrice ? '—' : money(total);
    find('#manualAdvance').textContent = '− '+money(advance);
    find('#manualDue').textContent = invalidPrice ? '—' : money(due);
    const warning = find('#manualWarning');
    warning.textContent = invalidPrice ? priceError
      : priceConflict ? 'একই পণ্য, প্যাকেজ ও সাইজের জন্য একই দাম দিন।'
      : duplicate ? 'একই প্যাকেজ ও সাইজে সর্বোচ্চ ২০টি নেওয়া যাবে।'
      : discount>subtotal ? 'ছাড় পণ্যের মূল্যের বেশি হতে পারে না।'
      : advance>total ? 'অগ্রিম সর্বমোট টাকার বেশি হতে পারে না।' : '';
    warning.hidden = !warning.textContent;
    submit.disabled = !grouped.size || !warning.hidden;
    return {items:[...grouped.values()],discount,fee,advance};
  }

  form.addEventListener('click', event=>{
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    if (data.mode) {
      mode = data.mode;
      form.querySelectorAll('[data-mode]').forEach(el=>el.setAttribute('aria-pressed',String(el===button)));
      find('#manualModeHint').textContent = modes[mode][1];
      submit.querySelector('span').textContent = modes[mode][2];
      setDirty(true);
    } else if (data.reuse != null && latest) {
      field('name').value = latest.name;
      field('address').value = latest.address;
      checkAddress();
      field('name').focus();
      setDirty(true);
    } else if (data.pick) {
      addLine(products.get(data.pick));
    } else if (data.priceStep || data.priceReset != null) {
      const row = button.closest('[data-line]');
      const input = row.querySelector('[data-price]');
      if (data.priceReset != null) {
        input.value = input.defaultValue;
        input.focus();
      } else {
        const current = readPrice(input);
        if (current===null) return;
        input.value = current + Number(data.priceStep);
      }
      setDirty(true);
      calculate();
    } else if (data.drop != null) {
      const row = button.closest('[data-line]');
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      (next?.querySelector('[data-variant]') || search).focus();
      setDirty(true);
      calculate();
    }
  });

  form.addEventListener('input',event=>{
    const input = event.target;
    if (input === search) return renderCatalog();
    setDirty(true);
    if (input === phone) return lookupCustomer();
    if (input.name === 'address') return checkAddress();
    if (input.name === 'zone') field('fee').value = input.value==='inside' ? site.insideFee : site.outsideFee;
    if (input.hasAttribute('data-variant')) {
      const row = input.closest('[data-line]');
      const product = products.get(row.dataset.line);
      const variant = product.variants[input.value];
      row.querySelector('.mo-size').innerHTML = sizeInput(product,variant);
      const price = row.querySelector('[data-price]');
      price.defaultValue = variant.price;
      price.value = price.defaultValue;
    }
    if (input.hasAttribute('data-price') || input.type==='number' || input.tagName==='SELECT') calculate();
  });
  search.addEventListener('keydown',event=>{
    if (event.key==='Enter') {
      event.preventDefault();
      catalog.querySelector('[data-pick]')?.click();
    }
  });

  let submitting = false;
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (submitting) return;
    const bill = calculate();
    if (submit.disabled || !form.reportValidity()) return;
    const values = Object.fromEntries(new FormData(form));
    submitting = true;
    submit.disabled = true;
    try {
      await onCreate({...values,...bill,requestId,revision,mode,phone:phoneNumber()});
    } catch (error) {
      notify(error.message,true);
    } finally {
      submitting = false;
      if (form.isConnected) calculate();
    }
  });

  renderCatalog();
  if (repeatOrder) prefill(repeatOrder);
  calculate();
}
