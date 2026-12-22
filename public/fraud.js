'use strict';

// The same view is used for a standalone lookup, a new order and existing orders.
function deliveryHistory(report, time, compact) {
  const ratio = n => n == null ? '—' : bn(n)+'%';
  const count = n => n == null ? '—' : bn(n);
  const stats = [
    ['মোট পার্সেল',count(report.total_parcel)], ['সফল',count(report.delivered_count)],
    ['বাতিল',count(report.cancelled_count)], ['সাফল্যের হার',ratio(report.delivery_ratio)]
  ];
  const levels = {
    safe:['নিরাপদ','স্বাভাবিকভাবে পাঠানো যেতে পারে।'],
    low:['কম ঝুঁকি','অর্ডারের তথ্য মিলিয়ে নিন।'],
    medium:['মাঝারি ঝুঁকি','ফোনে অর্ডার নিশ্চিত করুন।'],
    high:['বেশি ঝুঁকি','পাঠানোর আগে অগ্রিম নেওয়ার কথা বিবেচনা করুন।'],
    danger:['খুব বেশি ঝুঁকি','পাঠানোর আগে বিস্তারিত যাচাই করুন।']
  };
  const verdict = levels[report.level];
  const risk = !report.total_parcel ? ['ডেলিভারির ইতিহাস নেই','এই নম্বরে কোনো পার্সেলের তথ্য পাওয়া যায়নি।']
    : verdict || ['ঝুঁকির তথ্য নেই','সিদ্ধান্তের আগে অর্ডার যাচাই করুন।'];
  const head = ['কুরিয়ার','মোট','সফল','বাতিল','হার'];
  const table = report.carriers.length && report.total_parcel ? `<div role="table" aria-label="কুরিয়ার অনুযায়ী পার্সেল" class="fraud-table">
      <div role="row">${head.map(label=>`<span role="columnheader">${label}</span>`).join('')}</div>
      ${report.carriers.map(row=>`<div role="row" class="fraud-carrier">
        <span role="rowheader">${esc(row.name)}</span>
        ${[count(row.total_parcel),count(row.success_parcel),count(row.cancelled_parcel),ratio(row.success_ratio)]
          .map(value=>`<span role="cell">${value}</span>`).join('')}
      </div>`).join('')}
    </div>` : '';
  return `<section class="fraud-report fraud-details" aria-label="ডেলিভারি রিপোর্ট">
    <div class="row between"><b>ডেলিভারি রিপোর্ট</b><small>${time}</small></div>
    <div class="fraud-risk" data-level="${report.total_parcel && verdict ? esc(report.level) : ''}">
      ${icon('fraud')}<span><b>${risk[0]}</b> ${risk[1]}</span>
    </div>
    <dl>${stats.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
    ${compact && table ? `<details><summary>কুরিয়ারভিত্তিক হিসাব</summary>${table}</details>` : table}
    <small>${report.total_reports == null ? '' : 'অভিযোগের সংখ্যা '+bn(report.total_reports)+'। '}ঝুঁকির মূল্যায়ন একটি পরামর্শ। অর্ডারের অবস্থা নিজে থেকে বদলাবে না।</small>
  </section>`;
}

function basicDeliveryHistory(report,time) {
  const ratio = n => n == null ? '—' : bn(n)+'%';
  const count = n => n == null ? '—' : bn(n);
  const data = [
    ['ডেলিভারি',ratio(report.delivery_ratio)], ['বাতিল',ratio(report.cancellation_ratio)],
    ['রিটার্ন',ratio(report.return_ratio)], ['রিপোর্ট',count(report.total_reports)]
  ];
  const score = report.scoringDisabled || report.score == null
    ? 'স্কোর পাওয়া যায়নি।' : 'স্কোর ' + bn(report.score) + (report.level ? ' · '+esc(report.level) : '');
  return `<section class="fraud-report">
    <div class="row between"><b>ডেলিভারি রিপোর্ট</b><small>${time}</small></div>
    <dl>${data.map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <p>${score}${report.doubtful_reports ? ' মার্চেন্টদের অভিযোগ রয়েছে।' : ''}</p>
    ${report.delivered_count != null || report.cancelled_count != null
      ? `<small>ডেলিভারি হয়েছে ${count(report.delivered_count)}টি · বাতিল ${count(report.cancelled_count)}টি</small>` : ''}
    <small>এটি কুরিয়ারের দেওয়া ইতিহাস। অর্ডার নেওয়ার আগে তথ্য যাচাই করুন।</small>
  </section>`;
}

