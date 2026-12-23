'use strict';

// The admin and public pages share the handler file, never the private inventory.
async function mountStockControl(container,data,reload) {
  const box=document.createElement('section');
  box.className='box sc-policy';
  box.innerHTML=`<div class="row between"><h2>স্বয়ংক্রিয় স্টক নিয়ন্ত্রণ</h2>
    <button type="button" id="scToggle" role="switch" aria-label="স্বয়ংক্রিয় স্টক নিয়ন্ত্রণ" aria-checked="false" disabled>লোড হচ্ছে…</button></div>
    <p>চালু করলে মজুত লেখা প্যাকেজ ও সাইজের বিক্রিযোগ্য পিস শেষ হলে নতুন অর্ডার বন্ধ হবে। নতুন অর্ডারেই পিস সংরক্ষিত হবে। বাতিল করলে আবার পাওয়া যাবে।</p>
    <small>মজুত লেখা নেই এমন পণ্য ও প্রি-অর্ডার খোলা থাকবে। পণ্য, প্যাকেজ বা সাইজের নাম বদলালে মজুত মিলিয়ে নিন।</small>
    <div role="status"></div>`;
  container.querySelector('.biz-summary').after(box);
  const btn=box.querySelector('button'),note=box.querySelector('[role=status]');
  let state;
  function show(current) {
    state=current;
    btn.disabled=false;
    btn.setAttribute('aria-checked',String(state.enabled));
    btn.textContent=state.enabled?'চালু আছে':'বন্ধ আছে';
    const entered=data.stock.filter(i=>i.managed&&i.active);
    note.textContent=`মজুত লেখা আছে ${bn(entered.length)}টি · স্টক শেষ ${bn(entered.filter(i=>i.available<=0).length)}টি`+
      (state.enabled?` · নতুন অর্ডারে সংরক্ষিত ${bn(entered.reduce((total,i)=>total+(i.pending||0),0))} পিস`:'');
  }
  try { show(await api('admin/stock-control')); }
  catch(e){ note.textContent=e.message;btn.textContent='পাওয়া যায়নি';return; }
  btn.onclick=async()=>{
    if (btn.disabled || !confirmLeave()) return;
    btn.disabled=true;
    try {
      const saved=await api('admin/stock-control',{enabled:!state.enabled,version:state.version});
      if (!box.isConnected) return;
      show(saved);
      await reload(data.from,data.to);
      if (container.isConnected) container.querySelector('#scToggle')?.focus({preventScroll:true});
    } catch(e) {btn.disabled=false;note.textContent=e.message;}
  };
}

(()=>{
  const source=document.getElementById('store');
  if (!source) return;
  const {stockLimits,site,slug}=JSON.parse(source.textContent);
  if (!stockLimits || !site.showOrder) return;
  const sold=values=>Array.isArray(values)&&values.length>0&&values.every(v=>v===0);
  const allSold=p=>p.variants.every((_,i)=>sold(stockLimits[p.slug]?.[i]));
  const product=site.products.find(p=>p.slug===slug);
  if (!product) {
    window.addEventListener('DOMContentLoaded',()=>{
      for (const p of site.products.filter(allSold)) {
        const link=document.querySelector(`.catalog .product .btn[href="/${CSS.escape(p.slug)}"]`);
        if (link) {link.textContent='স্টক শেষ · বিস্তারিত';link.classList.add('sc-empty');}
      }
    });
    return;
  }
  const limits=stockLimits[slug];
  if (!limits) return;
  let blocked=false;
  window.maheraStockBlocked=()=>blocked;
  function hint(parent,id,copy) {
    let notice=document.getElementById(id);
    if (!notice && parent) {
      notice=document.createElement('p');
      notice.id=id;notice.className='sc-availability';
      notice.setAttribute('role','status');
      parent.after(notice);
    }
    if (notice) {
      notice.hidden=!copy;
      notice.textContent=copy;
      notice.classList.toggle('sc-sold',blocked);
    }
  }
  document.addEventListener('pd-selection',event=>{
    const {variant,size,quantity}=event.detail;
    const selected=product.variants[variant];
    if (!selected) return;
    const form=document.getElementById('pd-form');
    if (!form) return;
    const amounts=limits[variant];
    const limit=sold(amounts)?0:amounts?.[selected.needsSize?product.sizes.indexOf(size):0];
    blocked=limit!=null&&quantity>limit;
    for (const el of document.querySelectorAll('[data-fit],#pd-form [name=size]')) {
      const index=el.hasAttribute('data-fit')?Number(el.dataset.fit):product.sizes.indexOf(el.value);
      el.disabled=selected.needsSize&&amounts?.[index]===0;
      (el.closest('label')||el).classList.toggle('sc-out',el.disabled);
      if (el.disabled) el.title='স্টক শেষ';
      else el.removeAttribute('title');
    }
    for (const el of document.querySelectorAll('[data-pack],#pd-form [name=variant]')) {
      const n=Number(el.dataset.pack??el.value);
      (el.closest('label')||el).classList.toggle('sc-out',sold(limits[n]));
    }
    const copy=limit===0?'স্টক শেষ। অন্য সাইজ বা প্যাকেজ বাছুন।':blocked?'পরিমাণ কমিয়ে নিন। সর্বোচ্চ '+limit.toLocaleString('bn-BD')+' পিস পাওয়া যাবে।':
      limit==null?'':limit<20?'বিক্রিযোগ্য '+limit.toLocaleString('bn-BD')+' পিস':'স্টকে আছে';
    hint(document.querySelector('.pd-choices'),'scPicker',copy);
    hint(document.querySelector('.pd-quantity'),'scOrder',copy);
    const plus=document.getElementById('pd-plus');
    if (plus && limit!=null && quantity>=limit) plus.disabled=true;
    const add=document.getElementById('pd-add-cart');
    if (add) add.disabled=blocked;
    for (const button of document.querySelectorAll('.pd-submit,a[href="#order"]')) {
      if (blocked) button.setAttribute('aria-disabled','true');
      else button.removeAttribute('aria-disabled');
    }
  });
  document.addEventListener('click',event=>{
    if (blocked && event.target.closest('.pd-submit,#pd-add-cart,a[href="#order"]')) {
      event.preventDefault();
      document.getElementById('scPicker')?.scrollIntoView({block:'center'});
    }
  },true);
  document.addEventListener('submit',event=>{
    if (blocked && event.target.id==='pd-form') event.preventDefault();
  },true);
})();
