import {renderDetail, initDetail} from './detail.js';

const {site, revision, slug, metaPurchase} = JSON.parse(document.querySelector('#store').textContent);
const product = site.products.find(item => item.slug === slug);
const main = document.querySelector('#main');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);
const number = new Intl.NumberFormat('bn-BD');
const bn = value => number.format(value);
const money = value => `৳${bn(value)}`;
const icons = {
  heart:'<path d="M12 21 3.6 12.4a5.6 5.6 0 0 1 8.4-7.5 5.6 5.6 0 0 1 8.4 7.5Z"/>',
  tracking:'<path d="M2 5h12v12H8M2 9h5m-5 4h3m9-5h4l4 5v4h-2m-6 0h2"/><circle cx="6" cy="17" r="2"/><circle cx="18" cy="17" r="2"/>',
  bag: '<path d="M4 7h16l1 14H3L4 7Z"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.3"/><path d="M16 16l5 5"/>',
  grid: '<rect x="1" y="2" width="10" height="9" rx="1.3"/><rect x="13" y="2" width="10" height="9" rx="1.3"/><rect x="1" y="13" width="10" height="9" rx="1.3"/><rect x="13" y="13" width="10" height="9" rx="1.3"/>',
  shop: '<path d="M4 3h16l3 6a3.5 3.5 0 0 1-6.7 1.4 5 5 0 0 1-8.6 0A3.5 3.5 0 0 1 1 9zm-1 10.5q1.7.7 3.5 0V18h11v-4.5q1.8.7 3.5 0V20a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  house: '<path d="M1 11 11 2.5q1-.9 2 0l4 3.4V3h3v5.5l3 2.5-1.7 2L12 5l-9.3 8zM4.8 13 12 6.9l7.2 6.1v7.5q0 1-1 1H14v-6h-4v6H5.8q-1 0-1-1z"/>',
  star: '<path d="M11 2.6a1.1 1.1 0 0 1 2 0l2.7 5.5 6.1.9a1.1 1.1 0 0 1 .6 1.9L18 15.2l1 6.1a1.1 1.1 0 0 1-1.6 1.1L12 19.5l-5.4 2.9A1.1 1.1 0 0 1 5 21.3l1-6.1-4.4-4.3A1.1 1.1 0 0 1 2.2 9l6.1-.9Z"/>',
  phone: '<path d="M6.5 2h-3A1.5 1.5 0 0 0 2 3.6 19.5 19.5 0 0 0 20.4 22a1.5 1.5 0 0 0 1.6-1.5v-3.2a1.5 1.5 0 0 0-1.1-1.5l-4.4-1.1a1.5 1.5 0 0 0-1.5.5L13.4 17A16 16 0 0 1 7 10.6L8.9 9a1.5 1.5 0 0 0 .4-1.5L8 3.1A1.5 1.5 0 0 0 6.5 2Z"/>',
  close: '<path d="M5 5l14 14M5 19 19 5"/>',
  message: '<path d="M21 11a9 9 0 0 1-13 8l-5 1 1-5a9 9 0 1 1 17-4Z"/><path d="M8 11h.1M12 11h.1M16 11h.1" stroke-width="2.4"/>',
  cart: '<path d="M2 3h3l3 12h11l3-9L6 5m2 10-1 2h12"/><circle cx="8" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
  arrow: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  sparkles: '<path d="m8.5 8 1.6 5.9 5.9 1.6-5.9 1.6L8.5 23l-1.6-5.9L1 15.5l5.9-1.6zM18 1l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/>',
  truck: '<path d="M3 18V5h9l5 5v8H9m8 0h3V9m-17 9h2"/><circle cx="7" cy="18" r="2"/><circle cx="16" cy="18" r="2"/>',
  check: '<path d="M8 4q4-5 8 0 5 0 5 5 4 4-1 8 0 4-5 4-3 3-7-1-5 0-5-5-3-4 1-7 0-4 4-4Z"/><path d="m8.5 12 2.5 3 4.5-6"/>',
  refresh: '<path d="M22 3v6h-6M2 21v-6h6M21 9a9.3 9.3 0 0 0-17-2M3 15a9.3 9.3 0 0 0 17 2"/>',
  whatsapp: '<path d="M4 17a9.5 9.5 0 1 1 3.3 3L2 21.5Z"/><path stroke="none" fill="currentColor" d="M8 6.8q.8-.3 1.3.3L10.5 10q0 .3-1 1.4 1.3 2.2 3.7 3.1l1.2-1.4q.2-.2.6 0l2.7 1.3c.4 1.9-1.9 3-3 2.7-4.2-.8-8.1-5.3-8-7.7 0-1.3.6-2.2 1.3-2.6Z"/>'
};
function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" width="1.25em" height="1.25em" fill="none" stroke="currentColor" stroke-width="${name==='cart'||name==='arrow' ? 2.2 : 1.65}" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
}
const wa = s => `https://wa.me/88${s.phone}?text=${encodeURIComponent(s.contact.message)}`;
const hasReviews = site.showReviews && site.reviews.length > 0;
const contactLink = `href="${esc(wa(site))}" target="_blank" rel="noopener noreferrer"`;
function contact(s) {
  if (!s.showContact || !s.phone) return '';
  return `<section class="contact" id="contact" tabindex="-1">
    <div><span aria-hidden="true">${icon('whatsapp')}</span>
    <h2>${esc(s.contact.title)}</h2><p>${esc(s.contact.text)}</p>
    <a class="btn" ${contactLink}>${icon('whatsapp')}${esc(s.phone)}</a></div>
  </section>`;
}
function reviews(s, target) {
  if (!hasReviews) return '';
  return `<section class="reviews" id="reviews" tabindex="-1">
    <h2>${esc(s.reviewsTitle)}</h2>
    <div class="review-gallery">
      <div class="review-track" tabindex="0" role="region" aria-label="${esc(s.reviewsTitle)}">
        ${s.reviews.map((src, i) => `<button type="button" data-review="${i}" aria-label="রিভিউ ${bn(i+1)} বড় করে দেখুন"><img src="${esc(src)}" alt="রিভিউ ${bn(i+1)}" loading="lazy" width="352" height="780"></button>`).join('')}
      </div>
    </div>
    ${s.showOrder && s.products.length ? `<a class="btn" href="${target}">${icon('cart')}${esc(s.reviewsButton)}</a>` : ''}
    <dialog class="review-zoom" aria-label="গ্রাহকের রিভিউ">
      <button type="button" aria-label="বন্ধ করুন" autofocus>×</button><img alt="">
    </dialog>
  </section>`;
}
function bindReviews() {
  const track = document.querySelector('.review-track');
  const dialog = document.querySelector('.review-zoom');
  const motion = matchMedia('(prefers-reduced-motion: no-preference)');
  const {reviewAuto, reviewMs, reviewMoveMs} = site.slides;
  let visible = false, touching = false, timer, frame;
  function stopMoving() {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = null;
    track.style.removeProperty('scroll-snap-type');
  }
  function step() {
    const [first, second] = track.children;
    return second ? second.getBoundingClientRect().left - first.getBoundingClientRect().left : 0;
  }
  function schedule() {
    clearTimeout(timer);
    if (!reviewAuto || !visible || !motion.matches || document.hidden || dialog.open || touching ||
        track.matches(':focus-visible, :has(:focus-visible)') || track.scrollWidth <= track.clientWidth + 1) {
      stopMoving();
    } else if (!frame) timer = setTimeout(advance, reviewMs);
  }
  function advance() {
    const width = step();
    if (!width) return;
    let start = Math.round(track.scrollLeft / width) * width;
    // Recycle an off-screen review at the end, keeping the visible photos in place.
    // The next photo always comes in from the right, including across the wrap.
    if (start + track.clientWidth >= track.scrollWidth - 1) {
      track.append(track.firstElementChild);
      start = Math.max(0, start - width);
      track.scrollTo({left: start, behavior: 'instant'});
    }
    // Native smooth scrolling has a browser-defined duration. Only time automatic
    // moves here, restoring touch snapping for all manual navigation.
    const began = performance.now();
    track.style.scrollSnapType = 'none';
    function move(now) {
      const progress = Math.min(1, Math.max(0, now - began) / reviewMoveMs);
      track.scrollLeft = start + width * (1 - Math.cos(Math.PI * progress)) / 2;
      if (progress < 1) frame = requestAnimationFrame(move);
      else {
        stopMoving();
        schedule();
      }
    }
    frame = requestAnimationFrame(move);
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  }).observe(track);
  new ResizeObserver(() => { stopMoving(); schedule(); }).observe(track);
  motion.addEventListener('change', schedule);
  document.addEventListener('visibilitychange', schedule);
  track.addEventListener('scroll', schedule, {passive:true});
  track.addEventListener('focusin', schedule);
  track.addEventListener('focusout', () => requestAnimationFrame(schedule));
  track.addEventListener('wheel', event => {
    if (event.deltaX || event.shiftKey) { stopMoving(); schedule(); }
  }, {passive:true});
  track.addEventListener('touchstart', () => {
    touching = true;
    stopMoving();
    clearTimeout(timer);
  }, {passive:true});
  for (const type of ['touchend', 'touchcancel']) {
    track.addEventListener(type, () => {
      touching = false;
      schedule();
    }, {passive:true});
  }
  track.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    clearTimeout(timer);
    stopMoving();
    const next = event.key === 'ArrowRight';
    if (event.target === track) {
      track.scrollBy({left: (next ? 1 : -1) * step(), behavior: motion.matches ? 'smooth' : 'instant'});
    } else {
      const sibling = next ? event.target.nextElementSibling : event.target.previousElementSibling;
      sibling?.focus();
    }
  });
  dialog.addEventListener('close', schedule);
  track.addEventListener('click', e => {
    const image = e.target.closest('button')?.querySelector('img');
    if (!image) return;
    const large = dialog.querySelector('img');
    large.src = image.src;
    large.alt = image.alt;
    clearTimeout(timer);
    stopMoving();
    dialog.showModal();
  });
  dialog.addEventListener('click', e => {
    if (e.target === dialog || e.target.matches('button')) dialog.close();
  });
}
function card(p) {
  const price = p.variants[0].price;
  return `<article class="product">
    <a href="/${p.slug}" class="cover" aria-label="${esc(p.name)} ${esc(site.collection.more)}">
      <img alt="${esc(p.name)}" src="${esc(p.cover)}" width="384" height="480" loading="lazy">
      ${p.badge ? `<span>${esc(p.badge)}</span>` : ''}
      <b>${esc(site.collection.more || p.name)} ${icon('arrow')}</b>
    </a>
    <div class="product-content">
      <div class="product-name">
        <div><h3><a href="/${p.slug}">${esc(p.name)}</a></h3><small>${esc(p.english)}</small></div>
        <div class="price">${money(price)}${p.oldPrice > price ? `<s>${money(p.oldPrice)}</s>` : ''}</div>
      </div>
      <p>${esc(p.description)}</p>
      <a class="btn" href="/${p.slug}">${site.showOrder ? icon('cart') : ''}${esc(site.showOrder ? site.collection.buy : site.collection.more || p.name)}${icon('arrow')}</a>
    </div>
  </article>`;
}
// Animate each row once. Off-screen cards stay fully usable without an observer.
function animateHome() {
  const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
  if (!motion.matches) return;
  function enter(element, delay = 0) {
    if (!element || !motion.matches || element.matches(':focus-within')) return;
    element.style.setProperty('--enter-delay', delay + 'ms');
    element.classList.add('enter-view');
    const clear = event => {
      if (event.animationName !== 'store-enter' || event.target !== element) return;
      element.classList.remove('enter-view');
      element.style.removeProperty('--enter-delay');
      element.removeEventListener('animationend', clear);
      element.removeEventListener('animationcancel', clear);
    };
    element.addEventListener('animationend', clear);
    element.addEventListener('animationcancel', clear);
  }
  enter(main.querySelector('.hero-text'));
  enter(main.querySelector('.portrait'), 90);
  if (!('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(entries => {
    // Stagger only siblings arriving together at the same height, including after reflow.
    const rows = new Map();
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      const row = Math.round(entry.boundingClientRect.top);
      const delay = rows.get(row) || 0;
      enter(entry.target, delay);
      rows.set(row, Math.min(225, delay + 75));
    }
  });
  main.querySelectorAll('.benefits > div, .catalog .product').forEach(item => observer.observe(item));
}

