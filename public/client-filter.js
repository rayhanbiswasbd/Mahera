'use strict';

function clientSortText(sort) {
  return {spend:'বেশি কেনাকাটা আগে',delivered:'বেশি ডেলিভারি আগে',oldest:'পুরোনো অর্ডার আগে'}[sort]
    || 'সর্বশেষ অর্ডার আগে';
}

// Submit the controls together. Paging and returning from a profile reuse the
// applied payload in mountInsights, never a query string or saved browser state.
function clientFilterValues(form,search) {
  const {q,segment,sort} = form.elements;
  return {...search,q:q.value.trim(),segment:segment.value,sort:sort.value,page:1};
}

function clientFilterForm(search) {
  const {q,segment='',sort='recent',blacklisted} = search;
  const segments = {'':'সব ক্রেতা',single:'একটি অর্ডার',repeat:'২+ ডেলিভারি',
    inactive:'৩০+ দিন বিরতি',returns:'রিটার্ন আছে'};
  const sorts = {recent:'নতুন আগে',spend:'বেশি কেনাকাটা',delivered:'বেশি ডেলিভারি',oldest:'পুরোনো আগে'};
  const note = {
    single:'মোট একটি অর্ডার করেছেন এমন ক্রেতাদের দেখানো হচ্ছে।',
    repeat:'অন্তত দুটি অর্ডারের ডেলিভারি পেয়েছেন এমন ক্রেতাদের দেখানো হচ্ছে।',
    inactive:'আগে ডেলিভারি পেয়েছেন এবং শেষ অর্ডারের পর অন্তত ৩০ দিন পেরিয়েছে এমন ক্রেতাদের দেখানো হচ্ছে।',
    returns:'অন্তত একটি অর্ডার ফেরত এসেছে এমন ক্রেতাদের দেখানো হচ্ছে।'
  }[segment];
  return `<form id="clientSearch" autocomplete="off">
    <label class="cf-query">ক্রেতা খুঁজুন
      <span>${icon('search')}<input name="q" type="search" maxlength="100" value="${esc(q)}"
        placeholder="নাম বা মোবাইল নম্বর" aria-label="ক্রেতা খুঁজুন"></span></label>
    <label>ক্রেতার ধরন<select name="segment">${options(segments,segment)}</select></label>
    <label>সাজান<select name="sort">${options(sorts,sort)}</select></label>
    <div class="cf-actions">
      <button type="submit" class="primary">খুঁজুন</button>
      <button type="button" data-block-filter aria-pressed="${!!blacklisted}">ব্ল্যাকলিস্ট</button>
      ${q || blacklisted || segment || sort!=='recent'?'<button type="button" data-clear-search>সব দেখুন</button>':''}
    </div>
    ${note?`<p class="cf-applied">${note}</p>`:''}
  </form>`;
}
