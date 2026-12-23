'use strict';

function mountMetaPixel(root) {
  if (!window.isSecureContext) {
    root.innerHTML='<p class="box" role="alert">Meta Pixel সেটিংস খুলতে HTTPS বা লোকাল সার্ভার ব্যবহার করুন।</p>';
    return;
  }
  const manager='https://business.facebook.com/events_manager2/';
  root.innerHTML=`<div class="row between mp-heading">
      <div class="row"><span class="mp-mark">${icon('metaPixel')}</span>
        <div><h2>ওয়েবসাইটের ইভেন্ট ট্র্যাকিং</h2>
        <p class="muted">ক্রেতার সম্মতিতে পণ্য দেখা থেকে অর্ডার পর্যন্ত ইভেন্ট মাপুন।</p></div>
      </div>
      <a class="btn" href="${manager}" target="_blank" rel="noreferrer">Events Manager ${icon('newTab')}</a>
    </div>
    <form class="mp-card" method="post" autocomplete="off" aria-labelledby="mpTitle" hidden>
      <div class="row between"><h3 id="mpTitle">Meta Pixel ও Conversions API</h3><span id="mpMode"></span></div>
      <div class="mp-fields">
        <label class="col">Pixel / Dataset ID
          <input name="pixelId" inputmode="numeric" dir="ltr" autocomplete="off" spellcheck="false" required
            placeholder="যেমন 123456789012345" aria-describedby="mpIdHint">
          <small id="mpIdHint">Events Manager থেকে ডেটা সোর্সের নম্বর দিন।</small>
        </label>
        <label class="col">Conversions API Access Token (ঐচ্ছিক)
          <input name="accessToken" type="password" dir="ltr" autocomplete="new-password" autocapitalize="none"
            spellcheck="false" placeholder="Meta থেকে নেওয়া টোকেন" aria-describedby="mpHint">
          <small id="mpHint"></small>
        </label>
      </div>
      <label class="mp-clear" hidden><input type="checkbox" name="removeToken">সেভ করা টোকেন মুছে ফেলুন</label>
      <div class="mp-switch">
        <label class="check"><input type="checkbox" name="enabled" aria-describedby="mpConsent">Pixel ট্র্যাকিং চালু করুন</label>
        <small id="mpConsent">ব্রাউজিংয়ের জন্য এই ট্যাবে এবং Purchase-এর জন্য প্রতি অর্ডারে আলাদা সম্মতি লাগবে। সম্মতি ছাড়াও অর্ডার করা যাবে।</small>
      </div>
      <div class="row between mp-footer">
        <small>সেভ করলে সেটিংস সংরক্ষিত হবে। Meta-তে কোনো পরীক্ষামূলক ইভেন্ট যাবে না।</small>
        <div class="row">
          <button type="button" class="remove" id="mpDisconnect" hidden>সংযোগ সরান</button>
          <button type="submit" class="primary">${icon('save')} সেটিংস সেভ করুন</button>
        </div>
      </div>
    </form>
    <div class="mp-status" role="status" aria-atomic="true"></div>
    <section class="mp-card mp-history" aria-labelledby="mpResults">
      <div class="row between"><h3 id="mpResults">সার্ভার থেকে পাঠানো ইভেন্ট</h3>
        <button type="button" id="mpRefresh">${icon('refresh')} রিফ্রেশ</button>
      </div>
      <dl class="mp-report" hidden>
        <div><dt>Meta গ্রহণ করেছে</dt><dd id="mpAccepted"></dd></div>
        <div><dt>পাঠানো যায়নি</dt><dd id="mpFailed"></dd></div>
        <div><dt>শেষ চেষ্টা <span id="mpTime"></span></dt><dd id="mpLast"></dd></div>
      </dl>
      <small>এখানে শুধু Conversions API-এর ফল দেখা যায়। ব্রাউজারের Pixel ইভেন্ট দেখতে Events Manager খুলুন। বিজ্ঞাপন থেকে কত বিক্রি হয়েছে তা Facebook Ads রিপোর্টে দেখুন।</small>
    </section>
    <details class="mp-card">
      <summary>Pixel ID ও Conversions API টোকেন কোথায় পাব?</summary>
      <ol>
        <li><a href="${manager}" target="_blank" rel="noreferrer">Meta Events Manager</a> খুলে <b>Data sources</b> থেকে দোকানের ওয়েবসাইটের Pixel বা Dataset বেছে নিন।</li>
        <li><b>Settings</b> থেকে <b>Dataset ID</b> বা <b>Pixel ID</b> কপি করে প্রথম ঘরে দিন। Ad Account ID এখানে ব্যবহার করবেন না।</li>
        <li>সার্ভার থেকেও পাঠাতে একই ডেটা সোর্সের <b>Settings → Conversions API → Set up manually → Generate access token</b> বেছে নিন। টোকেন কপি করে শুধু উপরের টোকেন ঘরে দিন। Facebook Ads-এর <b>ads_read</b> টোকেন আলাদা।</li>
        <li><b>Pixel ট্র্যাকিং চালু করুন</b> বেছে সেটিংস সেভ করুন। ব্রাউজার ও সার্ভার একই অর্ডারের জন্য একই ইভেন্ট আইডি পাঠায়, যাতে Meta একবার গণনা করতে পারে।</li>
      </ol>
      <p>Pixel হোমপেজ, কালেকশন ও পণ্যে PageView, পণ্যে ViewContent, খোঁজে Search, কার্টে AddToCart, পছন্দে AddToWishlist, অর্ডার শুরুতে InitiateCheckout এবং দোকানের WhatsApp বা ফোন লিংকে Contact মাপে।</p>
      <p>Purchase শুধু সফল ওয়েব অর্ডারের রসিদে যায়। টোকেন থাকলে একই Purchase সার্ভার থেকেও যায়। ক্যাশ অন ডেলিভারিতে আলাদা পেমেন্ট তথ্য নেওয়া হয় না বলে AddPaymentInfo যায় না।</p>
    </details>`;
  const find=selector=>root.querySelector(selector);
  const form=find('form'), status=find('.mp-status'), disconnect=find('#mpDisconnect'), refresh=find('#mpRefresh');
  const {pixelId,accessToken,enabled,removeToken}=form.elements;
  let saved=null, pending=false;
  function message(text,error=false) {
    status.setAttribute('role',error?'alert':'status');
    status.classList.toggle('mp-error',error);
    status.textContent=text;
  }
  function tokenHint() {
    const changed=saved.pixelId!==pixelId.value.trim();
    const keep=saved.hasToken && !changed;
    if (!keep) removeToken.checked=false;
    find('.mp-clear').hidden=!keep;
    if (removeToken.checked) accessToken.value='';
    accessToken.disabled=pending || removeToken.checked;
    find('#mpHint').textContent=removeToken.checked ? 'সেভ করলে সার্ভার থেকে পাঠানো বন্ধ হবে।'
      : keep ? 'টোকেন সেভ আছে। আগেরটি রাখতে ঘর খালি রাখুন।'
      : saved.hasToken ? 'ID বদলালে আগের টোকেন মুছে যাবে। নতুন ID-এর টোকেন দিন।'
      : 'শুধু ব্রাউজারের Pixel চালাতে এই ঘর খালি রাখুন।';
  }
  function render(data,reset) {
    saved=data;
    if (reset) {
      pixelId.value=data.pixelId;
      enabled.checked=data.enabled;
      accessToken.value='';
      removeToken.checked=false;
    }
    form.hidden=false;
    disconnect.hidden=!data.pixelId;
    const mode=find('#mpMode');
    mode.classList.toggle('mp-live',data.enabled);
    mode.textContent=data.enabled ? (data.hasToken ? 'চালু · Pixel + API' : 'চালু · শুধু Pixel') : 'বন্ধ';
    find('.mp-report').hidden=false;
    find('#mpAccepted').textContent=bn(data.accepted);
    find('#mpFailed').textContent=bn(data.failed);
    find('#mpTime').textContent=data.lastAt ? '· '+new Date(data.lastAt).toLocaleString('bn-BD',{
      timeZone:'Asia/Dhaka',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'
    })+' (ঢাকা)' : '';
    const outcomes={
      accepted:'Meta ইভেন্ট গ্রহণ করেছে।',
      token:'টোকেন ও ডেটা সোর্সের অনুমতি পরীক্ষা করুন।',
      rejected:'Meta ইভেন্ট গ্রহণ করেনি। ID ও সেটিংস দেখুন।',
      retry:'সার্ভার থেকে পাঠানো যায়নি। সংযোগ ও অনুরোধের সীমা দেখুন।',
      key:'সার্ভারে টোকেন পড়া যায়নি। কী পরীক্ষা করুন।'
    };
    find('#mpLast').textContent=outcomes[data.lastStatus] || (data.hasToken ? 'এখনও পাঠানো হয়নি।' : 'টোকেন যুক্ত নেই।');
  }
  async function request(payload) {
    if (pending) return;
    pending=true;
    const lock=value=>root.querySelectorAll('button,input').forEach(el=>el.disabled=value);
    lock(true);
    message(payload?'পরিবর্তন সেভ হচ্ছে…':'সেটিংস লোড হচ্ছে…');
    try {
      const data=await api('admin/meta-pixel',payload);
      if (!root.isConnected) return;
      const first=!saved;
      // A routine status refresh must not discard a token or ID the owner is typing.
      render(data,first || !!payload || saved.version!==data.version);
      message(first ? '' : payload?.action==='disconnect' ? 'সংযোগ সরানো হয়েছে।'
        : payload ? 'সেটিংস সেভ হয়েছে।' : 'তথ্য আপডেট হয়েছে।');
    } catch (error) {
      if (root.isConnected) message(error.message,true);
    } finally {
      pending=false;
      lock(false);
      if (saved) tokenHint();
    }
  }
  pixelId.oninput=removeToken.onchange=tokenHint;
  form.onsubmit=event=>{
    event.preventDefault();
    if (!saved || pending) return;
    const id=pixelId.value.trim(), token=accessToken.value.trim();
    accessToken.value='';
    if (!/^[1-9][0-9]{4,24}$/.test(id)) {
      message('Pixel ID হিসেবে ৫ থেকে ২৫ সংখ্যার সঠিক নম্বর দিন।',true);
      pixelId.focus();
      return;
    }
    if (token && (token.length<16 || token.length>4096)) {
      message('Conversions API-এর সম্পূর্ণ টোকেন দিন।',true);
      accessToken.focus();
      return;
    }
    request({action:'save',version:saved.version,pixelId:id,enabled:enabled.checked,
      accessToken:token,removeToken:removeToken.checked});
  };
  disconnect.onclick=()=>{
    if (!saved || pending || !confirm('Mahera থেকে Pixel ID ও সেভ করা টোকেন সরিয়ে ট্র্যাকিং বন্ধ করবেন?')) return;
    accessToken.value='';
    request({action:'disconnect',version:saved.version});
  };
  refresh.onclick=()=>request();
  request();
}