function productFinder(trigger) {
  const dialog = document.createElement('dialog');
  dialog.id = 'product-finder';
  dialog.setAttribute('aria-labelledby', 'finder-title');
  dialog.innerHTML = `<div class="finder-top">
    <h2 id="finder-title">পণ্য খুঁজুন</h2>
    <button type="button" aria-label="বন্ধ করুন">${icon('close')}</button></div>
    <label>${icon('search')}<input type="search" autofocus autocomplete="off"
      aria-label="পণ্যের নাম" placeholder="বাংলা বা ইংরেজিতে নাম লিখুন"></label>
    <div class="matches" aria-live="polite"></div>`;
  const input = dialog.querySelector('input');
  const results = dialog.querySelector('.matches');
  const normalize = text => text.normalize('NFC').toLowerCase().trim().replace(/[-\s]+/g, ' ');
  function render() {
    const term = normalize(input.value);
    const matches = site.products.filter(p => [p.name, p.english, p.slug].some(s => normalize(s || '').includes(term)));
    results.innerHTML = matches.map(p => `<a href="/${esc(p.slug)}">
      <img src="${esc(p.cover)}" alt="" width="44" height="54" loading="lazy">
      <span>${esc(p.name)}<small>${esc(p.english)}</small></span>
      <strong>${money(p.variants[0].price)}</strong>${icon('arrow')}</a>`).join('')
      || '<p>এই নামে পণ্য পাওয়া যায়নি। অন্য নাম দিয়ে খুঁজুন।</p>';
    results.scrollTop = 0;
  }
  let timer, lastSearch;
  function searched() {
    clearTimeout(timer);
    const term = normalize(input.value);
    if (!dialog.open || !term || term===lastSearch || !pixel?.allowed) return;
    lastSearch = term;
    // Never send free-form text. Use a public catalog name only for an exact match.
    const exact = site.products.find(p=>[p.name,p.english,p.slug].some(s=>normalize(s || '')===term));
    const data = {content_type:'product',content_ids:[...results.querySelectorAll('a')].map(a=>a.pathname.split('/')[1])};
    if (exact) data.search_string = exact.name;
    pixel.track('Search',data);
  }
  input.addEventListener('input',event=>{
    render();
    clearTimeout(timer);
    if (!input.value.trim()) lastSearch = '';
    if (!event.isComposing && pixel?.allowed) timer = setTimeout(searched,600);
  });
  results.addEventListener('click',event=>{ if (event.target.closest('a')) searched(); });
  dialog.addEventListener('close',()=>{ clearTimeout(timer); lastSearch = ''; });
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    // Search inputs consume Escape to clear text in Chromium. Close in one press.
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
      return;
    }
    if (event.key === 'Enter') { searched(); results.querySelector('a')?.click(); }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      results.querySelector('a')?.focus();
    }
  });
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  document.body.append(dialog);
  trigger.addEventListener('click', () => {
    input.value = '';
    render();
    dialog.showModal();
    input.focus();
  });
}

