'use strict';

function mountCoupons(container) {
  const find = selector => container.querySelector(selector);
  const labels = {active:'চালু',paused:'বন্ধ',exhausted:'সীমা শেষ',upcoming:'শুরু হয়নি',expired:'মেয়াদ শেষ'};
  const pretty = day => dashboardDate(day,{day:'numeric',month:'short',year:'numeric'});
  const amount = value => Number(value.replace(/[০-৯]/g,digit=>'০১২৩৪৫৬৭৮৯'.indexOf(digit)));
  const route = 'admin/coupons';
  let items = [], editing = null;

  function formMarkup(row) {
    const c = row || {kind:'percent',active:true};
    const number = (name,label,required=false) => `<label class="col">${label}
      <input name="${name}" type="text" inputmode="numeric" pattern="[0-9০-৯]+" maxlength="8"
        value="${c[name] || ''}" ${required?'required':'placeholder="ঐচ্ছিক"'}></label>`;
    const date = (name,label) => `<label class="col">${label}
      <input name="${name}" type="date" value="${esc(c[name])}" placeholder="YYYY-MM-DD" max="9999-12-31"></label>`;
    return `<div class="box-heading">${icon('edit')}<div><h2>${row?'কুপন সম্পাদনা':'নতুন কুপন'}</h2>
      <small>ছাড় শুধু পণ্যের দামে প্রযোজ্য।</small></div></div>
      <label class="col">কুপন কোড
        <input name="code" type="text" placeholder="EID20" maxlength="32" minlength="3" required
          autocapitalize="characters" spellcheck="false" value="${esc(c.code)}" ${row?'readonly':''}>
        <small>${row?'সেভ করা কোড বদলানো যাবে না।':'৩–৩২টি ইংরেজি অক্ষর, সংখ্যা, হাইফেন বা আন্ডারস্কোর দিন।'}</small>
      </label>
      <div class="coupon-pair">
        <label class="col">ছাড়ের ধরন<select name="kind">
          <option value="percent">শতকরা (%)</option>
          <option value="fixed" ${c.kind==='fixed'?'selected':''}>নির্দিষ্ট টাকা</option>
        </select></label>
        ${number('amount','<span id="couponUnit">ছাড়ের হার (%)</span>',true)}
        ${number('minimum','ন্যূনতম মূল্য (৳)')}
        ${number('cap','সর্বোচ্চ ছাড় (৳)')}
        ${number('maxUses','ব্যবহারসীমা')}
        <label class="check"><input type="checkbox" name="active" ${c.active?'checked':''}>চালু রাখুন</label>
        ${date('startsOn','শুরু') + date('endsOn','শেষ দিন')}
      </div>
      <small>ফাঁকা রাখলে কোনো সীমা নেই। শেষ দিনসহ ঢাকার সময় অনুযায়ী কুপন চলবে।</small>
      <p role="alert" class="error" hidden></p>
      <div class="row"><button type="submit" class="primary grow">${icon('save')} সেভ করুন</button>
        <button type="button" data-coupon-clear>${row?'বাতিল':'মুছুন'}</button></div>`;
  }

  function kindChanged() {
    const fields = find('#couponForm').elements;
    const fixed = fields.kind.value==='fixed';
    fields.cap.disabled = fixed;
    fields.cap.closest('label').hidden = fixed;
    find('#couponUnit').textContent = fixed?'ছাড়ের পরিমাণ (৳)':'ছাড়ের হার (%)';
  }

  function editor(row) {
    editing = row;
    find('#couponForm').innerHTML = formMarkup(row);
    kindChanged();
    setDirty(false);
  }

  function renderList() {
    const term = find('#couponFilter').value.trim().toUpperCase();
    const rows = items.filter(item=>item.code.includes(term));
    find('#couponCount').textContent = bn(rows.length)+'টি';
    find('#couponList').innerHTML = rows.map(item=>{
      const value = item.kind==='fixed'?money(item.amount):bn(item.amount)+'%';
      const dates = [item.startsOn && pretty(item.startsOn)+' থেকে', item.endsOn && pretty(item.endsOn)+' পর্যন্ত'];
      const rules = [item.minimum && 'ন্যূনতম '+money(item.minimum),item.cap && 'সর্বোচ্চ ছাড় '+money(item.cap)];
      return `<article class="coupon-item" data-code="${esc(item.code)}">
        <div class="row between"><h3>${esc(item.code)}</h3>
          <span class="coupon-state" data-state="${item.state}">${labels[item.state]}</span></div>
        <p><b>${value} ছাড়</b>${rules.filter(Boolean).map(rule=>' · '+rule).join('')}</p>
        <p class="muted">${dates.filter(Boolean).join(' ') || 'মেয়াদ নির্ধারিত নেই'}</p>
        <div class="row between">
          <small>ব্যবহার ${bn(item.uses)}${item.maxUses?' / '+bn(item.maxUses):''} · মোট ছাড় ${money(item.given)}</small>
          <div class="row"><button type="button" data-coupon-edit>${icon('edit')} সম্পাদনা</button>
            <button type="button" data-coupon-toggle>${item.active?'বন্ধ করুন':'চালু করুন'}</button></div>
        </div>
      </article>`;
    }).join('') || `<p class="coupon-empty">${term?'কোডটি পাওয়া যায়নি।':'এখনও কোনো কুপন তৈরি হয়নি।'}</p>`;
  }

  function render(data) {
    items = data.coupons;
    const active = items.filter(c=>c.state==='active').length;
    const total = key => items.reduce((sum,c)=>sum+c[key],0);
    container.innerHTML = `<dl class="coupon-overview box">
      <div><dt>চালু কুপন</dt><dd>${bn(active)}টি</dd></div>
      <div><dt>মোট ব্যবহার</dt><dd>${bn(total('uses'))} বার</dd></div>
      <div><dt>মোট ছাড়</dt><dd>${money(total('given'))}</dd></div>
    </dl>
    <div class="coupon-layout">
      <form id="couponForm" class="box" autocomplete="off"></form>
      <section class="box coupon-browser" aria-labelledby="couponTitle">
        <div class="row between"><h2 id="couponTitle">সব কুপন <small id="couponCount" aria-live="polite"></small></h2>
          <button type="button" data-coupon-refresh>${icon('refresh')} রিফ্রেশ</button>
        </div>
        <input id="couponFilter" type="search" placeholder="কোড দিয়ে খুঁজুন" aria-label="কোড দিয়ে খুঁজুন">
        <small>অর্ডার হলে একবার ব্যবহার গণনা হয়। পরে বাতিল হলেও সেই ব্যবহার ও ছাড়ের রেকর্ড থাকে।</small>
        <div id="couponList"></div>
      </section>
    </div>`;
    editor(null);
    renderList();
  }

  async function load(payload) {
    container.setAttribute('aria-busy','true');
    try {
      const data = await api(route,payload);
      if (!container.isConnected) return;
      const term = find('#couponFilter')?.value || '';
      render(data);
      if (payload?.action!=='save' && term) {
        find('#couponFilter').value = term;
        renderList();
      }
      if (payload) notify('কুপন সেভ হয়েছে।');
    } catch (error) {
      if (!container.isConnected) return;
      if (!find('#couponForm')) {
        container.innerHTML = `<p class="error" role="alert">${esc(error.message)}</p>
          <button type="button" data-coupon-refresh>আবার চেষ্টা করুন</button>`;
      } else if (payload?.action==='save') {
        const alert = find('[role=alert]');
        alert.textContent = error.message;
        alert.hidden = false;
        alert.scrollIntoView({block:'nearest'});
      } else notify(error.message,true);
    } finally {
      container.setAttribute('aria-busy','false');
    }
  }

  container.addEventListener('input',event=>{
    if (event.target.id==='couponFilter') return renderList();
    if (event.target.form?.id==='couponForm') setDirty(true);
  });
  container.addEventListener('change',event=>{
    if (event.target.name==='kind') kindChanged();
  });
  container.addEventListener('submit',event=>{
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    const fields = event.target.elements;
    const payload = {action:'save',code:fields.code.value.trim(),kind:fields.kind.value,
      amount:amount(fields.amount.value),minimum:amount(fields.minimum.value),maxUses:amount(fields.maxUses.value),
      cap:fields.cap.disabled?0:amount(fields.cap.value),startsOn:fields.startsOn.value,endsOn:fields.endsOn.value,
      active:fields.active.checked,version:editing?.version || 0};
    run(()=>load(payload)).then(()=>{
      if (container.isConnected && !find('[role=alert]')?.hidden) return;
      find('#couponFilter')?.focus();
    });
  });
  container.addEventListener('click',event=>{
    const button = event.target.closest('button[type=button]');
    if (!button || busy || !confirmLeave()) return;
    const code = button.closest('.coupon-item')?.dataset.code;
    const item = items.find(row=>row.code===code);
    const d = button.dataset;
    if (d.couponEdit!=null || d.couponClear!=null) {
      editor(item || null);
      const form = find('#couponForm');
      (item ? form.elements.kind : form.elements.code).focus({preventScroll:true});
      form.scrollIntoView({block:'start'});
    } else if (d.couponToggle!=null || d.couponRefresh!=null) {
      const payload = item ? {action:'toggle',code,version:item.version,active:!item.active} : undefined;
      run(()=>load(payload)).then(()=>find(item ? `[data-code="${code}"] [data-coupon-toggle]` : '[data-coupon-refresh]')?.focus());
    }
  });
  load();
}