// Shared by the initial ledger rows and explicit checks, including a real 0% result.
function fraudRetryHint(order) {
  if (order.fraudState !== 'failed') return '';
  if (order.fraudRetryAt) {
    const date = new Date(order.fraudRetryAt*1000);
    const time = date.toLocaleTimeString('bn-BD',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Dhaka'});
    return `<small class="fraud-retry">অটো চেক <time datetime="${date.toISOString()}">${esc(time)}</time></small>`;
  }
  return order.fraudRetries >= 2 ? '<small class="fraud-retry">অটো চেষ্টা শেষ</small>' : '';
}

function orderRate(ratio,state,checkedAt,web) {
  const status = {empty:'ইতিহাস নেই',failed:'আবার চেক',unknown:'হার পাওয়া যায়নি',pending:'চেক হচ্ছে…'};
  const label = ratio == null ? status[state] || 'ফ্রড চেক' : (web ? '' : 'সাফল্য ')+bn(ratio)+'%';
  const date = checkedAt && state !== 'pending' ? new Date(checkedAt*1000).toLocaleString('bn-BD',
    {timeZone:'Asia/Dhaka',dateStyle:'medium',timeStyle:'short'}) : '';
  const title = state === 'pending' ? label : 'ডেলিভারি রিপোর্ট দেখুন'+(date ? ' · সর্বশেষ চেক '+date : '');
  return {label,title};
}

async function showFraud(phone, output, {compact=false,background=false}={}) {
  const chip = output.closest('.order')?.querySelector('[data-fraud]');
  if (chip) {
    chip.querySelector('span').textContent = 'চেক হচ্ছে…';
    chip.dataset.state = 'pending';
  }
  output.hidden = false;
  output.textContent = 'রিপোর্ট আনা হচ্ছে…';
  try {
    const {report,cached} = await api('admin/fraud',{phone},background);
    if (!output.isConnected) return;
    if (chip) {
      const state = report.delivery_ratio != null ? 'ready' : report.total_parcel === 0 ? 'empty' : 'unknown';
      const rate = orderRate(report.delivery_ratio,state,report.checkedAt,!!chip.closest('.web-rate'));
      chip.querySelector('span').textContent = rate.label;
      chip.title = rate.title;
      chip.dataset.state = state;
      chip.parentElement.querySelector('.fraud-retry')?.remove();
    }
    const stamp = new Date(report.checkedAt*1000).toLocaleTimeString('bn-BD',
      {timeZone:'Asia/Dhaka',hour:'numeric',minute:'2-digit'});
    const time = (cached ? 'আগের ফল · ' : '')+stamp;
    output.innerHTML = report.carriers ? deliveryHistory(report,time,compact) : basicDeliveryHistory(report,time);
  } catch (error) {
    if (output.isConnected) {
      output.textContent = error.message;
      if (chip) {
        chip.dataset.state = 'failed';
        chip.querySelector('span').textContent = 'আবার চেক';
        chip.title = 'ফ্রড চেক আবার চেষ্টা করুন';
      }
    }
  }
}

async function mountFraud(root) {
  root.innerHTML = `<section class="box fraud-search">
    <h2>${icon('fraud')} ডেলিভারি ইতিহাস</h2>
    <form id="fraudLookup" method="post" autocomplete="off">
      <label class="col">ক্রেতার মোবাইল নম্বর
        <input type="tel" name="phone" inputmode="tel" placeholder="01XXXXXXXXX" maxlength="24" required>
      </label>
      <button type="submit" class="primary" disabled>${icon('search')} ফ্রড চেক করুন</button>
    </form>
    <small id="fraudHint">ফ্রড চেকের সেটিংস লোড হচ্ছে…</small>
    <div id="fraudResult" role="status"></div>
  </section>
  <section class="box fraud-key">
    <div class="row between"><h2>${icon('password')} ফ্রড চেক API</h2><span id="fraudState"></span></div>
    <form id="fraudSettings" method="post" autocomplete="off">
      <label class="col">API কী
        <input type="password" name="apiKey" autocomplete="off" required maxlength="2048" placeholder="API কী পেস্ট করুন">
      </label>
      <button type="submit" disabled>${icon('save')} কী সেভ করুন</button>
      <button type="button" id="removeFraudKey" hidden>${icon('remove')} সরান</button>
    </form>
    <small>সেভ করা কী আর দেখানো হবে না। প্রথম চেকের সময় কী যাচাই হবে।</small>
    <span id="keyNotice" role="status"></span>
  </section>`;
  const find = s=>root.querySelector(s);
  const lookup = find('#fraudLookup');
  const settings = find('#fraudSettings');
  const input = lookup.elements.phone;
  const key = settings.elements.apiKey;
  const notice = find('#keyNotice');
  const remove = find('#removeFraudKey');
  const check = lookup.querySelector('[type=submit]');
  const save = settings.querySelector('[type=submit]');
  let available = false;
  function clearReport() {
    const old = find('#fraudResult');
    old.replaceWith(old.cloneNode(false));
  }
  function paint(state) {
    available = state.available;
    root.dataset.configured = String(state.configured);
    find('#fraudState').textContent = state.configured ? 'কী সেভ আছে' : 'কী সেভ করা নেই';
    find('#fraudHint').textContent = available
      ? 'চেক করলে নম্বরটি যাচাই সেবায় পাঠানো হবে। একই নম্বরের ফল ১০ মিনিট পর্যন্ত দেখানো হয়।'
      : 'চেক শুরু করতে নিচে API কী সেভ করুন।';
    key.placeholder = state.configured ? 'পরিবর্তন করতে নতুন কী দিন' : 'API কী পেস্ট করুন';
    remove.hidden = !state.configured;
    save.disabled = false;
    check.disabled = !available;
  }
  input.addEventListener('input',()=>{
    input.setCustomValidity('');
    clearReport();
  });
  lookup.addEventListener('submit',async event=>{
    event.preventDefault();
    if (check.disabled) return;
    const phone = input.value.replace(/[০-৯]/g,d=>'০১২৩৪৫৬৭৮৯'.indexOf(d))
      .replace(/[\s()-]/g,'').replace(/^\+?880/,'0');
    if (!/^01[3-9]\d{8}$/.test(phone)) {
      input.setCustomValidity('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।');
      input.reportValidity();
      return;
    }
    check.disabled = true;
    await showFraud(phone,find('#fraudResult'));
    if (root.isConnected && !save.disabled) check.disabled = !available;
  });
  async function change(payload) {
    let focus;
    check.disabled = save.disabled = remove.disabled = key.disabled = true;
    clearReport();
    key.value = '';
    notice.textContent = 'সেভ হচ্ছে…';
    try {
      const state = await api('admin/fraud-key',payload);
      if (!root.isConnected) return;
      paint(state);
      notice.textContent = state.configured ? 'API কী সেভ হয়েছে।' : 'API কী সরানো হয়েছে।';
      focus = state.configured ? input : key;
    } catch (error) {
      notice.textContent = error.message;
    } finally {
      save.disabled = remove.disabled = key.disabled = false;
      check.disabled = !available;
      if (root.isConnected) focus?.focus();
    }
  }
  settings.addEventListener('submit',event=>{
    event.preventDefault();
    if (save.disabled) return;
    if (root.dataset.configured==='true' && !confirm('আগের API কী বদলে নতুন কী সেভ করবেন?')) return;
    change({apiKey:key.value.trim()});
  });
  remove.addEventListener('click',()=>{
    if (confirm('সেভ করা API কী সরাবেন? আগের ফ্রড চেক সুবিধা থাকলে সেটি আবার চালু হবে।')) change({action:'disconnect'});
  });
  try {
    const state = await api('admin/fraud-key');
    if (root.isConnected) paint(state);
  } catch (error) {
    find('#fraudHint').textContent = error.message+' পেজ রিফ্রেশ করুন।';
  }
}