// Tab-local checkout context never includes the customer's contact details.
const mobile = matchMedia('(max-width: 840px)');
// A phone can cross the navigation breakpoint when rotated mid-order.
const useDraft = matchMedia('(max-width: 840px), (pointer: coarse)');
function readTab(key) {
  try { return JSON.parse(sessionStorage.getItem('mahera.' + key)); }
  catch { return null; }
}
function writeTab(key, value) {
  try {
    if (value == null) sessionStorage.removeItem('mahera.' + key);
    else sessionStorage.setItem('mahera.' + key, JSON.stringify(value));
    return true;
  } catch { return false; }
}
// Carry only campaign labels across pages in this tab. A new tagged visit
// replaces the whole set, never mixing names and IDs from different links.
function utmTags(input) {
  const tags = {};
  for (const key of ['source','medium','campaign','id','term','content']) {
    const raw = input?.[key];
    if (typeof raw!=='string' || raw.length>240) continue;
    const value = raw.trim();
    if (!/^[\p{L}\p{M}\p{N}_.&+() -]{1,120}$/u.test(value)) continue;
    const compact = value.replace(/[ -]/g,'').replace(/[০-৯]/g,c=>'০১২৩৪৫৬৭৮৯'.indexOf(c));
    if (!/^(?:\+?88)?01[3-9]\d{8}$/.test(compact)) tags[key] = value;
  }
  return tags.source || tags.campaign || tags.id ? tags : undefined;
}
function captureCampaign() {
  if (!site.showOrder) return;
  const params = new URLSearchParams(location.search);
  const input = {};
  for (const key of ['source','medium','campaign','id','term','content']) {
    if (params.has('utm_'+key)) input[key] = params.get('utm_'+key);
  }
  if (!Object.keys(input).length) return utmTags(readTab('utm'));
  const tags = utmTags(input);
  writeTab('utm',tags);
  return tags;
}
let campaign = captureCampaign();
window.addEventListener('pageshow',event=>{
  if (event.persisted) campaign = utmTags(readTab('utm'));
});
function cartItem() { return validatedSelection(readTab('cart')); }
function validatedSelection(draft) {
  if (!site.showOrder || !draft || draft.revision !== revision) return;
  const item = site.products.find(p => p.slug === draft.slug);
  if (!item || !Number.isInteger(draft.variant) || !item.variants[draft.variant] ||
      !Number.isInteger(draft.quantity) || draft.quantity < 1 || draft.quantity > 20 ||
      (draft.size !== '' && !item.sizes.includes(draft.size))) return;
  return {item, variant:draft.variant, size:draft.size, quantity:draft.quantity};
}
const shopping = {
  get utm() { return campaign; },
  resume() {
    const saved = cartItem();
    if (saved?.item === product && (useDraft.matches || location.hash === '#order')) return saved;
  },
  save(variant, size, quantity) {
    if (useDraft.matches) writeTab('cart', {revision, slug:product.slug, variant, size, quantity});
  },
  complete(id) {
    if (cartItem()?.item === product) writeTab('cart', null);
    writeTab('receipt', String(id));
    campaign = undefined;
    writeTab('utm', null);
  }
};

