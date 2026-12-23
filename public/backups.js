'use strict';

function mountBackups(root) {
  if (!window.isSecureContext) {
    root.innerHTML='<p class="box" role="alert">ব্যাকআপের জন্য HTTPS বা লোকাল সার্ভার ব্যবহার করুন।</p>';
    return;
  }
  root.innerHTML=`<div class="row between bk-title">
    <div class="row"><span>${icon('backups')}</span><div>
      <h2>দোকানের ব্যাকআপ</h2>
      <p class="muted">এই সার্ভারে অর্ডার, ক্রেতা, স্টক, হিসাব ও দোকানের সেটিংসের কপি রাখুন।</p>
    </div></div>
    <button type="button" class="primary" id="bkCreate" disabled>${icon('add')} এখন ব্যাকআপ নিন</button>
  </div>
  <section class="bk-card bk-auto" hidden>
    <label class="check"><input type="checkbox" id="bkAuto" aria-describedby="bkPlan">দৈনিক স্বয়ংক্রিয় ব্যাকআপ</label>
    <p id="bkPlan">চালু থাকলে ঢাকা সময়ে প্রতিদিন প্রথমবার ড্যাশবোর্ড খুললে কপি তৈরি হবে। সার্ভারে দৈনিক কাজ সেট করলে ড্যাশবোর্ড বন্ধ থাকলেও কপি হবে।</p>
    <small id="bkLatest"></small>
  </section>
  <p id="bkStatus" role="status"></p>
  <section class="bk-card">
    <div class="row between"><h3>সংরক্ষিত কপি <span id="bkCount"></span></h3>
      <button type="button" id="bkReload">${icon('refresh')} রিফ্রেশ</button>
    </div>
    <small id="bkKeep"></small>
    <div id="bkCopies"></div>
  </section>
  <details class="bk-card">
    <summary>রিস্টোরের আগে যা জানা দরকার</summary>
    <p>রিস্টোর করলে বাছাই করা সময়ের পরের অর্ডার, বিক্রি, রিটার্ন ও সেটিংসের পরিবর্তন সরে যাবে। তার আগে বর্তমান অবস্থার একটি নিরাপত্তা কপি তৈরি হবে। ভুল হলে ওই কপি থেকে আবার রিস্টোর করতে পারবেন।</p>
    <p>পাসওয়ার্ড, API সংযোগ, আপলোড করা ছবি ও বাইরের কুরিয়ারের তথ্য বদলাবে না। রিস্টোরের পর কুরিয়ারের অবস্থা মিলিয়ে নিন।</p>
    <p>এই সার্ভার হারালে এখানকার কপিও হারাতে পারেন। সার্ভারের বাইরে নিরাপদে ব্যাকআপ ফাইল, ব্যাকআপ কী ও আপলোড করা ছবি আলাদাভাবে রাখুন।</p>
  </details>
  <dialog id="bkDialog" aria-labelledby="bkHeading">
    <form method="post" autocomplete="off" class="bk-card">
      <h3 id="bkHeading">এই কপি থেকে রিস্টোর করবেন?</h3>
      <b id="bkSelected"></b>
      <p>প্রথমে বর্তমান অবস্থার নিরাপত্তা কপি নেওয়া হবে। অ্যাডমিনের পাসওয়ার্ড ও API সংযোগ একই থাকবে।</p>
      <p>কুরিয়ারে পাঠানো বুকিং বহাল থাকবে। রিস্টোরের পর আবার বুকিং দেওয়ার আগে কুরিয়ারের তালিকা মিলিয়ে নিন।</p>
      <label class="bk-confirm"><input type="checkbox" name="confirm" required>আমি বুঝেছি, বাছাই করা সময়ের পরের অর্ডার ও পরিবর্তন সরে যাবে।</label>
      <label class="col">বর্তমান অ্যাডমিন পাসওয়ার্ড
        <input type="password" name="password" maxlength="128" required autocomplete="off">
      </label>
      <p id="bkWarning" role="alert"></p>
      <div class="row"><button type="button" id="bkCancel">বাতিল</button>
        <button type="submit" class="remove">রিস্টোর নিশ্চিত করুন</button></div>
    </form>
  </dialog>`;
  const q=s=>root.querySelector(s);
  const dialog=q('#bkDialog'), form=q('form'), choice=q('#bkAuto'), status=q('#bkStatus'), list=q('#bkCopies');
  const modes={daily:'স্বয়ংক্রিয়',manual:'নিজের তৈরি',safety:'নিরাপত্তা'};
  const when=iso=>new Date(iso).toLocaleString('bn-BD',{timeZone:'Asia/Dhaka',
    day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
  const title=copy=>modes[copy.kind]+' · '+when(copy.createdAt);
  const bytes=n=>n<1048576?bn(Math.ceil(n/1024))+' KB':bn(Number((n/1048576).toFixed(2)))+' MB';
  let state, selected, busy=false;
  function render(data) {
    state=data;
    q('.bk-auto').hidden=false;
    choice.checked=data.enabled;
    const latest=q('#bkLatest');
    latest.classList.toggle('bk-danger',!!data.failedAt);
    latest.textContent=data.failedAt ? 'শেষ চেষ্টা ব্যর্থ হয়েছে। ব্যাকআপ কী, ফাঁকা জায়গা ও অনুমতি দেখুন।'
      : data.lastDay ? 'শেষ স্বয়ংক্রিয় কপি · '+dashboardDate(data.lastDay,{day:'numeric',month:'long',year:'numeric'})
      : data.enabled ? 'পরের বার ড্যাশবোর্ড খুললে প্রথম কপি তৈরি হবে।' : 'স্বয়ংক্রিয় ব্যাকআপ বন্ধ আছে।';
    q('#bkCount').textContent='('+bn(data.copies.length)+')';
    q('#bkKeep').textContent=`সর্বশেষ ${bn(data.keep.daily)}টি স্বয়ংক্রিয়, ${bn(data.keep.manual)}টি নিজের তৈরি ও ${bn(data.keep.safety)}টি নিরাপত্তা কপি থাকবে। সময় ঢাকার।`;
    list.innerHTML=data.copies.map((c,i)=>`<div class="bk-item row between">
      <div><strong>${esc(when(c.createdAt))}</strong>
        <div class="row"><span class="bk-${c.kind}">${modes[c.kind]}</span><small>${bytes(c.bytes)}</small></div></div>
      <div class="row">
        <button type="button" data-bk-verify="${i}" aria-label="${esc(title(c))} যাচাই করুন">যাচাই করুন</button>
        <button type="button" data-bk-restore="${i}" aria-label="${esc(title(c))} রিস্টোর">রিস্টোর</button>
      </div>
    </div>`).join('') || '<p class="bk-empty">এখনও কোনো কপি নেই। প্রথম কপির জন্য “এখন ব্যাকআপ নিন” চাপুন।</p>';
  }
  function notify(message,error=false) {
    status.classList.toggle('bk-danger',error);
    status.textContent=message;
  }
  async function request(payload) {
    if (busy) return;
    busy=true;
    const action=payload?.action;
    const lock=value=>root.querySelectorAll('button,input').forEach(el=>el.disabled=value);
    lock(true);
    notify(!action?'ব্যাকআপ তালিকা লোড হচ্ছে…':action==='verify'?'কপি যাচাই হচ্ছে…':'কাজ চলছে…');
    if(action==='restore') q('#bkWarning').textContent='রিস্টোর চলছে…';
    try {
      const data=await api('admin/backups',payload);
      if (!root.isConnected) return;
      render(data);
      if (data.restored) {
        dialog.close();
        try { sessionStorage.setItem('mahera.restored','1'); } catch {}
        location.reload();
        return;
      }
      if (data.verified) {
        notify(`কপি যাচাই হয়েছে। এতে ${bn(data.verified.orders)}টি অর্ডার আছে।`);
      } else if (action==='schedule') notify(data.enabled?'দৈনিক ব্যাকআপ চালু হয়েছে।':'দৈনিক ব্যাকআপ বন্ধ হয়েছে।');
      else if (action==='create') notify('ব্যাকআপ তৈরি ও যাচাই হয়েছে।');
      else {
        let restored=false;
        try {
          restored=sessionStorage.getItem('mahera.restored')==='1';
          sessionStorage.removeItem('mahera.restored');
        } catch {}
        notify(restored?'রিস্টোর সম্পন্ন হয়েছে। পরিবর্তনের আগের কপি তালিকায় আছে।':'');
      }
    } catch(error) {
      if (!root.isConnected) return;
      choice.checked=!!state?.enabled;
      if (dialog.open) q('#bkWarning').textContent=error.message;
      notify(error.message,true);
    } finally {
      busy=false;
      lock(false);
      q('#bkCreate').disabled=!state;
    }
  }
  q('#bkCreate').onclick=()=>request({action:'create'});
  q('#bkReload').onclick=()=>request();
  choice.onchange=()=>request({action:'schedule',enabled:choice.checked});
  list.onclick=event=>{
    const button=event.target.closest('button');
    if (!button || busy) return;
    const {bkVerify:verify,bkRestore:restore}=button.dataset;
    selected=state.copies[Number(verify??restore)];
    if (verify!==undefined) return request({action:'verify',id:selected.id});
    q('#bkSelected').textContent=title(selected);
    q('#bkWarning').textContent='';
    form.reset();
    dialog.showModal();
  };
  dialog.oncancel=event=>{ if(busy) event.preventDefault(); };
  dialog.onclose=()=>form.reset();
  q('#bkCancel').onclick=()=>dialog.close();
  form.onsubmit=event=>{
    event.preventDefault();
    if (busy || !dialog.open || !form.elements.confirm.checked) return;
    const password=form.elements.password.value;
    form.elements.password.value='';
    request({action:'restore',id:selected.id,password,confirm:true});
  };
  request();
}
