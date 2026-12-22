'use strict';

// Day boundaries and counts come from the same Dhaka snapshot as the rest of the dashboard.
const watchQueues = {
  waitingReview:['নিশ্চিত করা বাকি','গতকাল বা তার আগে','clock'],
  waitingDispatch:['পাঠানো বাকি','২ দিন বা বেশি পুরোনো','products'],
  waitingDelivery:['পথে আছে','৫ দিন বা বেশি পুরোনো','steadfast'],
  samePhone:['একই মোবাইল নম্বর','একাধিক চলতি অর্ডার','customers']
};

function orderWatchPanel(watch) {
  if (!watch?.days?.length) return '';
  const cards = Object.entries(watchQueues).map(([key,[title,hint,symbol]])=>{
    const count = watch[key];
    return `<button type="button" data-work="${key}" class="${count ? 'ow-busy' : ''}">
      <i>${icon(symbol)}</i><span>${title}<small>${hint}</small></span>
      <strong>${bn(count)}</strong>${icon('right')}</button>`;
  }).join('');
  const period = date=>dashboardDate(date,{day:'numeric',month:'short'});
  const dates = watch.days.map(({date,count},i)=>{
    const weekday = ['রবি','সোম','মঙ্গল','বুধ','বৃহঃ','শুক্র','শনি'];
    const name = i ? weekday[new Date(date).getUTCDay()] : 'আজ';
    const day = dashboardDate(date,{day:'numeric'});
    const full = dashboardDate(date,{day:'numeric',weekday:'long',month:'long',year:'numeric'});
    return `<button type="button" data-work="scheduledDay" data-work-date="${esc(date)}"
      aria-label="${esc(full)} · ${bn(count)}টি ফলোআপ" ${i===0?'aria-current="date"':''} class="${count?'ow-due':''}">
      <small>${esc(name)}</small><time datetime="${esc(date)}">${esc(day)}</time>
      <strong>${bn(count)}</strong></button>`;
  }).join('');
  const total = watch.days.reduce((n,day)=>n+day.count,0);
  return `<section id="orderWatch" class="dash-panel" aria-labelledby="watchHeading">
    <div class="ow-queues">
      <h2 id="watchHeading">যেসব অর্ডার দেখে নেবেন</h2>
      <p>সময়ের হিসাব অর্ডার তৈরির দিন থেকে।</p>
      <div class="ow-cards">${cards}</div>
    </div>
    <div class="ow-calendar">
      <div class="row between"><h2>ফলোআপ ক্যালেন্ডার</h2><b>${bn(total)}টি ফলোআপ</b></div>
      <p>${period(watch.days[0].date)} – ${period(watch.days.at(-1).date)} · তারিখ চাপলে তালিকা খুলবে</p>
      <div class="ow-dates">${dates}
        <button type="button" id="owOtherDay" aria-controls="owDayForm" aria-expanded="false">
          ${icon('date')}<span>অন্য দিন</span>
        </button>
      </div>
      <form id="owDayForm" hidden>
        <label for="owChooseDate">ফলোআপের তারিখ</label>
        <input type="date" id="owChooseDate" required min="0001-01-01" max="9999-12-31" value="${esc(watch.days[0].date)}">
        <button type="submit" class="primary">তালিকা দেখুন</button>
      </form>
    </div>
  </section>`;
}

function watchFilterInfo({work,workDate}) {
  if (work==='scheduledDay') {
    return `<label class="ow-date-field">ফলোআপের তারিখ
      <input type="date" id="workDate" value="${esc(workDate)}" required min="0001-01-01" max="9999-12-31"></label>`;
  }
  if (!watchQueues[work]) return '';
  if (work==='samePhone') return '<p>একই নম্বরে একাধিক চলতি অর্ডার আছে। পাঠানোর আগে মিলিয়ে নিন।</p>';
  return `<p>${watchQueues[work][1]}${work==='waitingReview'?' তৈরি অর্ডার।':'। অর্ডার তৈরির দিন থেকে গণনা।'}</p>`;
}

// Calculate whole calendar days from two date-only values, independent of the device's time zone.
function orderAgeLabel(createdAt,today) {
  const day = new Date(createdAt).toLocaleDateString('sv-SE',{timeZone:'Asia/Dhaka'});
  const age = (Date.parse(today)-Date.parse(day))/86400000;
  return Number.isInteger(age) && age>0 ? `<small class="ow-age">${bn(age)} দিন আগে</small>` : '';
}