// Browsing consent lasts for this tab and one destination. The purchase checkbox is separate.
function storefrontPixel(config) {
  if (typeof config?.pixelId !== 'string' || !/^[1-9]\d{4,24}$/.test(config.pixelId) ||
      typeof config.capi !== 'boolean') return;
  const {pixelId} = config;
  const preference = () => {
    const value = readTab('measurement');
    return value?.pixelId===pixelId && typeof value.allowed==='boolean' ? value.allowed : null;
  };
  let allowed = preference(), initialized = false, pageSeen = false, collectionSeen = false;
  const region = document.createElement('aside');
  region.className = 'measure-choice';
  region.setAttribute('aria-label','বিজ্ঞাপন পরিমাপের পছন্দ');
  region.innerHTML = `<div class="wrap">
    <div><strong>বিজ্ঞাপনের ফল মাপতে সাহায্য করবেন?</strong>
    <p>অনুমতি দিলে এই ট্যাবে দেখা পণ্য, খোঁজ, কার্ট, পছন্দ, চেকআউট শুরু ও যোগাযোগের তথ্য Meta Pixel পাবে। Meta ব্রাউজার, আইপি ও কুকি ব্যবহার করতে পারে। অর্ডার পাঠানোর সম্মতি আলাদা।</p></div>
    <div class="measure-buttons"><button type="button" id="measure-no">এড়িয়ে যান</button>
    <button type="button" id="measure-yes">অনুমতি দিন</button></div></div>`;
  document.querySelector('.site-header').before(region);
  const change = document.createElement('button');
  change.type = 'button';
  change.id = 'measure-change';
  main.after(change);

  function display() {
    region.hidden = allowed!==null;
    change.textContent = 'বিজ্ঞাপন পরিমাপ '+(allowed?'চালু':'বন্ধ')+' · পছন্দ বদলান';
  }
  function emit(name,data,eventId) {
    try {
      // The SDK reads the current URL. Keep only storefront anchors and a valid ad click.
      const click = new URLSearchParams(location.search).get('fbclid');
      const url = location.pathname + (click && /^[A-Za-z0-9_-]{1,500}$/.test(click) ? '?fbclid='+click : '')
        + (['#main','#order','#products','#reviews','#details','#contact'].includes(location.hash) ? location.hash : '');
      if (location.pathname+location.search+location.hash!==url) history.replaceState(history.state,'',url);
      if (!window.fbq) {
        const queue = function () {
          if (queue.callMethod) queue.callMethod.apply(queue, arguments);
          else queue.queue.push(arguments);
        };
        queue.push = queue;
        queue.loaded = true;
        queue.version = '2.0';
        queue.queue = [];
        window.fbq = queue;
        if (!window._fbq) window._fbq = queue;
        const script = document.createElement('script');
        script.async = true;
        script.src = 'https://connect.facebook.net/en_US/fbevents.js';
        document.head.append(script);
      }
      if (!initialized) {
        window.fbq('set','autoConfig',false,pixelId);
        window.fbq('init',pixelId);
        initialized = true;
      }
      if (eventId) {
        if (!allowed) window.fbq('consent','grant');
        window.fbq('trackSingle',pixelId,name,data,{eventID:eventId});
      } else window.fbq('trackSingle',pixelId,name,data);
    } catch { /* An unavailable Pixel cannot block shopping or order confirmation. */ }
  }
  const track = (name,data={}) => {
    if (allowed) emit(name,data);
  };
  function view() {
    if (!allowed) return;
    const collection = !product && location.hash==='#products';
    if (!pageSeen || (collection && !collectionSeen)) {
      track('PageView',collection ? {content_name:'Collection'} : {});
      if (collection) collectionSeen = true;
    }
    if (!pageSeen && product) track('ViewContent',productEvent(product,0,1));
    pageSeen = true;
  }
  function consent(accept) {
    allowed = accept;
    writeTab('measurement',{pixelId,allowed});
    if (initialized) {
      try { window.fbq('consent',accept?'grant':'revoke'); } catch {}
    }
    display();
    view();
  }
  region.querySelector('#measure-yes').onclick = () => consent(true);
  region.querySelector('#measure-no').onclick = () => consent(false);
  change.onclick = () => {
    region.hidden = false;
    region.querySelector('#measure-no').focus();
  };
  window.addEventListener('pageshow',event=>{
    if (!event.persisted) return;
    const restored = preference();
    if (restored!==null) consent(restored);
  });
  window.addEventListener('hashchange',view);
  document.addEventListener('click',event=>{
    const link = event.target.closest('a[href]');
    if (!event.defaultPrevented && link && !link.classList.contains('developer-credit') &&
        (link.href.startsWith('https://wa.me/') || link.href.startsWith('tel:'))) track('Contact');
  });
  display();
  view();
  return {
    track, get allowed() { return allowed===true; },
    purchase(optIn,result,slug,quantity) {
      const event = result.metaPurchase;
      if (!optIn || optIn.pixelId!==pixelId || event?.pixelId!==pixelId ||
          typeof event.eventId!=='string' || !/^[a-f0-9]{32}$/.test(event.eventId)) return;
      emit('Purchase',{currency:'BDT',value:result.total,content_type:'product',content_ids:[slug],num_items:quantity},event.eventId);
    }
  };
}

