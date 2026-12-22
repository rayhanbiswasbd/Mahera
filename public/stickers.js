'use strict';

// Temporary, local-only print job built from the authenticated order list.
const previewStickers = (() => {
  // Standard Code 128 module widths by symbol, alternating bar and space.
  const patterns = (
    '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 '+
    '221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 '+
    '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 '+
    '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '+
    '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 '+
    '231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '+
    '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 '+
    '112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '+
    '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 '+
    '214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 '+
    '114131 311141 411131 211412 211214 211232 2331112'
  ).split(' ');

  function barcode(value) {
    if (!/^[\x20-\x7e]+$/.test(value)) throw new Error('Invalid barcode');
    // Use Code C for digit pairs and Code B for our alphanumeric invoices.
    let codes;
    if (/^\d{4,}$/.test(value)) {
      const odd = value.length%2;
      codes = odd ? [104,value.charCodeAt(0)-32,99] : [105];
      codes.push(...value.slice(odd).match(/\d\d/g).map(Number));
    } else {
      codes = [104,...Array.from(value,ch=>ch.charCodeAt(0)-32)];
    }
    const checksum = codes.reduce((sum,code,i)=>sum+code*(i||1),0)%103;
    // Our 15-character invoices have 200 modules. The 8px paper inset adds over
    // 9 more blank modules per side, leaving room for 1.75 dots per module at 203 dpi.
    const gap = value.length===15 && value.startsWith('MH-') ? 6.3 : 11;
    let x = gap, path = '';
    for (const code of [...codes,checksum,106]) {
      let ink = true;
      for (const width of patterns[code]) {
        if (ink) path += `M${x} 0h${width}v20h-${width}z`;
        x += Number(width);
        ink = !ink;
      }
    }
    return `<svg class="sl-bar" data-barcode="${esc(value)}" viewBox="0 0 ${x+gap} 20"
      preserveAspectRatio="none" role="img" aria-label="Code 128 · ${esc(value)}"><path fill="black" d="${path}"/></svg>`;
  }

  const taka = n=>(n<0?'−৳':'৳')+Math.abs(n).toLocaleString('en-US');
  const date = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Dhaka',day:'2-digit',month:'2-digit',year:'numeric'});
  const productHead = '<div class="sl-item sl-heading"><b>Product</b><b>Qty</b><b>Total</b></div>';

  // Break only long free text on continuation labels. Preserve Bengali grapheme clusters.
  function chunks(text,split,limit=100) {
    const value = text?.trim().replace(/\s+/gu,' ') || '—';
    if (!split || value.length<=limit) return [value];
    const chars = Intl.Segmenter
      ? Array.from(new Intl.Segmenter('bn',{granularity:'grapheme'}).segment(value),s=>s.segment)
      : Array.from(value);
    const result = [];
    while (chars.length) {
      let cut = Math.min(limit,chars.length);
      if (chars.length>cut) {
        const space = chars.lastIndexOf(' ',cut-1);
        if (space>limit*.6) cut = space+1;
      }
      result.push(chars.splice(0,cut).join(''));
    }
    return result;
  }

  function sections(label,text,split) {
    return chunks(text,split).map((part,i)=>
      `<div class="sl-text"><b>${label}${i?' (cont.)':''}:</b> ${esc(part)}</div>`).join('');
  }

  function layout(order,brand,host) {
    const {id,createdAt,phone,name,address,manual,shipment,total,fee} = order;
    const items = manual?.items ?? [order];
    const parcel = shipment?.consignmentId;
    const courier = !shipment ? 'Unassigned' : shipment.state==='booked' ? 'Steadfast' : 'Steadfast · Verify';
    const discount = manual?.discount ?? order.discount ?? 0;
    const advance = manual?.advance ?? order.webAdvance?.amount ?? 0;
    const subtotal = items.reduce((sum,item)=>sum+item.unitPrice*item.quantity,0);
    const row = (title,amount,cls='') => `<div class="sl-sum ${cls}"><span>${title}</span><span>${taka(amount)}</span></div>`;
    const longBrand = brand.length>50;
    const heading = `<div class="sl-head"><strong>${longBrand?'Invoice':esc(brand)}</strong>
      <div>${date.format(new Date(createdAt))}<br>${esc(id)}</div></div>`;
    const customer = `<div>Courier: <b>${courier}</b></div>
      <div class="sl-recipient"><b>Customer: ${esc(name)}</b></div>
      <div class="sl-phone"><b>Phone: ${esc(phone)}</b></div>`;
    const parcelLine = `<div class="sl-parcel"><strong>Parcel ID: ${esc(parcel || '—')}</strong>
      ${barcode(String(parcel || id))}</div>`;
    const products = split=>items.map(item=>{
      const description = [item.product,item.variant,item.size].filter(Boolean).join(' · ');
      return chunks(description,split,72).map((part,i)=>`<div class="sl-item">
        <span>${i?'(cont.) ':''}${esc(part)}</span>
        <span>${i?'':item.quantity}</span><span>${i?'':taka(item.unitPrice*item.quantity)}</span></div>`).join('');
    }).join('');
    const bill = `<div class="sl-bill"><div class="sl-heading">Calculation Details</div>
      ${row('Subtotal',subtotal)}${discount?row('Discount',-discount):''}
      ${row('Delivery Charge',fee)}${row('Total',total,'sl-total')}
      ${advance?row('Advance',-advance):''}${row('Due',orderDue(order),'sl-due')}</div>`;
    const content = split=>(longBrand ? sections('Store',brand,split) : '')+customer+
      sections('Address',address,split)+parcelLine+productHead+products(split)+bill+
      sections('Shipping Note',manual?.note,split);
    const pages = [];
    function sheet() {
      const page = document.createElement('article');
      page.className = 'shipping-sticker';
      page.dataset.invoiceId = id;
      page.innerHTML = '<div class="sl-body"></div>';
      host.append(page);
      pages.push(page);
      return page;
    }
    let page = sheet();
    let body = page.firstElementChild;
    const fits = ()=>body.getBoundingClientRect().height<=page.clientHeight-16 &&
      body.scrollWidth<=body.clientWidth+1;
    body.innerHTML = heading+content(false);
    if (fits()) return pages;
    page.classList.add('sl-compact');
    if (fits()) return pages;

    // Keep each line item and the entire COD calculation intact. Charge only once per order.
    const blocks = document.createElement('div');
    blocks.innerHTML = content(true);
    function begin() {
      page.classList.add('sl-compact');
      body = page.firstElementChild;
      body.innerHTML = (pages.length===1 ? heading : '') +
        `<div class="sl-part"><b>${esc(pages.length===1?'Order details':id)}</b><span></span></div>`;
    }
    begin();
    for (const block of Array.from(blocks.children)) {
      if (block.classList.contains('sl-heading')) continue;
      const product = block.classList.contains('sl-item');
      function add() {
        if (product && !body.querySelector('.sl-item')) body.insertAdjacentHTML('beforeend',productHead);
        body.append(block);
      }
      add();
      if (fits()) continue;
      block.remove();
      if (body.lastElementChild.classList.contains('sl-heading')) body.lastElementChild.remove();
      if (!fits()) throw new Error('Oversized sticker header');
      page = sheet();
      begin();
      add();
      if (!fits()) throw new Error('Oversized sticker block');
    }
    pages.forEach((label,i)=>{
      label.querySelector('.sl-part span').textContent = `Part ${i+1}/${pages.length}`;
    });
    return pages;
  }

  return async function previewStickers(orders,brand) {
    if (document.getElementById('stickerPreview')) return;
    const sheets = document.createElement('div');
    sheets.id = 'stickerSheets';
    sheets.setAttribute('aria-hidden','true');
    const dialog = document.createElement('dialog');
    dialog.id = 'stickerPreview';
    dialog.setAttribute('aria-labelledby','stickerTitle');
    const find = id=>dialog.querySelector('#'+id);
    const copies = Array.from({length:10},(_,i)=>`<option value="${i+1}">${bn(i+1)}</option>`).join('');
    dialog.innerHTML = `<div class="sl-controls">
      <div class="row between">
        <div><h2 id="stickerTitle">স্টিকার প্রিন্ট</h2><small>২″ × ৩″ · ${bn(orders.length)}টি অর্ডার</small></div>
        <button type="button" id="stickerClose" class="icon" aria-label="বন্ধ করুন" autofocus>×</button>
      </div>
      <div id="stickerStage">প্রিভিউ তৈরি হচ্ছে…</div>
      <div class="row between" id="stickerNav" hidden>
        <button type="button" id="stickerPrev" class="icon" aria-label="আগের স্টিকার">${icon('back')}</button>
        <span id="stickerIndex" aria-live="polite"></span>
        <button type="button" id="stickerNext" class="icon" aria-label="পরের স্টিকার">${icon('right')}</button>
      </div>
      <label class="row between">প্রতি অর্ডারে কপি<select id="stickerCopies" disabled>${copies}</select></label>
      <p id="stickerHint">প্রিন্টারে ২ × ৩ ইঞ্চি কাগজ, মার্জিন নেই এবং স্কেল ১০০% রাখুন।</p>
      <button type="button" id="stickerPrint" class="primary" disabled>${icon('print')}
        <span id="stickerCount" aria-live="polite">প্রিন্ট করুন</span></button>
    </div>`;
    const close = ()=>dialog.close();
    dialog.onclose = ()=>{
      sheets.remove();
      dialog.remove();
      window.removeEventListener('popstate',close);
      window.removeEventListener('pagehide',close);
    };
    find('stickerClose').onclick = close;
    window.addEventListener('popstate',close);
    window.addEventListener('pagehide',close);
    document.body.append(sheets,dialog);
    dialog.showModal();
    const stage = find('stickerStage');
    const select = find('stickerCopies');
    const print = find('stickerPrint');

    try {
      await document.fonts.ready;
      if (!dialog.open) return;
      const groups = orders.map(order=>layout(order,brand,sheets));
      const originals = groups.flat();
      let index = 0;
      function display(position) {
        index = position;
        stage.replaceChildren(originals[index].cloneNode(true));
        find('stickerPrev').disabled = index===0;
        find('stickerNext').disabled = index===originals.length-1;
        find('stickerIndex').textContent = `স্টিকার ${bn(index+1)} / ${bn(originals.length)}`;
      }
      function prepare() {
        const count = Number(select.value);
        const batch = document.createDocumentFragment();
        for (const group of groups) {
          for (let i=0;i<count;i++) {
            for (const page of group) batch.append(i===0 ? page : page.cloneNode(true));
          }
        }
        sheets.replaceChildren(batch);
        find('stickerCount').textContent = `${bn(originals.length*count)}টি স্টিকার প্রিন্ট করুন`;
      }
      display(0);
      prepare();
      // Only this job changes the paper size. Closing the dialog restores regular printing.
      const size = document.createElement('style');
      size.media = 'print';
      size.textContent = '@page { size: 2in 3in; margin: 0; }';
      dialog.append(size);
      find('stickerNav').hidden = originals.length===1;
      find('stickerPrev').onclick = ()=>display(index-1);
      find('stickerNext').onclick = ()=>display(index+1);
      if (originals.length>orders.length) {
        find('stickerHint').prepend('বড় অর্ডারের জন্য একাধিক অংশ আছে। একই ইনভয়েসের সব অংশ একসঙ্গে লাগান। ');
      }
      select.onchange = prepare;
      select.disabled = print.disabled = false;
      print.onclick = ()=>window.print();
    } catch {
      sheets.replaceChildren();
      stage.textContent = 'স্টিকারের পুরো তথ্য বসানো যায়নি। অর্ডারটি আলাদাভাবে দেখে সাধারণ প্রিন্ট ব্যবহার করুন।';
      stage.setAttribute('role','alert');
    }
  };
})();
