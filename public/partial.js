'use strict';

function mountPartial(root) {
  const route='admin/partial';
  const find=s=>root.querySelector(s);
  root.innerHTML=`<div class="row between">
    <div><h2>আংশিক ডেলিভারির হিসাব</h2>
    <p class="muted">ফেরত পণ্য হাতে পেলে ক্রেতার রাখা পিস ও আদায়ের টাকা মিলিয়ে নিন।</p></div>
    <button type="button" data-view="payments">কুরিয়ার পেমেন্ট ${icon('right')}</button>
  </div>
  <form class="box part-filter">
    <label class="col">অর্ডার নম্বর<input type="search" name="q" placeholder="MH-…" maxlength="100"></label>
    <label class="col">হিসাব<select name="state"><option value="">সব</option><option value="open">বাকি</option>
      <option value="done">মেলানো হয়েছে</option></select></label>
    <button class="primary" type="submit">খুঁজুন</button>
  </form>
  <p role="status" class="part-notice" tabindex="-1"></p>
  <section class="part-orders"></section>
  <div class="row between part-pages"></div>
  <details class="box part-help"><summary>বিক্রি ও মজুতে কী পরিবর্তন হবে?</summary>
    <p>অর্ডার তালিকায় আংশিক ডেলিভারি বেছে এখানে আসুন। আদায় করা টাকা থেকে ছাড় হিসাব হয়। ক্রেতার রাখা পণ্যের বিক্রি, মূল ক্রয়মূল্য ও নষ্ট পণ্যের খরচ আংশিক ডেলিভারির দিন থেকে খাতায় যোগ হবে। বাকি ভালো পিস আবার বিক্রিযোগ্য হবে।</p>
    <p>কুরিয়ার থেকে হাতে পাওয়া টাকা ও চার্জ কুরিয়ার পেমেন্টে লিখুন। পরে ক্রেতা পণ্য ফেরত দিলে রিটার্ন ও এক্সচেঞ্জ ব্যবহার করুন। ওই পেমেন্ট বা আবেদন থাকলে এখানে আর পরিবর্তন করা যাবে না। মূল অর্ডার ও কুরিয়ারের তথ্য অপরিবর্তিত থাকবে।</p>
  </details>`;
  const filters=find('.part-filter'), notice=find('.part-notice'), orders=find('.part-orders'), pages=find('.part-pages');
  let filter={q:'',state:'',page:1}, busy=false;
  function lock(value) {
    busy=value;
    root.setAttribute('aria-busy',String(value));
    for (const el of root.querySelectorAll('button,input,select')) el.disabled=value;
  }
  function message(text,bad=false) {
    notice.textContent=text;
    notice.classList.toggle('part-error',bad);
  }
  const desc=item=>[item.product,item.variant,item.size].filter(Boolean).map(esc).join(' · ');
  function card(o) {
    const settled=o.settled;
    const editable=!settled && !o.blocked;
    const input=(i,name,label,limit,value)=>`<label class="col">${label}
      <input type="number" inputmode="numeric" min="0" max="${limit}" name="${name}" required
        aria-label="${label} · ${desc(o.items[i])}" value="${value}"></label>`;
    const article=document.createElement('details');
    article.className='box part-card';
    article.innerHTML=`<summary><span><b>${esc(o.id)}</b><small>${esc(o.items[0].product)} · ${bn(o.items.reduce((a,x)=>a+x.quantity,0))} পিস</small></span>
      <span class="part-tag ${settled?'part-done':''}">${settled?'মেলানো হয়েছে':'বাকি'}</span>${icon('right')}</summary>
      <form class="part-body">
        <p>মূল বিল <b>${money(o.total)}</b> · অগ্রিম <b>${money(o.advance)}</b> · ডেলিভারি চার্জ ${money(o.fee)}</p>
        ${o.items.map((item,i)=>`<div class="part-line"><span><b>${desc(item)}</b>
            <small>${bn(item.quantity)} পিস × ${money(item.unitPrice)}</small></span>
          ${editable?input(i,'kept','ক্রেতা রেখেছেন',item.quantity,'')+input(i,'damaged','ফেরতে নষ্ট',item.quantity,0):''}
          ${settled?`<span>রেখেছেন ${bn(settled.kept[i])} · নষ্ট ${bn(settled.damaged[i])}</span>`:''}
          <small class="part-good">${settled?'স্টকে ফিরেছে '+bn(item.quantity-settled.kept[i]-settled.damaged[i])+' পিস':''}</small>
        </div>`).join('')}
        ${editable?`<div class="part-fields">
          <label class="col">ডেলিভারি চার্জ রেখেছেন (৳)<input type="number" inputmode="numeric" name="fee" min="0" max="${o.fee}" value="${o.fee}" required></label>
          <label class="col">কুরিয়ার আদায় করেছে (৳)<input type="number" inputmode="numeric" name="collected" min="0" max="${o.total-o.advance}" required></label>
        </div><small>আদায়ের ঘরে অগ্রিম বাদ দিয়ে কুরিয়ারে ক্রেতার দেওয়া টাকা লিখুন। ডেলিভারি চার্জ এই টাকার মধ্যেই থাকবে।</small>
        <output aria-live="polite" class="part-summary"></output>`:''}
        ${settled?`<div class="part-summary">মোট বিক্রি ${money(settled.total)} · চার্জ ${money(settled.fee)} · কুরিয়ারের আদায় ${money(settled.total-o.advance)}</div>`:''}
        ${o.blocked?`<p class="part-warning">${esc(o.blocked)}</p>`:`
          <label class="part-confirm"><input type="checkbox" name="confirm" required>
          ${settled?'বিক্রি সরিয়ে মূল সব পিস আবার সংরক্ষণ করতে চাই।':'ফেরত পণ্য হাতে পেয়েছি। পরিমাণ ও টাকা মিলিয়েছি।'}</label>
          <p role="alert" class="part-error"></p>
          <button type="submit" class="${settled?'remove':'primary'}">${settled?'সংশোধনের জন্য হিসাব খুলুন':'হিসাব সেভ করুন'}</button>`}
      </form>`;
    const form=article.querySelector('form'), fields=form.elements;
    const amounts=name=>[...form.querySelectorAll('[name='+name+']')].map(el=>el.valueAsNumber);
    function compute() {
      const kept=amounts('kept'), damaged=amounts('damaged');
      const collected=fields.collected.valueAsNumber, fee=fields.fee.valueAsNumber;
      let gross=0;
      form.querySelectorAll('.part-line').forEach((line,i)=>{
        const count=o.items[i].quantity-kept[i]-damaged[i];
        line.querySelector('.part-good').textContent=Number.isInteger(count) && count>=0?'স্টকে ফিরবে '+bn(count)+' পিস':'';
        line.querySelector('[name=damaged]').setCustomValidity(count<0?'পিসের সংখ্যা যাচাই করুন।':'');
        gross+=kept[i]*o.items[i].unitPrice;
      });
      const total=collected+o.advance, max=Math.min(o.total,gross+fee);
      const valid=Number.isInteger(max) && Number.isInteger(total) && total>=fee && total<=max;
      form.querySelector('output').textContent=valid?`মোট বিক্রি ${money(total)} · ছাড় ${money(gross+fee-total)}`:
        Number.isInteger(max)?'সর্বোচ্চ মোট আদায় '+money(max)+' (অগ্রিমসহ)':'প্রতিটি পণ্যের ঘরে সংখ্যা দিন। কোনো পিস না রাখলে ০ দিন।';
      return {kept,damaged,fee,collected};
    }
    if (editable) {
      compute();
      form.oninput=e=>{
        if (e.target!==fields.confirm) fields.confirm.checked=false;
        compute();
      };
    }
    form.onsubmit=async e=>{
      e.preventDefault();
      if (busy || o.blocked || !fields.confirm.checked) return;
      const error=form.querySelector('[role=alert]');
      error.textContent='';
      const body=settled?{action:'reopen'}:{action:'settle',...compute()};
      lock(true);
      try {
        await api(route,{...body,orderId:o.id,version:o.version,confirm:true});
      } catch (err) {
        error.textContent=err.message;
        return;
      } finally { lock(false); }
      if (root.isConnected) await load(filter,settled?'হিসাব আবার খোলা হয়েছে।':'হিসাব সেভ হয়েছে।');
    };
    return article;
  }

  async function load(next,done='') {
    if (busy) return;
    lock(true);
    message(done || 'অর্ডার খোঁজা হচ্ছে…');
    try {
      const report=await api(route,{action:'list',...next});
      if (!root.isConnected) return;
      filter={...next,page:report.page};
      message((done?done+' ':'')+'বাকি '+bn(report.open)+'টি · মেলানো হয়েছে '+bn(report.done)+'টি');
      orders.replaceChildren(...report.orders.map(card));
      if (!report.total) orders.innerHTML='<p class="box">এখানে কোনো আংশিক ডেলিভারি নেই।</p>';
      pages.replaceChildren();
      if (report.total>report.pageSize) {
        for (const step of [-1,1]) {
          if (report.page+step<1 || (report.page+step-1)*report.pageSize>=report.total) continue;
          const button=document.createElement('button');
          button.textContent=step===-1?'আগের পৃষ্ঠা':'পরের পৃষ্ঠা';
          button.onclick=()=>load({...filter,page:report.page+step});
          pages.append(button);
        }
      }
      if (done || next.page>1) notice.focus();
    } catch (err) {
      message((done?done+' ':'')+err.message,true);
      if (done) orders.replaceChildren();
    } finally { lock(false); }
  }
  filters.onsubmit=e=>{
    e.preventDefault();
    load({q:filters.elements.q.value.trim(),state:filters.elements.state.value,page:1});
  };
  load(filter);
}