function productEvent(item,variant,count) {
  return {currency:'BDT',value:item.variants[variant].price*count,
    content_type:'product',content_ids:[item.slug],num_items:count};
}

// Explicit cart items are distinct from the mobile draft. The checkout accepts one product at a time.
function savedProducts() {
  const root = document.createElement('div');
  root.className = 'saved-products';
  root.innerHTML = `<details><summary></summary><div class="saved-list"></div></details>
    <p role="status" class="saved-note"></p>`;
  const details = root.querySelector('details'), summary = root.querySelector('summary');
  const list = root.querySelector('.saved-list'), note = root.querySelector('.saved-note');
  if (product) document.getElementById('pd-saved-actions').after(root);
  else document.querySelector('.catalog').before(root);
  const inCart = new Map(), favorites = new Map();
  const wish = document.getElementById('pd-wish');

  function load() {
    inCart.clear();
    favorites.clear();
    const saved = readTab('saved');
    if (saved?.revision===revision && Array.isArray(saved.cart) && Array.isArray(saved.favorites)) {
      for (const slug of saved.favorites) {
        const item = site.products.find(p=>p.slug===slug);
        if (item) favorites.set(slug,item);
      }
      for (const line of saved.cart) {
        const entry = validatedSelection(line);
        if (entry) inCart.set(line.slug,entry);
      }
    }
    draw();
  }
  function draw() {
    const count = inCart.size+favorites.size;
    details.hidden = count===0;
    if (!count) details.open = false;
    summary.textContent = 'কার্ট ('+bn(inCart.size)+') · পছন্দ ('+bn(favorites.size)+')';
    if (wish) wish.setAttribute('aria-pressed',String(favorites.has(product.slug)));
    const row = ({item,variant,size,quantity},cart) => {
      const pack = item.variants[variant];
      const desc = cart ? esc(pack.name)+(size?' · '+esc(size):'')+' × '+bn(quantity) : 'পছন্দের পণ্য';
      return `<div class="saved-entry">
        <img alt="" src="${esc(item.cover)}" width="46" height="58">
        <div><strong>${esc(item.name)}</strong><small>${desc} · ${money(pack.price*quantity)}</small>
          <a href="/${esc(item.slug)}${cart?'#order':''}" ${cart?'data-resume="'+esc(item.slug)+'"':''}>
            ${cart?'অর্ডার করুন':'পণ্য দেখুন'} ${icon('arrow')}</a></div>
        <button type="button" data-remove="${esc(item.slug)}" data-kind="${cart?'cart':'wish'}"
          aria-label="${esc(item.name)} মুছুন">${icon('close')}</button>
      </div>`;
    };
    list.innerHTML = '<small>এই ট্যাবে রাখা পণ্য। একবারে একটি পণ্য অর্ডার করতে পারবেন।</small>'
      + [...inCart.values()].map(item=>row(item,true)).join('')
      + [...favorites.values()].map(item=>row({item,variant:0,quantity:1},false)).join('');
  }
  const lineData = line=>({revision,slug:line.item.slug,variant:line.variant,size:line.size,quantity:line.quantity});
  function persist(message) {
    const saved = writeTab('saved',{revision,cart:[...inCart.values()].map(lineData),favorites:[...favorites.keys()]});
    note.textContent = message+(saved || !message ? '' : ' ট্যাবের স্টোরেজ বন্ধ থাকায় শুধু এই পেজে থাকবে।');
    draw();
  }
  list.addEventListener('click',event=>{
    const button = event.target.closest('button[data-remove]');
    if (button) {
      const cart = button.dataset.kind==='cart';
      (cart ? inCart : favorites).delete(button.dataset.remove);
      persist(cart?'কার্ট থেকে মুছেছেন।':'পছন্দ থেকে মুছেছেন।');
      if (!details.hidden) summary.focus();
      else if (wish) wish.focus();
      return;
    }
    const link = event.target.closest('a[data-resume]');
    if (!link || event.defaultPrevented) return;
    const line = inCart.get(link.dataset.resume);
    if (!line) return;
    if (line.item===product && document.querySelector('#pd-form')) {
      event.preventDefault();
      shopping.restore(line);
    } else writeTab('cart',lineData(line));
  });
  load();
  window.addEventListener('pageshow',event=>{ if (event.persisted) { note.textContent=''; load(); } });
  return {
    add(variant,size,quantity) {
      const saved = inCart.get(product.slug);
      if (saved && saved.variant===variant && saved.size===size && saved.quantity===quantity) {
        details.open = true;
        return;
      }
      inCart.set(product.slug,{item:product,variant,size,quantity});
      persist(saved?'কার্টে এই পণ্যের নির্বাচন বদলেছে।':'কার্টে যোগ হয়েছে।');
      pixel?.track('AddToCart',productEvent(product,variant,quantity));
    },
    toggle(variant) {
      if (favorites.delete(product.slug)) return persist('পছন্দ থেকে মুছেছেন।');
      favorites.set(product.slug,product);
      persist('পছন্দে যোগ হয়েছে।');
      pixel?.track('AddToWishlist',productEvent(product,variant,1));
    },
    bought(selection,size) {
      const line = inCart.get(product.slug);
      if (line && line.variant===selection.variant && line.size===size && line.quantity===selection.quantity) {
        inCart.delete(product.slug);
      }
      persist('');
    }
  };
}

function mobileNavigation(destinations) {
  const [[homeUrl, homeLabel,, homeIcon], collection, ...sections] = destinations;
  const graphic = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">${icons[name]}</svg>`;
  const link = ([url,label,,glyph]) => `<a href="${url}">${graphic(glyph)}${label}</a>`;
  // Keep Home in the middle even when the shop hides reviews or contact.
  const searchTab = sections.length === 1 && site.products.length > 0;
  const showCollectionLeft = sections.length === 2 || searchTab;
  document.body.insertAdjacentHTML('beforeend', `
    <nav id="mobile-nav" aria-label="মোবাইল নেভিগেশন">
      <button type="button" id="menu-button" aria-haspopup="dialog" aria-controls="mobile-panel"
        aria-expanded="false">${graphic('grid')}মেনু</button>
      ${showCollectionLeft ? link(collection) : ''}
      <a class="mobile-home" href="${homeUrl}"><span>${graphic(homeIcon)}</span>${homeLabel}</a>
      ${sections.length ? sections.map(link).join('') : link(collection)}
      ${searchTab ? `<button type="button" data-find aria-haspopup="dialog">${icon('search')}খুঁজুন</button>` : ''}
    </nav>
    <dialog id="mobile-panel" aria-labelledby="panel-title">
      <div class="finder-top"><h2 id="panel-title">মেনু</h2>
        <button type="button" autofocus aria-label="বন্ধ করুন">${icon('close')}</button>
      </div>
      <div class="panel-content"></div>
    </dialog>`);
  const nav = document.getElementById('mobile-nav');
  const menu = document.getElementById('menu-button');
  const dialog = document.getElementById('mobile-panel');
  const content = dialog.querySelector('.panel-content');
  const row = (url,label) => `<a class="panel-link" href="${url}">${label}${icon('arrow')}</a>`;
  const products = site.products.filter(p => p !== product);
  const shortcuts = products.slice(0,5).map(p => row('/' + esc(p.slug),
    `<img src="${esc(p.cover)}" alt="" width="36" height="44">${esc(p.name)}`)).join('');
  function selection(saved) {
    if (!saved) return '';
    const {item,variant,size,quantity} = saved;
    const pack = item.variants[variant];
    const url = item === product ? '#order' : `/${esc(item.slug)}#order`;
    return `<div class="panel-item">
        <img src="${esc(item.cover)}" alt="" width="56" height="70">
        <div><strong>${esc(item.name)}</strong>
          <p>${esc(pack.name)}${size ? ' • '+esc(size) : ''} × ${bn(quantity)}</p></div>
        <strong>${money(pack.price * quantity)}</strong></div>
      <a class="btn" href="${url}">অর্ডার চালিয়ে যান ${icon('arrow')}</a>
      <button type="button" data-clear="cart">নির্বাচন মুছুন</button>`;
  }
  function renderMenu() {
    const saved = cartItem();
    const id = readTab('receipt');
    const receipt = typeof id === 'string' && /^MH-[A-F0-9]{12}$/.test(id)
      ? `<p>এই ট্যাবের সর্বশেষ অর্ডার নম্বর <strong>${esc(id)}</strong></p>
        <button type="button" data-clear="receipt">নম্বর মুছুন</button>` : '';
    const details = document.getElementById('details') ? row('#details','পণ্যের বিবরণ') : '';
    const order = document.getElementById('pd-form') && saved?.item !== product
      ? row('#order',esc(site.headerButton)) : '';
    const search = site.products.length && !searchTab
      ? `<button type="button" class="panel-link" data-find aria-haspopup="dialog">পণ্য খুঁজুন ${icon('search')}</button>` : '';
    const links = search + shortcuts || destinations.map(([url,label]) => row(url,label)).join('');
    const track = `<a class="panel-track" href="/order/track">${icon('tracking')}অর্ডার ট্র্যাক করুন ${icon('arrow')}</a>`;
    content.innerHTML = details + order + selection(saved) + receipt + track + links;
  }
  menu.onclick = () => {
    renderMenu();
    menu.setAttribute('aria-expanded','true');
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  const findProducts = () => document.getElementById('find-products').click();
  nav.querySelector('[data-find]')?.addEventListener('click', findProducts);
  const close = dialog.querySelector('.finder-top button');
  close.onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target.closest('a')) dialog.close();
    if (event.target.closest('[data-find]')) {
      dialog.close();
      findProducts();
    }
    if (event.target === dialog) {
      const box = dialog.getBoundingClientRect();
      if (event.clientY < box.top || event.clientX < box.left || event.clientX > box.right) dialog.close();
    }
    const key = event.target.dataset.clear;
    if (key) {
      writeTab(key, null);
      renderMenu();
      close.focus();
    }
  });
  dialog.addEventListener('close', () => menu.setAttribute('aria-expanded','false'));
  mobile.addEventListener('change', () => dialog.close());
  return current => {
    nav.querySelector('[aria-current]')?.removeAttribute('aria-current');
    const destination = destinations[current];
    if (destination) nav.querySelector(`a[href="${destination[0]}"]`)?.setAttribute('aria-current','location');
  };
}

function storefrontHeader() {
  const header = document.querySelector('.site-header');
  const navigation = document.querySelector('#navigation');
  const hero = site.showHero && site.hero;
  if (hero && (hero.badge || hero.badgeText)) {
    header.insertAdjacentHTML('beforebegin', `<a class="announcement" href="${product ? '/#products' : '#products'}">
      <span>${hero.badge ? `<b>${esc(hero.badge)}</b> ` : ''}${esc(hero.badgeText)}</span></a>`);
  }
  const destinations = product
    ? [['/','হোম',null,'house'], ['/#products','কালেকশন',main,'shop']]
    : [['#main','হোম',main,'house'], ['#products','কালেকশন',document.querySelector('#products'),'shop']];
  if (hasReviews) destinations.push(['#reviews','রিভিউ',document.querySelector('#reviews'),'star']);
  const contactSection = document.getElementById('contact');
  if (contactSection) destinations.push(['#contact','যোগাযোগ',contactSection,'phone']);
  navigation.insertAdjacentHTML('beforebegin', `
    <nav id="home-links" aria-label="প্রধান মেনু">${destinations.map(([url,label]) =>
      `<a href="${url}">${label}</a>`).join('')}</nav>`);
  navigation.insertAdjacentHTML('afterbegin', `<a class="header-track" href="/order/track" aria-label="অর্ডার ট্র্যাক করুন" title="অর্ডার ট্র্যাক করুন">
    ${icon('tracking')}<span>অর্ডার ট্র্যাক</span></a>`);
  const links = document.querySelector('#home-links');
  const markMobile = mobileNavigation(destinations);
  const sections = destinations.map(([, ,section]) => section);
  const order = document.getElementById('order');
  const orderButton = navigation.querySelector('[href="#order"]');
  let active = -1;
  function locate() {
    const line = header.getBoundingClientRect().bottom + innerHeight * .25;
    let current = product ? 1 : 0;
    for (let i = current+1; i < sections.length; i++) {
      if (sections[i].getBoundingClientRect().top <= line ||
          (!order && i === sections.length-1 && scrollY > 1 && innerHeight+scrollY >= document.documentElement.scrollHeight-2)) current = i;
    }
    if (order && order.getBoundingClientRect().top <= line) current = sections.length;
    if (active === current) return;
    active = current;
    markMobile(current);
    if (current === sections.length) orderButton?.setAttribute('aria-current', 'location');
    else orderButton?.removeAttribute('aria-current');
    for (const [i, link] of [...links.children].entries()) {
      if (i === current) link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    }
  }
  locate();
  window.addEventListener('scroll', locate, {passive:true});
  window.addEventListener('resize', locate);
  if (site.products.length) {
    navigation.insertAdjacentHTML('afterbegin', `<button type="button" id="find-products"
      aria-label="পণ্য খুঁজুন" aria-haspopup="dialog">${icon('search')}</button>`);
    productFinder(navigation.firstElementChild);
  }
}

// The smaller arch follows the second gallery photo of the featured set.
// Only link to products that are currently published in the shop.
function dressPortrait(portrait, hero) {
  const primary = site.products.find(p => p.images.includes(hero.image) || p.cover === hero.image);
  const mainImage = portrait.querySelector('.hero-image');
  if (primary) {
    const link = document.createElement('a');
    link.href = '/' + primary.slug;
    mainImage.alt = primary.name;
    mainImage.replaceWith(link);
    link.append(mainImage);
  }
  const others = site.products.filter(p => p !== primary && p.cover !== hero.image);
  const featured = others.find(p => p.slug === 'tashfiya-set') || others[0];
  if (!featured) return;
  const photo = featured.images[1] || featured.cover;
  portrait.insertAdjacentHTML('beforeend', `<a class="companion" href="/${esc(featured.slug)}">
    <img src="${esc(photo === hero.image ? featured.cover : photo)}" alt="${esc(featured.name)}" width="230" height="320">
    <span>${icon('arrow')}</span></a>`);
}

function home() {
  document.body.classList.add('store-home');
  const fragment = document.querySelector('#home').content.cloneNode(true);
  const find = selector => fragment.querySelector(selector);
  fragment.querySelectorAll('[data-copy]').forEach(node => {
    node.textContent = (node.closest('.hero') ? site.hero : site.collection)[node.dataset.copy];
  });
  if (site.showHero) {
    const h = site.hero;
    find('.hero-image').alt = h.eyebrow;
    find('.hero-image').src = h.image;
    find('[data-copy="primary"]').insertAdjacentHTML('beforeend', icon('arrow'));
    if (!hasReviews) find('.outline').remove();
    dressPortrait(find('.portrait'), h);
    find('.outline')?.insertAdjacentHTML('afterbegin', icon('message'));
    find('.avatars').innerHTML = h.avatars.map(url => `<img src="${esc(url)}" alt="" width="48" height="48">`).join('');
    if (!h.social) find('.social').remove();
  } else {
    find('.hero').remove();
    const heading = find('#products h2');
    const title = document.createElement('h1');
    title.append(...heading.childNodes);
    heading.replaceWith(title);
  }
  if (site.showBenefits && site.benefits.length) {
    find('.benefits').innerHTML = site.benefits.map(b => `
      <div><span>${icon(b.icon)}</span><h3>${esc(b.title)}</h3><p>${esc(b.text)}</p></div>`).join('');
  } else find('.benefits').remove();
  find('.catalog').innerHTML = site.products.map(card).join('') || '<p>নতুন কালেকশন শিগগিরই আসছে।</p>';
  main.replaceChildren(fragment);
  main.insertAdjacentHTML('beforeend', reviews(site, '#products') + contact(site));
}

const pixel = storefrontPixel(metaPurchase);
const ui = {esc, icon, money, bn, wa, contact, reviews, shopping, pixel, productEvent};
if (site.showOrder && site.products.length) {
  document.querySelector('#navigation').innerHTML =
    `<a class="btn" href="${product ? '#order' : '#products'}">${icon('bag')}${esc(site.headerButton)}</a>`;
}
if (product) {
  document.body.classList.add('store-detail');
  main.innerHTML = renderDetail(site, product, revision, ui);
  const portrait = main.querySelector('.pd-strip .pd-window');
  if (portrait) portrait.append(document.querySelector('#home').content.querySelector('.glints').cloneNode(true));
} else home();
if (site.showOrder && site.products.length) ui.saved = savedProducts();
if (product) initDetail(site, product, revision, ui);
const banner = main.querySelector('.hero, .pd-showcase');
if (banner) banner.prepend(document.querySelector('#garden').content.cloneNode(true));
storefrontHeader();
if (!product) animateHome();
if (hasReviews) bindReviews();
if (site.showFooter) {
  const footer = document.querySelector('#footer');
  footer.hidden = false;
  footer.innerHTML = `<div class="footer-brand">
      <a href="/"><img src="${esc(site.logo)}" width="32" height="44" alt=""><h3>${esc(site.brand)}</h3></a>
      <p>${esc(site.footerTagline)}</p>
      <a href="/order/track" class="footer-track">${icon('tracking')}অর্ডার ট্র্যাক করুন</a>
    </div>
    <a class="developer-credit" href="https://wa.me/601166225240" target="_blank" rel="noopener noreferrer"
       aria-label="ডেভেলপার rayhanbiswasbd-এর সঙ্গে WhatsApp-এ কথা বলুন">
      <strong>rayhanbiswasbd</strong>
    </a>
    <p>© ${new Date().toLocaleString('bn-BD', {year:'numeric'})} ${esc(site.copyright)}</p>`;
}
// Keep the chat shortcut clear of the order form and action buttons on narrow screens.
function keepChatClear(link) {
  const inline = document.querySelector('.pd-ask');
  if (inline) {
    new IntersectionObserver(([entry]) => {
      link.classList.toggle('inline-visible', entry.isIntersecting);
    }, {rootMargin: '-90px 0px 0px'}).observe(inline);
  }
  let watcher;
  const observe = () => {
    watcher?.disconnect();
    const overlapping = new Set();
    const dock = document.getElementById('mobile-nav').offsetHeight;
    watcher = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) overlapping.add(entry.target);
        else overlapping.delete(entry.target);
      }
      link.classList.toggle('obscured', overlapping.size > 0);
    }, {rootMargin: `-${Math.max(innerHeight - dock - 86,0)}px 0px -${dock}px -${Math.max(innerWidth - 86,0)}px`});
    document.querySelectorAll('main .btn, .hero-text h1, .hero-text .introduction, .pd-order, .product-name, .review-track, .benefits h3, .benefits p, .companion, .pd-pick, .pd-dots, .pd-window, #footer > p').forEach(element => watcher.observe(element));
  };
  observe();
  window.addEventListener('resize', observe);
}
if (site.showFloating && site.phone) {
  document.body.insertAdjacentHTML('beforeend', `<a class="floating" aria-label="হোয়াটসঅ্যাপে যোগাযোগ করুন" ${contactLink}>${icon('whatsapp')}</a>`);
  keepChatClear(document.querySelector('.floating'));
}
if (['#reviews','#products','#order','#contact','#details'].includes(location.hash)) {
  document.fonts.ready.then(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({behavior:'instant'}));
}
