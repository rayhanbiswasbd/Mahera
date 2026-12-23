'use strict';

const app = document.querySelector('#app');
const notice = document.querySelector('#notice');
const bn = n => Number(n).toLocaleString('bn-BD');
const money = n => '৳' + bn(n);
const esc = text => String(text ?? '').replace(/[&<>"']/g,
  c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
const icons = {
  partial:'M3 7l9-4 9 4-9 5-9-5zm0 0v10l9 5 9-5V7M12 12v10M7 5l9 5v5',
  returnAnalytics:'M3 3v17h18M7 16v-4m5 4V8m5 8v-5m4-8-5 4-4-3-5 4',
  campaigns:'M3 3v17h18M7 15l4-5 4 3 6-8m-5 0h5v5',
  utm:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 6a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  productProfit:'M3 7l9-5 9 5-9 5zM3 7v10l9 5V12m9-5v5m-5 9 6-6m-5 0h5v5',
  backups:'M4 5a8 8 0 1 1-1 10M3 4v5h5M12 7v5l3 2',
  metaPixel:'M9 3H4a1 1 0 0 0-1 1v5m12-6h5a1 1 0 0 1 1 1v5M3 15v5a1 1 0 0 0 1 1h5m12-6v5a1 1 0 0 1-1 1h-5M8 8h8v8H8z',
  facebookAds:'M3 10v4a1 1 0 0 0 1 1h4l11 4V5L8 9H4a1 1 0 0 0-1 1ZM8 9v6m-3 0 2 6h4l-2-5M22 10v4',
  fraud:'M12 2 3 6v6c0 5 6 9 9 10 3-1 9-5 9-10V6zM8 12l3 3 5-6',
  coupons:'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM9 15l6-6M9 9h.1M15 15h.1',
  returns:'M3 7l9-4 9 4v10l-9 4-4-2M3 7l9 4 9-4M12 11v10M2 15h6m-3-3 3 3-3 3',
  sales:'M3 3v18h18M7 16v-5m5 5V5m5 11V8',
  customers:'M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 21v-2a6 6 0 0 1 6-5h2a6 6 0 0 1 6 5v2M17 4a4 4 0 0 1 0 7m1 4q4 1 4 6',
  notifications:'M18 10a6 6 0 1 0-12 0c0 6-3 6-3 8h18c0-2-3-2-3-8M10 21q2 2 4 0M12 2v2',
  install:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  stock:'M3 3h7v8H3zM14 3h7v8h-7zM3 15h18v6H3zM6 7h1m10 0h1M10 18h4',
  purchases:'M3 5h18v16H3zM3 10h18M8 2v6m8-6v6M9 15h6m-3-3v6',
  expenses:'M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6m-6 4h6m-6 4h3',
  profit:'M3 3v18h18M6 15l5-5 3 3 7-8m-6 0h6v6',
  payments:'M3 6h18v13H3zM3 10h18M7 15h3m5 0h2',
  steadfast:'M3 6h11v11H6M3 10h4m-5 4h4M14 9h4l4 5v3h-2m-6 0h2M10 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0m10 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  sidebar:'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5zm5-2v18m8-12-3 3 3 3',
  phone:'M5 3h4l2 5-3 2c1 3 3 5 6 6l2-3 5 2v4c0 2-2 2-4 2A17 17 0 0 1 3 7c0-2 0-4 2-4Z',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  palette:'M12 3a9 9 0 1 0 0 18c2 0 2-2 1-3s-1-3 1-3h3a4 4 0 0 0 4-4c0-4-4-8-9-8M7 11h.4M10 7.5h.4M15 8h.4',
  layers:'m3 7 9-5 9 5-9 5-9-5m0 5 9 5 9-5m-18 5 9 5 9-5',
  bar:'M3 10h18v5H3zM13 10v5M6 12.5h4',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 16v-5m0-3v.2',
  returnArrow:'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-4',
  eye:'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  eyeOff:'M3 3l18 18M5 6.5Q3 8 2 12q6 9 14 6M9 5q8-2 13 7l-3 4M10 10a3 3 0 0 0 4 4',
  dashboard: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  diagonal: 'M6 18 18 6M6 6h12v12',
  right: 'm9 6 6 6-6 6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  wallet: 'M4 6h15a2 2 0 0 1 2 2v11H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2l12-2v4m4 5h-6v4h6',
  date: 'M4 5h16v16H4zM8 3v4M16 3v4M4 10h16',
  manual: 'M4 7h16v14H4zM8 9V6a4 4 0 0 1 8 0v3M9 14h6m-3-3v6',
  globe:'M2 12h20M12 2C6 7 6 17 12 22 18 17 18 7 12 2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  checklist:'M9 5h12M9 12h12M9 19h12M2 5l2 2 3-4M2 12l2 2 3-4M2 19l2 2 3-4',
  chat:'M4 17a9.5 9.5 0 1 1 3.3 3L2 21.5Z M8 8q1 6 8 8l1-2-2-1-1 1m-4-4 1-1-2-2-1 1',
  sticker:'M3 3h18v11l-7 7H3zM14 21v-7h7M7 7v4m3-4v4m3-4v4m4-4v4',
  print:'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1',
  orders: 'M4 7h16v14H4zM8 9V6a4 4 0 0 1 8 0v3',
  products: 'M3 7l9-5 9 5v10l-9 5-9-5V7l9 5 9-5m-9 5v10M8 5l9 5',
  home: 'M3 10l9-8 9 8v11h-6v-7H9v7H3z',
  copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
  detail: 'M4 3h16v18H4zM8 7h8M8 12h8M8 17h4',
  slides: 'M5 4h14v16H5zM1 8v8M23 8v8M10 9l5 3-5 3z',
  contact: 'M3 4h18v13H9l-6 4V4M7 9h10M7 13h6',
  checkout: 'M2 4h3l3 12h11l3-9H6M10 20h.1M18 20h.1',
  site: 'M3 6h5m5 0h8M3 18h9m5 0h4M8 4h5v4H8zM12 16h5v4h-5z',
  password: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  newTab: 'M14 3h7v7M21 3L10 14M9 4H4v16h16v-5',
  logout: 'M10 3H4v18h6M10 12h11m-5-5 5 5-5 5',
  save: 'M4 12l5 5L20 6', menu: 'M3 6h18M3 12h18M3 18h18', close:'M5 5l14 14M5 19L19 5',
  add: 'M12 4v16M4 12h16', up:'M6 15l6-6 6 6', down:'M6 9l6 6 6-6', back:'M10 5l-7 7 7 7M3 12h18',
  remove: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  upload: 'M12 16V3M6 9l6-6 6 6M4 15v6h16v-6',
  photo: 'M3 4h18v16H3zM3 17l5-6 5 5 3-3 5 5M15 8h.1',
  edit: 'M4 16L17 3l4 4-13 13H4zM14 6l4 4',
  refresh: 'M20 11a8 8 0 1 0-1 5M20 4v7h-7'
};
const icon = key => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[key]}"/></svg>`;
const businessPages = {
  stock:'স্টক', purchases:'ক্রয়', expenses:'খরচ', profit:'লাভ-ক্ষতি', payments:'কুরিয়ার পেমেন্ট'
};
const reportPages = {
  sales:'সেলস রিপোর্ট', customers:'কাস্টমার', notifications:'নোটিফিকেশন',
  coupons:'কুপন ও ছাড়', returns:'রিটার্ন ও এক্সচেঞ্জ'
};
const sections = {
  ...reportPages,
  ...businessPages,
  dashboard:'ড্যাশবোর্ড', facebookAds:'Facebook Ads', metaPixel:'Pixel ও CAPI',
  campaigns:'ক্যাম্পেইন রিপোর্ট', utm:'UTM ট্র্যাকিং', productProfit:'পণ্যভিত্তিক লাভ', backups:'ব্যাকআপ ও রিস্টোর',
  partial:'আংশিক ডেলিভারি', returnAnalytics:'রিটার্ন ও বাতিলের রিপোর্ট', orders:'অর্ডার', manual:'নতুন অর্ডার', products:'পণ্য', steadfast:'Steadfast কুরিয়ার', fraud:'ফ্রড চেক', home:'হোমপেজ', detail:'পণ্যের পেজ', slides:'স্লাইড সেটিংস', contact:'রিভিউ ও যোগাযোগ',
  checkout:'অর্ডার ফর্ম', site:'সাইট ও ব্র্যান্ড', password:'পাসওয়ার্ড'
};
const statuses = {new:'নতুন', confirmed:'নিশ্চিত', shipped:'পাঠানো হয়েছে', delivered:'ডেলিভারি হয়েছে', cancelled:'বাতিল', partial:'আংশিক ডেলিভারি', preorder:'প্রি-অর্ডার',
  rts:'পাঠানোর জন্য প্রস্তুত', pending_return:'রিটার্ন অপেক্ষমাণ', returned:'ফেরত এসেছে',
  pending_cancel:'বাতিল অপেক্ষমাণ', lost:'হারিয়েছে'};
let session, saved, revision, draft, dirty = false, busy = false, noticeTimer;
let view = 'dashboard', editing = -1;
let search = {q:'', status:'', page:1};
let orders = [], queryId = 0;

function notify(message, error = false) {
  clearTimeout(noticeTimer);
  notice.className = error ? 'bad' : '';
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = setTimeout(() => notice.hidden = true, error ? 7500 : 3500);
}

async function api(route, payload, background = false) {
  const init = {cache:'no-store', headers:{Accept:'application/json'}};
  if (background) init.headers['X-Admin-Background'] = '1';
  if (payload !== undefined) {
    init.method = 'POST';
    init.headers['X-CSRF-Token'] = session.csrf;
    if (payload instanceof FormData) init.body = payload;
    else {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(payload);
    }
  }
  let response;
  try { response = await fetch('/api/' + route, init); }
  catch { throw new Error('ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'); }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    if (!background && response.status === 401 && session?.authenticated && route !== 'password') {
      location.reload();
    }
    const error = new Error(result?.error || 'সার্ভার সাড়া দেয়নি। আবার চেষ্টা করুন।');
    error.status = response.status;
    throw error;
  }
  return result;
}

function setDirty(value) {
  dirty = value;
  const save = document.querySelector('#save');
  if (save) {
    save.disabled = !value;
    const state = document.querySelector('#state');
    state.classList.toggle('unsaved', value);
    const message = value ? 'পরিবর্তন সেভ হয়নি' : 'সব পরিবর্তন সেভ আছে';
    if (state.textContent !== message) state.textContent = message;
  }
}

function confirmLeave() {
  return !dirty || confirm('সেভ না করা পরিবর্তনগুলো বাতিল করে চলে যাবেন?');
}

window.addEventListener('beforeunload', event => {
  if (dirty || busy) {
    event.preventDefault();
    event.returnValue = true;
  }
});

const logoUrl = (url, compact = false) => url === '/assets/logo.svg'
  ? url + '?v=2' + (compact ? '#mark' : '') : url;
const brand = () => `<div class="brand"><img src="${esc(logoUrl(saved?.logo || '/assets/logo.svg', true))}" alt="">
  <div><b>${esc(saved?.brand || 'Mahera')}</b><span>অ্যাডমিন প্যানেল</span></div></div>`;
const password = (name, label, auto = 'new-password', required = true) => `<label class="col">${label}
  <input type="password" autocomplete="${auto}" ${required?'required':''} minlength="10" maxlength="128" name="${name}"></label>`;
const newPassword = (required=true) => `${password('password','নতুন পাসওয়ার্ড (কমপক্ষে ১০ অক্ষর)','new-password',required)}
  ${password('repeat','নতুন পাসওয়ার্ড আবার লিখুন','new-password',required)}`;
const authError = '<p id="error" role="alert" class="error" lang="bn" hidden></p>';
const ownerFields = (owner={}) => `<label class="col">অ্যাডমিন ইউজারনেম
    <input name="username" required autocomplete="username" autocapitalize="none" spellcheck="false"
      minlength="3" maxlength="64" value="${esc(owner.username)}" aria-describedby="ownerFormat">
    <small id="ownerFormat">ইংরেজি অক্ষর বা সংখ্যা দিয়ে শুরু করুন। ডট, হাইফেন ও আন্ডারস্কোরসহ ৩–৬৪ অক্ষর।</small></label>
  <label class="col">লগইন ইমেইল (ঐচ্ছিক)
    <input name="email" type="email" autocomplete="email" autocapitalize="none" spellcheck="false"
      maxlength="254" value="${esc(owner.email)}"></label>`;

const rememberedOwnerKey = 'mahera.ownerLogin';
function rememberOwner(identifier) {
  try {
    if (identifier) localStorage.setItem(rememberedOwnerKey,identifier);
    else localStorage.removeItem(rememberedOwnerKey);
  } catch { /* Private browsing may disable local storage. */ }
}

function authView() {
  document.title = 'Mahera | অ্যাডমিন প্যানেল';
  syncAlerts(null);
  if (session.setupRequired) {
    app.innerHTML = `<main class="center" id="main"><div class="auth-shell">
      <form id="auth" method="post" class="auth stack"><div class="auth-band">${brand()}${icon('password')}</div>
        <div><h1>অ্যাডমিন সেটআপ</h1>
        <p class="muted">সার্ভারের storage/setup-key.txt ফাইলের একবার ব্যবহারযোগ্য কোড দিন।</p></div>
        <label class="col">সেটআপ কোড<input name="key" required autocomplete="off" spellcheck="false"></label>
        ${ownerFields()}${newPassword()}${authError}
        <button class="primary" type="submit">অ্যাকাউন্ট সেট করুন ${icon('right')}</button>
        <a class="auth-back" href="/">${icon('back')} দোকানে ফিরুন</a>
      </form>
      <button type="button" data-install>${icon('install')} অ্যাপ ইনস্টল করুন</button>
    </div></main>`;
    return;
  }

  document.title = 'Login | Mahera Admin';
  app.innerHTML = `<main id="main" class="login-scene" lang="en">
    <div class="login-frame">
      <form id="auth" method="post" class="login-card" aria-labelledby="loginTitle">
        <h1 id="loginTitle">Login</h1>
        <div class="login-field">
          ${icon('user')}
          <input required name="username" aria-label="Username or email" placeholder="Username or email"
            autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254">
        </div>
        <div class="login-field">
          ${icon('password')}
          <input required type="password" name="password" id="loginPassword" autocomplete="current-password"
            aria-label="Password" placeholder="Password" maxlength="128">
          <button type="button" class="login-eye" aria-label="Show password" aria-controls="loginPassword"
            aria-pressed="false">${icon('eye')}</button>
        </div>
        <label class="login-remember" title="Save only the username or email on this device">
          <input type="checkbox" id="rememberOwner" aria-label="Remember my username or email on this device"> Remember me
        </label>
        ${authError}
        <button type="submit" class="login-submit">Login</button>
        <a class="login-shop" href="/">Back to <strong>Mahera Store</strong></a>
        <button type="button" class="login-install" data-install>${icon('install')} Install app</button>
      </form>
      <div class="login-brand"><i aria-hidden="true"></i><span>Mahera<strong>Admin</strong></span></div>
    </div>
  </main>`;
  const form = document.getElementById('auth');
  const remember = document.getElementById('rememberOwner');
  try {
    const username = localStorage.getItem(rememberedOwnerKey);
    if (username) {
      form.elements.username.value = username;
      remember.checked = true;
    }
  } catch { /* Login works without remembering the identifier. */ }
  remember.onchange = ()=>{if (!remember.checked) rememberOwner('');};
  const reveal = form.querySelector('.login-eye');
  reveal.onclick = ()=>{
    const field = form.elements.password;
    const visible = field.type==='password';
    field.type = visible ? 'text' : 'password';
    reveal.setAttribute('aria-pressed',String(visible));
    reveal.setAttribute('aria-label',visible?'Hide password':'Show password');
    reveal.innerHTML = icon(visible?'eyeOff':'eye');
  };
}

function passwordView() {
  return `<form id="password" method="post" class="box stack">
    <div class="box-heading">${icon('password')}<div><h2>লগইন তথ্য ও পাসওয়ার্ড</h2>
      <p class="muted small">ইউজারনেম অথবা এখানে সেভ করা ইমেইলের সঙ্গে পাসওয়ার্ড দিয়ে লগইন করুন।</p></div></div>
    ${ownerFields(session.owner)}
    ${password('current','বর্তমান পাসওয়ার্ড','current-password')}
    <p class="muted small">পাসওয়ার্ড আগেরটাই রাখতে চাইলে নিচের দুটি ঘর খালি রাখুন। সেভ করলে অন্য ডিভাইসগুলোতে আবার লগইন করতে হবে।</p>
    ${newPassword(false)}${authError}
    <div><button class="primary" type="submit">${icon('save')} সেভ করুন</button></div>
  </form>`;
}

async function load() {
  session = await api('session');
  if (!session.authenticated) return authView();
  ({site:saved, revision} = await api('admin/site'));
  openCurrentPage();
}

function toggleMenu(open) {
  document.body.classList.toggle('menu', open);
  document.querySelector('.shell').inert = open;
  document.querySelector('#openMenu').setAttribute('aria-expanded', String(open));
  document.getElementById(open ? 'closeMenu' : 'openMenu').focus();
  if (open) revealActiveLink();
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.querySelector('dialog[open]') && document.body.classList.contains('menu')) toggleMenu(false);
});
const mobileSidebar = matchMedia('(max-width:840px)');
mobileSidebar.addEventListener('change', () => {
  // A queued resize event must not dismiss a menu just opened on a small screen.
  if (!mobileSidebar.matches && document.body.classList.contains('menu')) toggleMenu(false);
  if (!mobileSidebar.matches) revealActiveLink();
});

// Route names are allowlisted by public/index.php. Search values stay in memory.
const pagePaths = {
  ...Object.fromEntries(Object.keys(reportPages).map(key=>[key,'/admin/'+key])),
  ...Object.fromEntries(Object.keys(businessPages).map(key=>[key,'/admin/'+key])),
  dashboard:'/admin', manual:'/admin/new-order', web:'/admin/web-orders',
  fulfillment:'/admin/orders', orders:'/admin/all-orders', products:'/admin/products',
  steadfast:'/admin/steadfast', fraud:'/admin/fraud-check', facebookAds:'/admin/facebook-ads', metaPixel:'/admin/meta-pixel',
  campaigns:'/admin/campaigns', utm:'/admin/utm', productProfit:'/admin/product-profit', backups:'/admin/backups',
  partial:'/admin/partial', returnAnalytics:'/admin/return-analytics',
  home:'/admin/home', detail:'/admin/product-page',
  slides:'/admin/slides', contact:'/admin/contact', checkout:'/admin/checkout',
  site:'/admin/site', password:'/admin/password'
};
const pageLabels = {...sections, manual:'New Order', web:'Web Order List',
  fulfillment:'Order List', orders:'সব অর্ডার'};
const pageIcons = {manual:'add',web:'globe',fulfillment:'checklist',checkout:'manual'};
const menuLabels = {...pageLabels, manual:sections.manual, web:'ওয়েব অর্ডার', fulfillment:'অনুমোদিত অর্ডার'};
let pageIndex = history.state?.adminIndex ?? 0;
const sidebarKey = 'mahera.admin.sidebarCollapsed';
let collapsed = false;
try { collapsed = localStorage.getItem(sidebarKey) === '1'; } catch { /* Session-only preference. */ }

function canAccess(page) {
  return session?.authenticated && Object.hasOwn(pagePaths,page);
}

function pageFromUrl() {
  const path = location.pathname.replace(/\/$/,'');
  return Object.keys(pagePaths).find(key=>pagePaths[key]===path) || 'dashboard';
}

function activePage() {
  if (view !== 'orders') return view;
  if (search.origin === 'web') return 'web';
  return search.fulfillment ? 'fulfillment' : 'orders';
}

function showPage(page, index = -1, nextSearch = null) {
  if (!canAccess(page)) {
    page = 'dashboard';
    history.replaceState({adminIndex:pageIndex},'',pagePaths.dashboard);
  }
  view = ['web','fulfillment','orders'].includes(page) ? 'orders' : page;
  if (view === 'orders') search = nextSearch ?? orderSearch(page==='web',page==='fulfillment');
  notice.hidden = true;
  editing = index;
  dirty = false;
  draft = reportPages[view] || businessPages[view] || ['dashboard','orders','manual','password','steadfast','fraud','facebookAds','metaPixel','campaigns','utm','productProfit','backups','partial','returnAnalytics'].includes(view)
    ? null : structuredClone(saved);
  renderPage(view==='returns' ? nextSearch?.orderId : undefined, view==='manual' ? nextSearch?.repeatOrder : undefined);
  window.scrollTo(0,0);
  document.querySelector('#main').focus({preventScroll:true});
}

function openCurrentPage() {
  const page = pageFromUrl();
  history.replaceState({adminIndex:pageIndex},'',pagePaths[page]);
  showPage(page);
  setTimeout(pollFraudRetries,1500);
}

function navigate(page, index = -1, nextSearch = null) {
  if (busy || !canAccess(page) || !confirmLeave()) return;
  if (page !== activePage()) history.pushState({adminIndex:++pageIndex},'',pagePaths[page]);
  showPage(page,index,nextSearch);
}

window.addEventListener('popstate',event=>{
  const next = event.state?.adminIndex;
  if (!Number.isInteger(next) || next===pageIndex) return;
  if (busy || (session?.authenticated && !confirmLeave())) {
    history.go(pageIndex-next);
    return;
  }
  pageIndex = next;
  if (session?.authenticated && saved) showPage(pageFromUrl());
});

function updateSidebar() {
  const toggle = document.getElementById('collapseSidebar');
  const label = collapsed ? 'Expand' : 'Collapse';
  app.classList.toggle('sidebar-compact',collapsed);
  toggle.setAttribute('aria-expanded',String(!collapsed));
  toggle.setAttribute('aria-label',label);
  toggle.querySelector('span').textContent = label;
}

function sidebarLink(key) {
  if (!canAccess(key)) return '';
  const label = menuLabels[key];
  return `<a class="btn" href="${pagePaths[key]}" data-view="${key}" aria-label="${label}"
      ${key===activePage() ? 'aria-current="page"' : ''}>${icon(pageIcons[key] || key)}<span>${label}</span>${key==='notifications'?'<b data-alert-count hidden></b>':''}</a>`;
}

function sidebarGroup(id, label, symbol, pages) {
  const links = pages.map(sidebarLink).join('');
  if (!links) return '';
  return `<div class="nav-group">
    <button type="button" data-nav-group="${id}" aria-controls="nav-${id}" aria-expanded="${pages.includes(activePage())}">
      ${icon(symbol)}<span>${label}</span>${icon('right')}
    </button>
    <div class="nav-links" id="nav-${id}">${links}</div>
  </div>`;
}

function setSidebarGroup(open) {
  for (const button of document.querySelectorAll('#sidebar [data-nav-group]')) {
    button.setAttribute('aria-expanded', String(button===open));
  }
}

// Keep scrolling inside the menu. Prefer showing the whole group when it fits.
function revealSidebarItem(item) {
  const nav = item.closest('nav');
  if (!nav?.clientHeight) return;
  const group = item.closest('.nav-group');
  const bounds = nav.getBoundingClientRect();
  const target = group && (item.matches('button') || group.offsetHeight <= nav.clientHeight) ? group : item;
  const rect = target.getBoundingClientRect();
  if (rect.top < bounds.top || rect.height > bounds.height) nav.scrollTop += rect.top - bounds.top;
  else if (rect.bottom > bounds.bottom) nav.scrollTop += rect.bottom - bounds.bottom;
}

function revealActiveLink() {
  const active = document.querySelector('#sidebar nav [aria-current=page]');
  if (!active) return;
  const group = active.closest('.nav-group');
  if (group) setSidebarGroup(group.querySelector('[data-nav-group]'));
  revealSidebarItem(active);
}

function reportLinks() {
  return `<section class="dash-panel shortcuts report-links">
    <div class="panel-head"><h2>রিপোর্ট ও গ্রাহক</h2></div>
    ${Object.keys(reportPages).map(key=>`<button type="button" data-view="${key}">
      <i>${icon(pageIcons[key] || key)}</i>${pageLabels[key]}${icon('right')}</button>`).join('')}
    <button type="button" data-install><i>${icon('install')}</i>অ্যাপ ইনস্টল করুন${icon('right')}</button>
  </section>`;
}

function renderPage(returnOrderId = '', repeatOrder) {
  document.body.classList.remove('menu');
  const title = editing < 0 ? sections[view] : draft.products[editing].name || 'নতুন পণ্য';
  document.title = `${pageLabels[activePage()]} | ${saved.brand} Admin`;
  const tools = view === 'dashboard' ? `
    <button id="refreshDashboard" type="button" class="icon" title="রিফ্রেশ" aria-label="ড্যাশবোর্ড রিফ্রেশ করুন">${icon('refresh')}</button>
    <a class="btn primary visit" href="/" target="_blank" rel="noopener" aria-label="দোকান দেখুন">${icon('newTab')}<span>দোকান দেখুন</span></a>` : '';
  const save = `<button class="primary" id="save" form="editor">${icon('save')} সেভ করুন</button>`;
  app.innerHTML = `<div class="shade" data-menu="close"></div>
    <aside id="sidebar">
      <div class="row between"><div class="grow">${brand()}</div>
        <button type="button" class="icon mobile" id="closeMenu" data-menu="close" aria-label="মেনু বন্ধ করুন">${icon('close')}</button></div>
      <div class="sidebar-date dash-date">${icon('date')}<time></time></div>
      <nav aria-label="অ্যাডমিন মেনু">
        ${sidebarLink('dashboard')}
        ${sidebarLink('notifications')}
        <div class="order-links" role="group" aria-label="অর্ডার">
          ${['manual','web','fulfillment'].map(sidebarLink).join('')}
        </div>
        ${sidebarLink('orders')}
        <span class="nav-caption">ব্যবস্থাপনা</span>
        ${sidebarGroup('catalog','পণ্য ও অফার','products',['products','coupons'])}
        ${sidebarGroup('delivery','কুরিয়ার ও রিটার্ন','steadfast',['steadfast','partial','returns','returnAnalytics','fraud'])}
        ${sidebarGroup('reports','রিপোর্ট ও গ্রাহক','sales',['sales','customers','facebookAds','campaigns','utm','metaPixel'])}
        ${sidebarGroup('accounts','স্টক ও হিসাব','wallet',[...Object.keys(businessPages),'productProfit'])}
        ${sidebarGroup('settings','দোকানের সেটিংস','site',['home','detail','slides','contact','checkout','site','backups'])}
      </nav>
      <div class="bottom">${sidebarLink('password')}
        <button type="button" class="btn" data-install aria-label="অ্যাপ ইনস্টল করুন">${icon('install')}<span>অ্যাপ ইনস্টল</span></button>
        <a class="btn" href="/" target="_blank" rel="noopener" aria-label="দোকান দেখুন">${icon('newTab')}<span>দোকান দেখুন</span></a>
        <button type="button" id="logout" aria-label="লগআউট">${icon('logout')}<span>লগআউট</span></button>
      </div>
    </aside>
    <div class="shell${view==='orders' ? ' orders-open' : ''}">
      <header><div class="row">
        <button type="button" class="icon" id="collapseSidebar" aria-controls="sidebar">${icon('sidebar')}<span aria-hidden="true"></span></button>
        <button type="button" id="openMenu" class="icon mobile" data-menu="open" aria-expanded="false" aria-controls="sidebar" aria-label="মেনু খুলুন">${icon('menu')}</button>
        ${view === 'orders' ? '' : `<div class="grow"><h1>${esc(title)}</h1>${draft ? '<small id="state" role="status"></small>' : ''}</div>`}
        ${view==='orders' ? `<button class="list-search" id="focusSearch">${icon('search')} Search</button>` : ''}
        <button id="alertBell" type="button" class="icon" aria-label="নোটিফিকেশন">
          ${icon('notifications')}<b data-alert-count hidden></b></button>
        ${view==='orders' ? `<div class="list-profile"><span>${icon('user')}</span><strong>${esc(saved.brand)}<small>Admin</small></strong>
          <button type="button" id="listLogout">Logout</button></div>` : ''}
        ${draft ? save : tools}
      </div></header>
      <main id="main" class="content" tabindex="-1">${draft ? '<form id="editor" class="stack"></form>' :
        view==='notifications' ? '<div id="alerts"></div>' :
        view==='partial' ? '<div id="partial"></div>' :
        view==='returnAnalytics' ? '<div id="returnAnalytics"></div>' :
        view==='campaigns' ? '<div id="campaigns"></div>' :
        view==='utm' ? '<div id="utm"></div>' :
        view==='productProfit' ? '<div id="productProfit"></div>' :
        view==='backups' ? '<div id="backups"></div>' :
        view==='metaPixel' ? '<div id="metaPixel"></div>' :
        view==='facebookAds' ? '<div id="facebookAds"></div>' :
        view==='fraud' ? '<div id="fraudPage"></div>' :
        view==='coupons' ? '<div id="coupons"></div>' :
        view==='returns' ? '<div id="returns"></div>' :
        reportPages[view] ? '<div id="insights"></div>' :
        businessPages[view] ? '<div id="business"><p role="status">হিসাব লোড হচ্ছে…</p></div>' :
        view === 'manual' ? '<div id="manual"></div>' :
        view === 'steadfast' ? '<div id="courier"><p role="status">সংযোগের তথ্য লোড হচ্ছে…</p></div>' :
        view === 'password' ? passwordView() : view === 'dashboard'
          ? '<div id="dashboard"><p role="status">অর্ডারের হিসাব লোড হচ্ছে…</p></div>' : ordersView()}</main>
    </div>`;
  const today = document.querySelector('.sidebar-date time');
  today.dateTime = new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Dhaka'});
  today.textContent = dashboardDate(today.dateTime,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  updateSidebar();
  revealActiveLink();
  if (draft) renderEditor();
  if (view === 'manual') mountManual(document.querySelector('#manual'),{
    site:saved, revision, onCreate:createFromAdmin, onFraud:showFraud, repeatOrder
  });
  syncAlerts('owner');
  if (view==='partial') mountPartial(document.getElementById('partial'));
  if (view==='returnAnalytics') mountReturnAnalytics(document.getElementById('returnAnalytics'));
  if (view==='campaigns') mountCampaigns(document.getElementById('campaigns'));
  if (view==='utm') mountUtm(document.getElementById('utm'));
  if (view==='productProfit') mountProductProfit(document.getElementById('productProfit'));
  if (view==='backups') mountBackups(document.getElementById('backups'));
  if (view==='metaPixel') mountMetaPixel(document.getElementById('metaPixel'));
  if (view==='facebookAds') mountFacebookAds(document.getElementById('facebookAds'));
  if (view==='dashboard' || view==='facebookAds') window.queueAdsSync?.();
  if (view==='fraud') mountFraud(document.getElementById('fraudPage'));
  if (view==='coupons') mountCoupons(document.getElementById('coupons'));
  if (view==='returns') mountReturns(document.getElementById('returns'),returnOrderId);
  if (view==='notifications') mountAlerts(document.getElementById('alerts'));
  if (view==='sales' || view==='customers') mountInsights(document.getElementById('insights'),view);
  if (businessPages[view]) mountBusiness(document.getElementById('business'),view);
  if (view === 'steadfast') loadCourier();
  if (view === 'orders') loadOrders();
  if (view === 'dashboard') loadDashboard();
}

const options = (list, current) => Object.entries(list).map(([key, label]) =>
  `<option value="${esc(key)}" ${current === key ? 'selected' : ''}>${esc(label)}</option>`).join('');

// The server supplies a complete Dhaka calendar, including days without orders.
const dashboardDate = (date, options) => new Date(date).toLocaleDateString('bn-BD',
  {timeZone:'Asia/Dhaka', ...options});
let chartDays = 7;

function orderChart(days) {
  const points = days.slice(-chartDays);
  const total = points.reduce((sum, day) => sum + day.count, 0);
  const ceiling = Math.max(4, Math.ceil(Math.max(...points.map(day=>day.count)) / 4) * 4);
  const ticks = [4,3,2,1,0].map(n =>
    `<div><span>${bn(n * ceiling / 4)}</span></div>`).join('');
  const bars = points.map(({date,count}, i) => {
    const full = dashboardDate(date,{day:'numeric',month:'short'});
    const label = chartDays === 7 ? dashboardDate(date,{weekday:'short'})
      : (i % 7 === 0 ? dashboardDate(date,{day:'numeric'}) : '');
    return `<div class="day" role="img" tabindex="${i===points.length-1 ? 0 : -1}" aria-label="${full}, ${bn(count)}টি অর্ডার">
      <i style="height:${count / ceiling * 100}%">${chartDays===7 && count && ceiling<1000 ? `<b aria-hidden="true">${bn(count)}</b>` : ''}</i>
      <span aria-hidden="true">${label}</span>
      <strong aria-hidden="true">${full} · ${bn(count)}টি</strong>
    </div>`;
  }).join('');
  return `<div class="chart-subtitle"><b>${bn(total)}টি অর্ডার</b>
    <span>${dashboardDate(points[0].date,{day:'numeric',month:'short'})} – ${dashboardDate(points.at(-1).date,{day:'numeric',month:'short'})}</span></div>
    <div class="plot" data-days="${chartDays}" style="--digits:${bn(ceiling).length}">
      <div class="axis" aria-hidden="true">${ticks}</div>
      <div class="bars" role="group" aria-label="দিনের অর্ডার দেখতে ডান ও বাম তীরচিহ্ন ব্যবহার করুন">${bars}</div>
      ${total ? '' : '<span class="no-points">এই সময়ে কোনো অর্ডার আসেনি</span>'}
    </div>`;
}

const workLabels = {
  today:'আজকের অর্ডার',dispatch:'পাঠানো বাকি',delivery:'ডেলিভারি বাকি',
  followup:'ফলোআপ বাকি',overdue:'সময় পেরিয়েছে',upcoming:'আগামী ফলোআপ',
  waitingReview:'পুরোনো অনিশ্চিত অর্ডার',waitingDispatch:'পাঠানো বাকি · ২ দিন বা বেশি',
  waitingDelivery:'পথে আছে · ৫ দিন বা বেশি',samePhone:'একই নম্বরে চলতি অর্ডার',scheduledDay:'দিনের ফলোআপ'
};
const isFollowUpList = key => ['followup','overdue','upcoming','scheduledDay'].includes(key);

function workSearch(key, date) {
  const sort = isFollowUpList(key) ? 'followUp' : key==='today' ? 'newest' : key==='samePhone' ? 'phone' : 'oldest';
  const filters = {...orderSearch(false,false),work:key,sort};
  if (key==='scheduledDay') {
    filters.workDate = date || document.getElementById('orders')?.dataset.day || document.querySelector('.sidebar-date time').dateTime;
  }
  return filters;
}

function workPanel(work, date) {
  const items = [
    ['today','orders','ওয়েব ও ম্যানুয়াল'],
    ['dispatch','checklist','নিশ্চিত ও প্রস্তুত'],
    ['delivery','steadfast','পাঠানো হয়েছে'],
    ['followup','phone',work.overdue ? bn(work.overdue)+'টির সময় পেরিয়েছে' : 'আজ পর্যন্ত']
  ];
  return `<section class="dash-panel daily-work" aria-labelledby="work-heading">
    <div class="work-title">
      <h2 id="work-heading">আজকের কাজ</h2>
      <time datetime="${esc(date)}">${dashboardDate(date,{weekday:'long',day:'numeric',month:'long'})}</time>
    </div>
    <button class="create-order" type="button" data-view="manual">${icon('add')} নতুন অর্ডার</button>
    <button type="button" data-work="upcoming">${icon('date')} আগামী ফলোআপ <b>${bn(work.upcoming)}</b> ${icon('right')}</button>
    <div class="work-grid">${items.map(([key,symbol,description])=>`
      <button type="button" data-work="${key}" class="${key==='followup' && work.overdue ? 'late' : ''}">
        <i>${icon(symbol)}</i><span>${workLabels[key]}</span><strong>${bn(work[key])}</strong>
        <small>${description}</small>
      </button>`).join('')}
    </div>
  </section>`;
}

function dashboardView({counts,deliveredValue,days,recent,steadfastConfigured,business,work,watch,daily}) {
  const businessStats = {
    stock:business.tracked ? (business.low ? bn(business.low)+'টি কম স্টক' : 'স্টক স্বাভাবিক') : 'মজুত লিখুন',
    purchases:'এই মাসে '+money(business.purchases),
    expenses:'এই মাসে '+money(business.expenses),
    profit:business.profit===null ? 'হিসাব অসম্পূর্ণ' : 'এই মাসে '+money(business.profit),
    payments:'পাওনা '+money(business.due)
  };
  const total = Object.values(counts).reduce((sum,count)=>sum+count,0);
  const published = saved.products.filter(product=>product.active).length;
  const stat = (key, glyph, label, value, hint, action) =>
    `<button type="button" class="metric ${key}" ${action}>
      <span class="metric-label">${icon(glyph)} ${label}</span>
      <strong${value.length>10 ? ' class="long-value"' : ''}>${value}</strong><span class="metric-foot">${hint}</span>
    </button>`;
  let offset = 0;
  const colors = {new:'var(--accent)',confirmed:'#1685c4',shipped:'#c67a16',delivered:'#0e9476',cancelled:'#8796ad',partial:'#ae4e99',preorder:'#957027',
    rts:'#007770',pending_return:'#bc641c',returned:'#7545bb',pending_cancel:'#db7f32',lost:'#ae3854'};
  const segments = [];
  const breakdown = Object.entries(statuses).filter(([key])=>!['rts','pending_return','returned','pending_cancel','lost'].includes(key) || counts[key]).map(([key,label])=>{
    const start = offset;
    if (total && counts[key]) {
      offset += counts[key] / total * 100;
      segments.push(`${colors[key]} ${start}% ${offset}%`);
    }
    return `<button type="button" data-orders="${key}">
      <i style="background:${colors[key]}"></i><span>${label}</span><b>${bn(counts[key])}</b></button>`;
  }).join('');
  const latest = recent.map(order=>{
    const photo = saved.products.find(p=>p.slug===order.slug)?.cover;
    const date = dashboardDate(order.createdAt,{day:'numeric',month:'short'});
    return `<button type="button" class="order-row" data-orders="" data-order-id="${esc(order.id)}">
      <span class="order-thumb">${preview(photo)}</span>
      <span class="order-product"><b>${esc(order.product)}</b><small>${esc(order.id)} · ${date}</small></span>
      <b class="order-amount">${money(order.total)}</b>
      <span class="order-state state-${esc(order.status)}">${esc(statuses[order.status])}</span>
      ${icon('right')}</button>`;
  }).join('');
  const links = [['products','পণ্য পরিচালনা'],['slides','স্লাইড সেটিংস'],['home','হোমপেজ সাজান'],['contact','রিভিউ ও যোগাযোগ']];
  if (!steadfastConfigured) links.push(['steadfast','Steadfast সংযোগ করুন']);
  return `<div class="dash-grid">
    ${workPanel(work, days.at(-1).date)}
    <div class="metrics" role="group" aria-label="দোকানের সারসংক্ষেপ">
      ${stat('all','orders','মোট অর্ডার',bn(total),'সব সময়ের','data-orders=""')}
      ${stat('awaiting','clock','অপেক্ষমাণ অর্ডার',bn(counts.new),'নিশ্চিত করার অপেক্ষায়','data-orders="new"')}
      ${stat('amount','wallet','ডেলিভারির মূল্য',money(deliveredValue),'সব সময়ের, চার্জসহ','data-orders="delivered"')}
      ${stat('catalogue','products','প্রকাশিত পণ্য',bn(published),'মোট ' + bn(saved.products.length) + 'টি পণ্য','data-view="products"')}
    </div>
    <section class="dash-panel recent">
      <div class="panel-head"><h2>সাম্প্রতিক অর্ডার</h2>
        <button type="button" class="see-orders" data-orders="">সব দেখুন ${icon('right')}</button></div>
      ${latest || `<div class="empty">${icon('orders')}<h3>এখনও কোনো অর্ডার আসেনি</h3>
        <p class="muted">অর্ডার এলে এখানে সর্বশেষ পাঁচটি দেখা যাবে।</p></div>`}
    </section>
    <section class="dash-panel trend">
      <div class="panel-head"><h2>অর্ডারের প্রবণতা</h2>
        <select id="range" aria-label="চার্টের সময়সীমা">${options({'7':'গত ৭ দিন','30':'গত ৩০ দিন'},String(chartDays))}</select>
      </div>
      <div id="trend-chart" aria-live="polite">${orderChart(days)}</div>
    </section>
    ${dailyAdsDashboard(daily)}
    ${orderWatchPanel(watch)}
    <section class="dash-panel order-status">
      <div class="panel-head"><h2>অর্ডারের অবস্থা</h2><small>সব সময়ের</small></div>
      <div class="status-grid">
        <div class="ring" aria-hidden="true" style="background:${total ? 'conic-gradient('+segments.join(',')+')' : 'var(--line)'}">
          <div><b>${bn(total)}</b><span>অর্ডার</span></div>
        </div>
        <div class="breakdown">${breakdown}</div>
      </div>
    </section>
    ${steadfastConfigured ? summaryPanel() : ''}
    <section class="dash-panel shortcuts business-links">
      <div class="panel-head"><h2>স্টক ও হিসাব</h2></div>
      ${Object.entries(businessPages).map(([key,label])=>
        `<button type="button" data-view="${key}"><i>${icon(key)}</i><span>${label}</span>
          <small class="${(key==='stock' && business.low) || (key==='profit' && business.profit<0) ? 'biz-negative':''}">${businessStats[key]}</small>${icon('right')}</button>`).join('')}
    </section>
    ${reportLinks()}
    <section class="dash-panel shortcuts store-links"><div class="panel-head"><h2>দোকান পরিচালনা</h2></div>
      ${links.map(([key,label])=>`<button type="button" data-view="${key}"><i>${icon(key)}</i>${label}${icon('right')}</button>`).join('')}
    </section>
  </div>`;
}

// Keep one tab stop in the chart regardless of the selected range.
app.addEventListener('keydown', event=>{
  const day = event.target.closest('.bars .day');
  if (!day || event.altKey || event.ctrlKey || event.metaKey) return;
  const target = {
    ArrowLeft:day.previousElementSibling, ArrowRight:day.nextElementSibling,
    Home:day.parentElement.firstElementChild, End:day.parentElement.lastElementChild
  }[event.key];
  if (target === undefined) return;
  event.preventDefault();
  if (!target) return;
  day.parentElement.querySelector('[tabindex="0"]').tabIndex = -1;
  target.tabIndex = 0;
  target.focus();
});

async function loadDashboard(refreshSite = false, background = false) {
  const panel = document.querySelector('#dashboard');
  const refresh = document.querySelector('#refreshDashboard');
  if (!panel || refresh.disabled) return;
  if (!background) {
    refresh.disabled = true;
    panel.setAttribute('aria-busy','true');
  }
  try {
    const [data, settings] = await Promise.all([api('dashboard',undefined,background), refreshSite ? api('admin/site') : null]);
    if (!panel.isConnected || (background && (refresh.disabled || busy || panel.querySelector('dialog[open]')))) return;
    if (settings) {
      ({site:saved, revision} = settings);
      document.querySelector('#sidebar .brand').outerHTML = brand();
    }
    const date = document.querySelector('.dash-date time');
    date.dateTime = data.days.at(-1).date;
    date.textContent = dashboardDate(date.dateTime,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
    // A focused filter or summary control should not freeze the other panels.
    const focused = background && panel.contains(document.activeElement) ? document.activeElement : null;
    const next = document.createElement('template');
    next.innerHTML = dashboardView(data);
    // A poll can arrive after the date picker lost focus, before the owner submits.
    const choice = background && panel.querySelector('#owDayForm:not([hidden]) input');
    const nextChoice = choice && next.content.querySelector('#owChooseDate');
    if (nextChoice) {
      nextChoice.closest('form').hidden = false;
      nextChoice.value = choice.value;
      next.content.querySelector('#owOtherDay').setAttribute('aria-expanded','true');
    }
    const grid = panel.querySelector('.dash-grid');
    if (focused && grid && grid.childElementCount===next.content.querySelector('.dash-grid').childElementCount
        && !!panel.querySelector('.merchant') === data.steadfastConfigured) {
      for (const [i,card] of [...next.content.querySelector('.dash-grid').children].entries()) {
        const old = grid.children[i];
        if (!old.contains(focused)) old.replaceWith(card);
      }
    } else {
      panel.replaceChildren(next.content);
    }
    bindDailyAds(panel,data.daily);
    if (!focused?.closest('.merchant')) loadSummary(panel);
    panel.querySelector('#range').onchange = event=>{
      chartDays = Number(event.target.value);
      panel.querySelector('#trend-chart').innerHTML = orderChart(data.days);
    };
  } catch (error) {
    if (!background && panel.isConnected) panel.innerHTML = `<p class="error" role="alert">${esc(error.message)}</p>`;
  } finally {
    if (!background) {
      panel.removeAttribute('aria-busy');
      refresh.disabled = false;
    }
  }
}

const deliveryLabels = {
  in_review:'পর্যালোচনায়', pending:'ডেলিভারির অপেক্ষায়', hold:'স্থগিত', delivered:'ডেলিভারি হয়েছে',
  partial_delivered:'আংশিক ডেলিভারি', cancelled:'বাতিল', unknown:'অবস্থা অজানা', exceptional:'সহায়তা প্রয়োজন',
  delivered_approval_pending:'ডেলিভারির অনুমোদন বাকি', partial_delivered_approval_pending:'আংশিক ডেলিভারির অনুমোদন বাকি',
  cancelled_approval_pending:'বাতিলের অনুমোদন বাকি', unknown_approval_pending:'যাচাই প্রয়োজন'
};

async function createFromAdmin(values) {
  let receipt;
  await run(async ()=>{
    receipt = await api('admin/orders',values);
  });
  if (!receipt) return;
  setDirty(false);
  navigate('orders', -1, {q:receipt.id, exactId:receipt.id, status:'', page:1,pageSize:20});
  notify('অর্ডার তৈরি হয়েছে। ' + receipt.id + ' · বাকি ' + money(receipt.due));
}

function webhookSettings(enabled) {
  const address = location.protocol==='https:' ? location.origin : 'https://' + saved.domain;
  return `<section class="box stack sf-hook">
    <div class="box-heading">${icon('refresh')}<div><h2>স্বয়ংক্রিয় স্ট্যাটাস আপডেট</h2>
      <p class="muted small">অ্যাডমিন বন্ধ থাকলেও আপডেট পেতে ওয়েবহুক যুক্ত করুন।</p></div></div>
    <label class="col">Webhook URL<input readonly value="${esc(address)}/api/steadfast/webhook"></label>
    <p class="muted">লাইভ সাইটে এই ঠিকানা ও Bearer Token দিয়ে Steadfast-এ ডেলিভারি স্ট্যাটাসের ওয়েবহুক নিবন্ধন করুন। লোকাল ঠিকানায় Steadfast থেকে আপডেট আসবে না।</p>
    <div id="hookSecret" role="status"></div>
    <div class="row"><button type="button" data-token="${enabled?'rotate':'new'}">${icon('password')}
       ${enabled?'টোকেন পরিবর্তন করুন':'টোকেন তৈরি করুন'}</button>
       <small>${enabled?'টোকেন তৈরি আছে।':''}</small></div>
  </section>`;
}

async function issueWebhookToken(button) {
  if (button.dataset.token === 'rotate' && !confirm('পুরোনো টোকেনটি আর কাজ করবে না। নতুন টোকেন তৈরি করবেন?')) return;
  await run(async ()=>{
    const {token} = await api('steadfast/token',{});
    button.closest('.sf-hook').outerHTML = webhookSettings(true);
    const secret = document.querySelector('#hookSecret');
    secret.innerHTML = `<label class="col">Bearer Token
        <input readonly autocomplete="off" spellcheck="false"></label>
      <small>এটি একবারই দেখা যাবে। গোপনে সংরক্ষণ করুন।</small>
      <button type="button" data-hide-token>লুকান</button>`;
    secret.querySelector('input').value = token;
  });
}

let polling = false, lastPoll = 0;
async function pollCourier() {
  if (!session?.authenticated || busy || polling || document.hidden || Date.now()-lastPoll < 60000) return;
  lastPoll = Date.now();
  polling = true;
  try {
    const result = await api('steadfast/poll',{},true);
    if (busy || !session?.authenticated || document.hidden) return;
    if (result.failed && view === 'orders') notify('কিছু পার্সেলের স্ট্যাটাস পাওয়া যায়নি। পরে আবার যাচাই হবে।',true);
    // A webhook can update an order without the fallback poll changing any rows.
    if (view === 'orders') await loadOrders(true);
    if (view === 'dashboard') await loadDashboard(false,true);
  } catch (e) {
    if (view === 'orders') notify(e.message,true);
  } finally {
    polling = false;
  }
}
setInterval(pollCourier,60000);
document.addEventListener('visibilitychange',pollCourier);

// Each owner poll can claim just one due retry. The queue and cooldown are server-side.
let retryBusy = false, lastRetry = 0;
async function pollFraudRetries() {
  if (!session?.authenticated || document.hidden || busy || retryBusy || Date.now()-lastRetry<55000) return;
  lastRetry = Date.now();
  retryBusy = true;
  try {
    const result = await api('admin/fraud-retry',{},true);
    if (result.changed && !busy && session?.authenticated && !document.hidden && view==='orders') await loadOrders(true);
  } catch {
    // An offline tab leaves the queue on the server for the next poll.
  } finally {
    retryBusy = false;
  }
}
setInterval(pollFraudRetries,60000);
document.addEventListener('visibilitychange',pollFraudRetries);

const parcelStates = {
  in_review:['In review','clock','অনুমোদনের অপেক্ষায়'],
  delivery_processing:['Delivery processing','steadfast','ডেলিভারি চলছে'],
  cod_processing:['COD processing','wallet','COD হিসাব চলছে'],
  return_requests:['Return requests','returnArrow','ফেরতের অনুরোধ']
};
let hideMerchantValues = false;

function summaryPanel() {
  return `<section class="dash-panel merchant" aria-label="Steadfast মার্চেন্ট অ্যাকাউন্ট">
    <div class="panel-head"><h2>Steadfast · এখন</h2>
      <div class="merchant-tools">
        <button type="button" data-mask aria-label="হিসাব লুকান" aria-pressed="false">${icon('eyeOff')}</button>
        <button type="button" data-reload aria-label="Steadfast হিসাব রিফ্রেশ করুন">${icon('refresh')}</button>
        <button type="button" data-parcels="in_review" class="view-all">সব দেখুন</button>
      </div>
    </div>
    <small>পুরো মার্চেন্ট অ্যাকাউন্টের পার্সেল</small>
    <div class="merchant-states" aria-live="polite">হিসাব আসছে…</div>
    <dialog class="parcel-dialog" aria-labelledby="parcel-title">
      <div class="panel-head"><h2 id="parcel-title">Steadfast পার্সেল</h2>
        <button type="button" data-close-parcels aria-label="তালিকা বন্ধ করুন">${icon('close')}</button>
      </div>
      <label>বিভাগ<select aria-label="পার্সেলের বিভাগ">${Object.entries(parcelStates).map(([key,[label]])=>`<option value="${key}">${label}</option>`).join('')}</select></label>
      <div class="parcel-list" aria-live="polite"></div>
    </dialog>
  </section>`;
}

function maskMerchant(panel) {
  const button = panel.querySelector('[data-mask]');
  button.setAttribute('aria-pressed',String(hideMerchantValues));
  button.setAttribute('aria-label',hideMerchantValues ? 'হিসাব দেখুন' : 'হিসাব লুকান');
  button.innerHTML = icon(hideMerchantValues ? 'eye' : 'eyeOff');
  panel.classList.toggle('masked',hideMerchantValues);
}

async function loadSummary(container) {
  const panel = container.querySelector('.merchant');
  if (!panel) return;
  maskMerchant(panel);
  const result = panel.querySelector('.merchant-states');
  const refresh = panel.querySelector('[data-reload]');
  if (refresh.disabled) return;
  refresh.disabled = true;
  result.setAttribute('aria-busy','true');
  try {
    const {states} = await api('steadfast/summary',undefined,true);
    result.innerHTML = Object.entries(parcelStates).map(([key,[label,glyph,hint]])=>{
      const item = states[key];
      const cod = item?.amount;
      return `<button type="button" data-parcels="${key}">
        <i>${icon(glyph)}</i><span>${label}<small>${hint}</small></span>
        <span class="merchant-figures"><b>${item ? bn(item.count) : '—'}</b>
        ${key === 'return_requests' ? '' : `<small>${cod == null ? '—' : money(cod)}</small>`}</span>
        ${icon('right')}</button>`;
    }).join('');
  } catch (error) {
    result.innerHTML = `<p class="error" role="alert">${esc(error.message)}</p>`;
  } finally {
    refresh.disabled = false;
    result.removeAttribute('aria-busy');
  }
}

async function listParcels(panel,state,page = 1) {
  const dialog = panel.querySelector('dialog');
  const picker = dialog.querySelector('select');
  const list = dialog.querySelector('.parcel-list');
  picker.value = state;
  picker.onchange = ()=>listParcels(panel,picker.value);
  const job = Symbol();
  dialog.requestId = job;
  list.textContent = 'পার্সেলের তথ্য আসছে…';
  if (!dialog.open) dialog.showModal();
  picker.focus();
  try {
    const data = await api(`steadfast/summary?state=${state}&page=${page}`);
    if (job !== dialog.requestId || !dialog.open) return;
    list.innerHTML = data.items.map(item=>{
      const label = Object.hasOwn(deliveryLabels,item.status) ? deliveryLabels[item.status] : item.status;
      return `<div class="parcel-line"><div><b>${esc(item.invoice || '—')}</b>
        <small>কনসাইনমেন্ট ${esc(item.id || '—')} · ট্র্যাকিং ${esc(item.tracking || '—')}</small></div>
        <div><b>${item.amount == null ? '—' : money(item.amount)}</b><small>${esc(label || '—')}</small></div></div>`;
    }).join('') || '<p class="muted">এই বিভাগে কোনো পার্সেল নেই।</p>';
    if (page > 1 || data.hasNext) {
      list.insertAdjacentHTML('beforeend',`<div class="row between">
        <button type="button" data-parcels="${state}" data-page="${page-1}" ${page===1?'disabled':''}>আগের</button>
        পৃষ্ঠা ${bn(page)}
        <button type="button" data-parcels="${state}" data-page="${page+1}" ${data.hasNext?'':'disabled'}>পরের</button></div>`);
    }
  } catch (error) {
    if (job === dialog.requestId) list.textContent = error.message;
  }
}

function showCourier(container,result) {
  container.innerHTML = courierSettings(result.configured,result.webhookEnabled);
  loadSummary(container);
}

function courierSettings(configured, enabled) {
  const inputs = `<div class="col">
      <label for="sf-api">API Key</label>
      <input id="sf-api" type="password" name="apiKey" autocomplete="off" maxlength="512" required placeholder="মার্চেন্ট API Key">
    </div>
    <div class="col">
      <label for="sf-secret">Secret Key</label>
      <input id="sf-secret" type="password" name="secretKey" autocomplete="off" maxlength="512" required placeholder="মার্চেন্ট Secret Key">
    </div>
    <button type="submit" class="primary">${icon('save')} যাচাই করে সেভ করুন</button>`;
  return `<form id="steadfastForm" class="box stack" autocomplete="off">
    <div class="box-heading">${icon('steadfast')}
      <div><h2>Steadfast Courier</h2><p class="muted small">মার্চেন্ট অ্যাকাউন্ট</p></div>
      <span class="pill ${configured?'live':''}">${configured?'সংযুক্ত':'সংযোগ নেই'}</span>
    </div>
    ${configured ? `<p>সেভ করা কী দিয়ে অর্ডার পাঠাতে পারবেন। নিরাপত্তার জন্য কী দুটো এখানে দেখানো হয় না।</p>
      <div class="row">
        <button type="button" class="primary" data-view="orders">${icon('orders')} অর্ডার দেখুন</button>
        <button type="button" data-verify>${icon('refresh')} সংযোগ যাচাই</button>
      </div>
      <details><summary>কী পরিবর্তন করুন</summary>
        <div class="stack"><p class="muted small">আগের পার্সেলের স্ট্যাটাস পেতে একই মার্চেন্ট অ্যাকাউন্টের কী দিন।</p>${inputs}</div>
      </details>
      <button type="button" class="remove" data-disconnect>সংযোগ বিচ্ছিন্ন করুন</button>` :
      `<p class="muted">Steadfast মার্চেন্ট প্যানেল থেকে নিচের কী দুটো দিন। সংযোগ যাচাই সফল হলেই সেভ হবে।</p>${inputs}`}
    ${authError}<p role="status" class="sf-wait" hidden>সংযোগ যাচাই হচ্ছে…</p>
  </form>
  <section class="box stack sf-guide">
    <div class="box-heading">${icon('orders')}<h2>পার্সেল বুকিং</h2></div>
    <ol>
      <li><b>অর্ডার খুলুন</b><p>নতুন বা নিশ্চিত অর্ডারের নাম, ফোন, ঠিকানা ও মোট টাকা মিলিয়ে নিন।</p></li>
      <li><b>Steadfast-এ পাঠান</b><p>ছাড় ও অগ্রিম বাদে ডেলিভারি চার্জসহ বাকি টাকাই COD হিসেবে যাবে।</p></li>
      <li><b>স্ট্যাটাস দেখুন</b><p>অ্যাডমিন খোলা থাকলে প্রতি মিনিটে পর্যায়ক্রমে স্ট্যাটাস যাচাই হয়। ডেলিভারি, আংশিক ডেলিভারি ও বাতিলের খবর পেলে অর্ডার নিজে থেকেই আপডেট হবে।</p></li>
    </ol>
    <p class="editor-note">${icon('info')} কী বদলালে বা সংযোগ বিচ্ছিন্ন করলে পুরোনো ওয়েবহুক টোকেন বাতিল হবে।</p>
  </section>${configured ? summaryPanel() + webhookSettings(enabled) : ''}`;
}

async function loadCourier() {
  const container = document.querySelector('#courier');
  if (!window.isSecureContext) {
    container.innerHTML = '<p class="box" role="alert">Steadfast সেটআপের জন্য HTTPS বা লোকাল সার্ভার থেকে অ্যাডমিন প্যানেল খুলুন।</p>';
    return;
  }
  try {
    const result = await api('steadfast');
    if (container.isConnected) showCourier(container,result);
  } catch (e) {
    if (container.isConnected) container.innerHTML = `<div class="box stack"><p role="alert">${esc(e.message)}</p>
      <button type="button" data-view="steadfast">আবার চেষ্টা করুন</button></div>`;
  }
}

async function configureCourier(values) {
  const wait = document.querySelector('#steadfastForm .sf-wait');
  wait.hidden = false;
  try {
    const result = await api('steadfast', values);
    if (values.action !== 'verify') showCourier(document.querySelector('#courier'),result);
    notify(!result.configured ? 'Steadfast সংযোগ বিচ্ছিন্ন হয়েছে।' :
      values.action === 'verify' ? 'Steadfast সংযোগ সচল আছে।' : 'Steadfast অ্যাকাউন্ট যুক্ত হয়েছে।');
  } finally {
    wait.hidden = true;
  }
}

function courierRow(order, configured) {
  const {shipment, id, status} = order;

  if (!shipment && !['new','confirmed','rts'].includes(status)) return '';
  if (!shipment && order.blacklisted) return '<strong class="ct-blocked">ব্ল্যাকলিস্টে আছে · বুকিং বন্ধ</strong>';
  if (!shipment && status==='new' && order.stage!=='processing') {
    return `<small>${esc(webTabs[order.stage])} · আগে প্রসেসিংয়ে নিন বা অনুমোদন করুন।</small>`;
  }
  let details = '';
  let title = 'Unassigned';
  let note = 'ডেলিভারি চার্জসহ COD ' + money(orderDue(order));
  let action = configured ? `<button type="button" class="primary" data-book="${esc(id)}">
    ${icon('steadfast')} Steadfast-এ পাঠান</button>` :
    `<button type="button" data-view="steadfast">${icon('site')} Steadfast সেটআপ</button>`;
  if (shipment) {
    const {state, consignmentId, trackingCode, deliveryStatus} = shipment;
    const label = Object.hasOwn(deliveryLabels, deliveryStatus) ? deliveryLabels[deliveryStatus] : deliveryStatus;
    if (state === 'booked') {
      title = 'Steadfast · ' + esc(label || 'বুকিং হয়েছে');
      details = `<details class="courier-info"><summary>Courier Details</summary>
        <small>Invoice <b>${esc(id)}</b></small>
        <small>COD <b>${money(orderDue(order))}</b></small>
        <small>Status <b>${esc(deliveryStatus || state)}</b></small>
        <small>${esc(order.address)}</small></details>`;
      note = consignmentId ? `কনসাইনমেন্ট <b>${esc(consignmentId)}</b> · ${trackingCode ? `<b>ট্র্যাকিং ${esc(trackingCode)}</b>` : 'ট্র্যাকিং কোডের জন্য মার্চেন্ট প্যানেল দেখুন।'}`
        : `ইনভয়েস <b>${esc(id)}</b> দিয়ে বুকিং মিলেছে। কোডের জন্য মার্চেন্ট প্যানেল দেখুন।`;
    } else {
      title = state === 'pending' ? 'বুকিং চলছে' : 'বুকিং যাচাই প্রয়োজন';
      note = 'ইনভয়েস ' + esc(id) + ' · আবার না পাঠিয়ে স্ট্যাটাস যাচাই করুন।';
    }
    if (configured) action = `<button type="button" data-sync="${esc(id)}">${icon('refresh')} স্ট্যাটাস যাচাই</button>`;
  }
  return `<div class="sf-row row between">
    <div><strong>${title}</strong><small>${note}</small></div>${details}${action}
  </div>`;
}

async function updateCourier(button) {
  const booking = button.hasAttribute('data-book');
  const id = button.dataset.book || button.dataset.sync;
  const content = button.innerHTML;
  button.textContent = booking ? 'বুকিং চলছে…' : 'যাচাই চলছে…';
  queryId++;
  try {
    await api(booking ? 'steadfast/book' : 'steadfast/status', {id});
    notify(booking ? 'Steadfast-এ বুকিং হয়েছে।' : 'কুরিয়ারের অবস্থা হালনাগাদ হয়েছে।');
  } finally {
    // Re-read even after a lost response. Only the server knows if the invoice is claimed.
    await loadOrders();
    if (button.isConnected) button.innerHTML = content;
  }
}

const orderTabs = {
  '':'All', new:'Pending', confirmed:'Approved', rts:'RTS', shipped:'Shipped', delivered:'Delivered',
  pending_return:'Pending Return', returned:'Returned', partial:'Partial', cancelled:'Cancelled',
  pending_cancel:'Pending Cancel', preorder:'Preorder', lost:'Lost'
};
const carriers = {'':'All Couriers', steadfast:'Steadfast', unassigned:'Unassigned'};

function orderFilters(key, labels, title, group) {
  const selected = search[key] || '';
  return `<div class="${group}" role="group" aria-label="${title}">
    <select data-list-filter="${key}" aria-label="${title}">${options(labels,selected)}</select>
    ${Object.entries(labels).map(([value,label]) =>
      `<button type="button" data-filter="${key}" data-value="${value}" data-label="${esc(label)}" aria-pressed="${selected === value}">
        ${label}<span>…</span></button>`).join('')}
  </div>`;
}

const webTabs = {
  processing:'Processing', incomplete:'Incomplete', good_no_response:'Good But No Response',
  no_response:'No Response', advance_payment:'Advance Payment', on_hold:'On Hold',
  approved:'Approved', cancelled:'Cancel', '':'All'
};
const fulfillmentTabs = {
  confirmed:'Pending', rts:'RTS', shipped:'Shipped', delivered:'Delivered', pending_return:'Pending Return',
  returned:'Returned', partial:'Partial', cancelled:'Cancelled', pending_cancel:'Pending Cancel',
  preorder:'Preorder', lost:'Lost', '':'All'
};
const fulfillmentOptions = {new:'Processing',...fulfillmentTabs};
delete fulfillmentOptions[''];
const reviewActions = {
  processing:'Move to Processing', incomplete:'Mark Incomplete', good_no_response:'Good But No Response',
  no_response:'No Response', advance_payment:'অগ্রিমের অপেক্ষায় রাখুন', on_hold:'Put On Hold',
  approved:'Approve Orders', rts:'Ready to Ship (RTS)', cancelled:'Cancel Orders'
};

function orderSearch(web, fulfillment) {
  if (web) return {q:'',status:'',page:1,origin:'web',stage:'processing',pageSize:20};
  return {q:'',status:fulfillment?'confirmed':'',page:1,fulfillment,pageSize:20};
}

const riskChoices = {
  '':'সব ফলাফল',below:'সীমার নিচে',above:'সীমা বা তার বেশি',empty:'ইতিহাস নেই',
  failed:'চেক ব্যর্থ',pending:'চেক চলছে',unchecked:'চেক হয়নি',unknown:'হার পাওয়া যায়নি'
};
const advanceChoices = {'':'সব অর্ডার',with:'অগ্রিম আছে',none:'অগ্রিম নেই',partial:'আংশিক অগ্রিম',full:'পুরো টাকা অগ্রিম'};

function appliedChecks() {
  const risk = search.risk === 'below' ? `সাফল্য < ${bn(search.riskThreshold)}%` :
    search.risk === 'above' ? `সাফল্য ≥ ${bn(search.riskThreshold)}%` : riskChoices[search.risk];
  return [search.risk && risk,search.advance && advanceChoices[search.advance]].filter(Boolean).join(' · ');
}

function ordersView() {
  const web = search.origin === 'web';
  const advanced = search.zone || search.from || search.to || search.origin === 'manual' || search.risk || search.advance;
  const heading = web ? 'Web Order List' : search.fulfillment ? 'Approved Order List' : 'Order List';
  const subtitle = web ? 'Review new orders, contact customers and move orders through the approval workflow.'
    : search.fulfillment ? 'Fulfillment, courier and delivery status control for approved orders.' : 'ওয়েব ও ম্যানুয়াল অর্ডার';
  const refresh = '<button type="button" id="refresh">Refresh</button>';
  const sort = `<select form="search" name="sort" aria-label="অর্ডার সাজান">${options({
    ...(search.work==='samePhone' ? {phone:'একই নম্বর পাশাপাশি'} : {}),
    ...(isFollowUpList(search.work) ? {followUp:'ফলোআপের তারিখ'} : {}),
    newest:'Date Created (Newest)',oldest:'Date Created (Oldest)',highest:'Total: High to low',lowest:'Total: Low to high'
  }, search.sort || 'newest')}</select>`;
  const tools = `${sort}
    <button type="button" id="density" aria-pressed="false">View: Comfortable</button>
    <button type="button" id="duplicates" aria-pressed="${!!search.duplicates}"
      title="একই ফোন নম্বরে একাধিক অর্ডার">Show Duplicates</button>`;
  const print = `<button type="button" id="printOrders" disabled>${icon('print')} Print <span></span></button>`;
  return `<div class="ledger ${web?'web-ledger':'dispatch-ledger'}">
    <div class="row between ledger-title">
      <div><small>OPERATIONS</small><h1>${heading}</h1>
        <p class="muted">${subtitle} <span id="count" aria-live="polite">লোড হচ্ছে…</span></p></div>
      ${web ? '<button type="button" class="primary create-web" data-view="manual">+ New Order</button>' : refresh}
    </div>
    ${search.work ? `<div class="work-filter">
      <label>কাজের তালিকা<select id="workList">${options(workLabels,search.work)}</select></label>
      ${watchFilterInfo(search)}
      <button type="button" data-orders="">সব অর্ডার ${icon('close')}</button>
    </div>` : ''}
    <div class="ledger-panel">
      <div class="list-filters">
        ${orderFilters(web?'stage':'status',web ? webTabs : search.fulfillment ? fulfillmentTabs : orderTabs,'অর্ডারের অবস্থা','status-tabs')}
        ${web ? '' : orderFilters('carrier',carriers,'কুরিয়ার','carrier-tabs')}
      </div>
      <div class="order-tools">
        <form id="search">
          <input type="hidden" name="status" value="${esc(search.status)}">
          <input type="search" name="q" value="${esc(search.q)}" maxlength="150" aria-label="অর্ডার খুঁজুন"
            placeholder="অর্ডার, নাম বা ফোন"
            title="অর্ডার নম্বর, নাম, ফোন, ঠিকানা${web?'':' বা ট্র্যাকিং আইডি'} দিয়ে খুঁজুন">
          <button type="submit" aria-label="খুঁজুন">${icon('search')}</button>
        </form>
        <button type="button" id="courierOpen" aria-haspopup="dialog" aria-controls="courierActions"
          title="নির্বাচিত অর্ডারের Steadfast এন্ট্রি, প্রিন্ট ও অন্যান্য কাজ" disabled>
          ${icon('steadfast')} Steadfast <span></span></button>
        <button type="button" id="printStickers" title="নির্বাচিত অর্ডারের স্টিকার প্রিন্ট" disabled>
          ${icon('sticker')} Sticker 2″ × 3″ <span></span></button>
        <button type="button" id="packingList" aria-haspopup="dialog" title="নির্বাচিত অর্ডারের প্যাকিং তালিকা" disabled>
          ${icon('products')} প্যাকিং <span></span></button>
        <button type="button" id="moreFilters" aria-expanded="${!!advanced}" aria-controls="order-filters">Filters</button>
        ${web ? `<div class="bulk-tools"><select id="bulkAction" aria-label="Bulk Actions">
            ${options({'':'Bulk Actions',...reviewActions},'')}</select>
          <button type="button" id="applyBatch" disabled>Apply</button>${refresh}</div>` :
          `${tools}<button id="actions" aria-expanded="false" aria-controls="print-tools">Actions</button>`}
      </div>
      ${web ? '' : `<div id="print-tools" class="row" hidden>${print}
        <button type="button" id="markPrinted" disabled>Mark Printed</button>
        <button type="button" data-orders="">সব অর্ডার দেখুন</button></div>`}
      <div id="appliedChecks" ${appliedChecks()?'':'hidden'}>
        <span>${esc(appliedChecks())}</span>
        <button type="button" id="clearChecks" aria-label="ফ্রড ও অগ্রিম ফিল্টার সরান">${icon('close')}</button>
      </div>
      <div id="order-filters" ${advanced ? '' : 'hidden'}>
        <div class="check-filters">
          <label>ফ্রড ঝুঁকি<select form="search" name="risk">${options(riskChoices,search.risk || '')}</select></label>
          <label>সাফল্যের সীমা (%)
            <input type="number" form="search" name="riskThreshold" inputmode="numeric" min="1" max="100" required
              value="${esc(search.riskThreshold ?? 70)}" ${['above','below'].includes(search.risk)?'':'disabled'}>
          </label>
          <label>অগ্রিম পেমেন্ট<select form="search" name="advance">${options(advanceChoices,search.advance || '')}</select></label>
        </div>
        ${web ? `<label>কুরিয়ার<select form="search" name="carrier">${options(carriers,search.carrier)}</select></label>` :
          `<label>অর্ডারের উৎস<select form="search" name="origin">${options({'':'সব অর্ডার',manual:'ম্যানুয়াল'},search.origin)}</select></label>`}
        <label>ডেলিভারি<select form="search" name="zone">${options({'':'সব এলাকা',inside:'ঢাকার ভেতরে',outside:'ঢাকার বাইরে'},search.zone)}</select></label>
        <label>শুরুর তারিখ<input form="search" name="from" type="date" value="${esc(search.from)}"></label>
        <label>শেষ তারিখ<input form="search" name="to" type="date" value="${esc(search.to)}"></label>
        ${web ? tools+print : ''}
        <button class="primary" type="submit" form="search">Apply</button>
        <button id="clearFilters" type="button">Reset</button>
      </div>
      <section id="selectedSummary" aria-label="নির্বাচিত অর্ডারের হিসাব" aria-live="polite" aria-atomic="true" hidden></section>
      <div class="orders" id="orders" aria-busy="true"></div>
    </div>
    <dialog class="parcel-dialog edit-order" aria-labelledby="edit-title">
      <form id="orderDetails" class="stack">
        <div class="row between"><h2 id="edit-title"></h2><button type="button" data-dismiss aria-label="বন্ধ করুন">${icon('close')}</button></div>
        <label>অ্যাডমিন নোট<textarea name="note" rows="2" maxlength="500"></textarea></label>
        <div class="follow-date">
          <label>ফলোআপের তারিখ<input type="date" name="followUp" placeholder="YYYY-MM-DD" min="0001-01-01" max="9999-12-31"></label>
          <div class="row">
            <button type="button" data-due="today">আজ</button>
            <button type="button" data-due="tomorrow">আগামীকাল</button>
            <button type="button" data-due="clear">তারিখ মুছুন</button>
          </div>
          <small>তারিখ অনুযায়ী ড্যাশবোর্ডে দেখাবে।</small>
        </div>
        <label>Tags<input name="tags" maxlength="100" placeholder="VIP, Follow up"></label>
        <div class="row"><label><input name="printed" type="checkbox"> Printed</label>
          <label><input name="crossSale" type="checkbox"> Cross Sale</label></div>
        <small>নোট ও ট্যাগ শুধু অ্যাডমিন দেখতে পাবেন। কুরিয়ারের নোট বদলাবে না।</small>
        <p role="alert" hidden></p>
        <button class="primary" type="submit">সেভ করুন</button>
      </form>
    </dialog>
    ${advanceDialog()}
    <dialog id="courierActions" aria-labelledby="caTitle"></dialog>
  </div>`;
}

function orderRow(order, index, configured, today) {
  const {id,createdAt,zone,fee,total,name,phone,address,status,manual} = order;
  const date = new Date(createdAt).toLocaleString('en-GB', {dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dhaka'});
  const items = (manual?.items ?? [order]).map(item=>{
    const matches = saved.products.filter(p=>item.slug ? p.slug===item.slug : p.name===item.product);
    const photo = matches.length===1 ? preview(matches[0].cover) : icon('products');
    return `<div class="order-item"><div class="thumb">${photo}</div>
      <div><strong>${esc(item.product)}</strong>
        <p>${esc(item.variant)}${item.size ? ' • '+esc(item.size) : ''}</p>
        <small>${bn(item.quantity)} × ${money(item.unitPrice)}</small></div></div>`;
  }).join('');
  const meta = manual ? Object.entries({'উৎস':manual.source,'পেমেন্ট':manual.payment,'শাখা':manual.branch,
    'লেনদেনের আইডি':manual.transactionId,'ইমেইল':manual.email,'ডেলিভারি নোট':manual.note})
    .filter(([,value])=>value).map(([k,v])=>`<span><b>${k}</b> ${esc(v)}</span>`).join('') : '';
  const web = search.origin === 'web';
  const locked = !!order.shipment || !['new','confirmed','rts','cancelled'].includes(status);
  const invoice = `<button type="button" data-invoice aria-expanded="false" aria-controls="extra-${index}">${esc(id)}</button>`;
  const result = orderRate(order.deliveryRatio,order.fraudState,order.fraudCheckedAt,web);
  const rate = `<button type="button" class="rate" data-fraud="${index}" data-state="${esc(order.fraudState || '')}"
    title="${esc(result.title)}" aria-label="ফ্রড চেক ${esc(id)}" aria-describedby="rate-${index}"
    ${order.fraudState==='pending'?'disabled':''}><span id="rate-${index}">${esc(result.label)}</span></button>${fraudRetryHint(order)}`;
  const label = web ? webTabs[order.stage] : (search.fulfillment ? fulfillmentTabs[status] : orderTabs[status]);
  const tags = order.tags.split(',').map(t=>t.trim()).filter(Boolean);
  const tagButton = `<button type="button" class="tag-edit" data-details="${index}" title="নোট ও ট্যাগ" aria-label="নোট ও ট্যাগ ${esc(id)}">
    ${tags.length ? tags.map(t=>`<span>${esc(t)}</span>`).join(' ') : '+'}</button>`;
  const note = (manual?.note ? `<span>${esc(manual.note)}</span>` : '') +
    (order.note ? `<span class="internal-note">${esc(order.note)}</span>` : '');
  const due = order.followUp;
  const when = due===today ? 'আজ' : due && dashboardDate(due,{day:'numeric',month:'short',year:'numeric'});
  const follow = `<button type="button" class="follow-action${due && due<today ? ' late' : ''}"
      data-follow="${index}" aria-label="${esc(id)} ফলোআপ ${when || 'দিন'}">
      ${due ? `ফলোআপ <time datetime="${esc(due)}">${when}</time>` : '+ ফলোআপ'}</button>`;
  const dateText = `<time datetime="${esc(createdAt)}">${esc(date)}</time>`;
  const payment = `<td class="order-price"><strong>${money(total)}</strong>
        ${order.discount ? `<small>ছাড় ${money(order.discount)}</small>` : ''}
    ${advanceSummary(order,index,web)}</td>`;
  const edit = `<button type="button" data-details="${index}" class="row-edit" aria-label="Edit ${esc(id)}">${icon('edit')}</button>`;
  const sticker = `<button type="button" data-sticker="${index}" aria-label="${esc(id)} স্টিকার প্রিন্ট"
    title="Sticker 2″ × 3″">Sticker</button>`;
  const current = `<span class="review-state state-${esc(status)}">${esc(label)}</span>`;
  return `<tbody class="order">
    <tr class="order-line">
      <td class="pick-order"><label><input type="checkbox" data-pick="${index}" aria-label="${esc(id)} নির্বাচন"></label></td>
      ${web ? `<td class="order-date invoice">${dateText}${invoice}${current}</td>
        <td class="call"><a href="tel:${esc(phone)}" aria-label="কল করুন ${esc(phone)}">${icon('phone')} Call</a></td>` :
        `<td class="order-date">${dateText}${watchQueues[search.work] ? orderAgeLabel(createdAt,today) : ''}${order.updatedAt ? `<small>Updated ${esc(new Date(order.updatedAt).toLocaleString('en-GB',
          {dateStyle:'short',timeStyle:'short',timeZone:'Asia/Dhaka'}))}</small>` : ''}</td>
        <td class="invoice">${invoice}${edit}</td>`}
      <td class="order-customer">
        <strong>${esc(name)}</strong> ${web?'':rate}
        <div><a href="tel:${esc(phone)}">${icon('phone')} ${esc(phone)}</a>
          <a href="https://wa.me/88${esc(phone)}" aria-label="WhatsApp ${esc(phone)}" target="_blank" rel="noopener noreferrer">${icon('chat')}</a></div>
        <p>${esc(address)}</p>
        <div class="order-shortcuts">
          <button type="button" data-order-tools="${index}" aria-label="অর্ডারের বিস্তারিত ${esc(id)}" aria-haspopup="dialog">${icon('detail')} বিস্তারিত</button>
          ${customerActions(order,index)}
        </div>
      </td>
      <td class="order-note">${note}${follow}</td>
      <td class="order-products">${items}</td>
      ${web ? `<td class="web-rate">${rate}</td><td class="tags">${tagButton}</td>
        <td class="site-name">${esc(saved.domain)}</td>${payment}
        <td class="order-actions">${edit}${sticker}
          ${locked ? `<button type="button" data-orders="" data-order-id="${esc(id)}">Details</button>` :
            `<select data-review="${index}" aria-label="Action ${esc(id)}">${options({'':'Actions',...reviewActions},'')}</select>`}
        </td>` :
        `<td class="tags">${tagButton}</td>
        <td class="order-progress">
          <select class="order-state state-${esc(status)}" data-status="${index}" aria-label="অর্ডার ${esc(id)} এর অবস্থা">
            ${options(search.fulfillment ? fulfillmentOptions : statuses,status)}</select>
        </td>
        <td class="order-carrier">${courierRow(order,configured) || '<small>Unassigned</small>'}</td>
        <td class="print-state">${sticker}<button type="button" data-print-one="${index}" title="Print ${esc(id)}">${order.printed?'Printed':'Print'}</button></td>
        ${payment}
        <td class="upload-state"><span>${order.shipment?.state==='booked'?'Uploaded':order.shipment?'Verify':'Pending'}</span></td>
        <td class="cross-sale"><button type="button" data-details="${index}">${order.crossSale?'Yes':'No'}</button></td>
        <td class="order-user">${manual?'Admin':'Website'}</td>`}
    </tr>
    <tr class="order-extra"><td colspan="${web?11:14}">
      <div class="order-meta" id="extra-${index}" hidden>
        <span><b>ডেলিভারি</b> ${zone==='inside'?'ঢাকার ভেতরে':'ঢাকার বাইরে'} · ${money(fee)}</span>
        ${manual ? `<span><b>ছাড়</b> ${money(manual.discount)} · <b>অগ্রিম</b> ${money(manual.advance)}</span>` : ''}
        ${order.coupon ? `<span><b>কুপন</b> ${esc(order.coupon)} · <b>ছাড়</b> ${money(order.discount)}</span>` : ''}
        <span><b>ঠিকানা</b> ${esc(address)}</span>${meta}
        ${['delivered','partial','returned'].includes(status) ?
          `<button type="button" data-start-return="${esc(id)}">${icon('returns')} রিটার্ন বা এক্সচেঞ্জ</button>` : ''}
        ${web && order.shipment ? courierRow(order,configured) : ''}
      </div>
      <div class="order-report" role="status" hidden></div>
    </td></tr>
  </tbody>`;
}

function orderTable(result) {
  const web = search.origin === 'web';
  // Keep one column header per underlying cell. The grid groups related fields
  // under a single visible heading, with inline labels for the supporting fields.
  const headers = web
    ? ['অর্ডার','Auto Call','ক্রেতা','Note','পণ্য','সাফল্য ও মোট','Tags','Site','Total','অ্যাকশন']
    : ['Date','অর্ডার','ক্রেতা','Note','পণ্য','Tags','স্ট্যাটাস ও কুরিয়ার','Courier','Print','মোট ও প্রিন্ট','Upload','Cross Sale','User'];
  const secondary = web ? [1,3,6,7,8] : [0,3,5,7,8,10,11,12];
  const pages = Math.max(1,Math.ceil(result.total / result.pageSize));
  const empty = !result.orders.length;
  const all = attr => `<input type="checkbox" ${attr} aria-label="এই পাতার সব অর্ডার নির্বাচন" ${empty?'disabled':''}>`;
  return `<div class="table-scroll" role="region" aria-label="অর্ডারের তালিকা">
    <table aria-label="অর্ডারের তালিকা">
      <thead><tr><th scope="col">${all('data-all')}</th>${headers.map((title,i)=>
        `<th scope="col" ${secondary.includes(i)?'class="secondary-heading"':''}>${esc(title)}</th>`).join('')}</tr></thead>
      ${result.orders.map((order,i)=>orderRow(order,i,result.steadfastConfigured,result.workDay)).join('')}
    </table></div>
    ${empty ? '<div class="empty">No results.</div>' : ''}
    <div class="row order-pages">
      <label class="mobile-pick">${all('data-mobile-all')} All</label>
      <span id="selectedRows" role="status"></span>
      <button type="button" id="courierQuick" aria-haspopup="dialog" aria-controls="courierActions" hidden>
        ${icon('steadfast')} Steadfast ও অন্যান্য কাজ</button>
      <label>Rows per page <select id="pageSize">${[20,50,100].map(size=>
        `<option ${size===result.pageSize?'selected':''}>${size}</option>`).join('')}</select></label>
      <span>Page ${search.page} of ${pages}</span>
      <button data-page="-1" ${search.page<=1?'disabled':''}>Previous</button>
      <button data-page="1" ${search.page>=pages?'disabled':''}>Next</button>
    </div>`;
}

function pickedOrders() {
  return Array.from(document.querySelectorAll('#orders [data-pick]:checked'),input=>orders[Number(input.dataset.pick)]);
}

function markSelected() {
  const picks = document.querySelectorAll('#orders [data-pick]');
  const selected = pickedOrders();
  renderSelectedSummary(selected);
  const count = selected.length;
  const courier = document.getElementById('courierOpen');
  courier.disabled = !picks.length;
  courier.querySelector('span').textContent = count ? '('+bn(count)+')' : '';
  const quick = document.getElementById('courierQuick');
  if (quick) quick.hidden = !count;
  for (const all of document.querySelectorAll('#orders [data-all],#orders [data-mobile-all]')) {
    all.checked = !!count && count === picks.length;
    all.indeterminate = count > 0 && !all.checked;
  }
  for (const print of document.querySelectorAll('#printOrders,#printStickers,#packingList')) {
    print.disabled = !count;
    print.querySelector('span').textContent = count ? '('+count+')' : '';
  }
  const selectedRows = document.getElementById('selectedRows');
  if (selectedRows) selectedRows.textContent = `${count} of ${picks.length} row(s) selected.`;
  const apply = document.getElementById('applyBatch');
  if (apply) {
    const locked = selected.some(o=>o.shipment || !['new','confirmed','rts','cancelled'].includes(o.status));
    apply.disabled = !count || locked || !document.getElementById('bulkAction').value;
    const reason = 'কুরিয়ারের বা সম্পন্ন অর্ডার বাছাই থেকে সরান।';
    apply.title = locked ? reason : '';
    if (locked && selectedRows) selectedRows.textContent += ' '+reason;
  } else document.getElementById('markPrinted').disabled = !count;
}

function snapshot({id,status,version}) {
  return {id,status,version};
}

function changeBatch(action, selected) {
  if (!action || !selected.length) return;
  const label = action === 'printed' ? 'Mark Printed' : reviewActions[action];
  if (!confirm(`${bn(selected.length)}টি অর্ডারে “${label}” প্রয়োগ করবেন?`)) return;
  queryId++;
  run(async()=>{
    try {
      await api('admin/review',{action,rows:selected.map(snapshot)});
      notify(`${bn(selected.length)}টি অর্ডার আপডেট হয়েছে।`);
      const select = document.getElementById('bulkAction');
      if (select) select.value = '';
    } finally {
      await loadOrders();
    }
  });
}

let detailSnapshot;
function editOrder(order) {
  const form = document.getElementById('orderDetails');
  detailSnapshot = snapshot(order);
  form.querySelector('h2').textContent = order.id;
  form.querySelector('[role=alert]').hidden = true;
  form.elements.note.value = order.note;
  form.elements.followUp.value = order.followUp || '';
  form.querySelector('[data-due=clear]').textContent = order.followUp ? 'ফলোআপ শেষ' : 'তারিখ মুছুন';
  form.elements.tags.value = order.tags;
  form.elements.printed.checked = !!order.printed;
  form.elements.crossSale.checked = !!order.crossSale;
  form.parentElement.showModal();
}

async function saveOrderDetails(form) {
  const fields = form.elements;
  const message = form.querySelector('[role=alert]');
  try {
    await api('admin/review',{action:'details',rows:[detailSnapshot],followUp:fields.followUp.value,note:fields.note.value,tags:fields.tags.value,
      printed:fields.printed.checked,crossSale:fields.crossSale.checked});
    form.parentElement.close();
    await loadOrders();
    notify('অর্ডারের তথ্য সেভ হয়েছে।');
  } catch (e) {
    message.textContent=e.message;
    message.hidden=false;
  }
}

function updateOrderTabs(result) {
  const form = document.querySelector('#search');
  form.elements.status.value = search.status;
  document.querySelector('.ledger-title h1').textContent = search.origin === 'web' ? 'Web Order List'
    : search.fulfillment || search.status === 'confirmed' ? 'Approved Order List' : 'Order List';
  for (const picker of document.querySelectorAll('.ledger [data-list-filter]')) {
    const key = picker.dataset.listFilter;
    const counts = key==='stage' ? result.stageCounts : key==='status' ? result.statusCounts : result.carrierCounts;
    const selected = search[key] || '';
    picker.value = selected;
    picker.parentElement.querySelectorAll('[data-filter]').forEach((button,i)=>{
      const value = button.dataset.value;
      const count = value ? counts[value] : Object.values(counts).reduce((a,b)=>a+b,0);
      button.querySelector('span').textContent = count;
      button.setAttribute('aria-pressed',String(selected === value));
      picker.options[i].textContent = button.dataset.label+' ('+count+')';
    });
  }
  document.getElementById('duplicates').setAttribute('aria-pressed',String(!!search.duplicates));
}

async function loadOrders(background = false) {
  const id = background ? queryId : ++queryId;
  const container = document.querySelector('#orders');
  const count = document.querySelector('#count');
  if (!container || (background && container.getAttribute('aria-busy') === 'true')) return;
  if (!background) {
    container.setAttribute('aria-busy','true');
    container.inert = true;
    renderSelectedSummary([]);
    for (const control of document.querySelectorAll('#applyBatch,#printOrders,#printStickers,#packingList,#markPrinted,#courierOpen')) control.disabled = true;
  }
  try {
    const result = await api('orders',search,background);
    if (id !== queryId || !container.isConnected) return;
    if (background && (busy || document.querySelector('.edit-order[open],#courierActions[open],#stickerPreview[open],#orderTools[open],#orders [data-pick]:checked,#orders select:focus'))) return;
    if (!result.orders.length && search.page > 1) {
      search.page = Math.max(1,Math.ceil(result.total / result.pageSize));
      return loadOrders();
    }
    count.textContent = 'মোট ' + bn(result.total) + 'টি অর্ডার';
    updateOrderTabs(result);
    count.classList.remove('list-error');
    if (background && container.dataset.day === result.workDay && container.dataset.total === String(result.total) && JSON.stringify(orders) === JSON.stringify(result.orders)
        && container.dataset.configured === String(result.steadfastConfigured)) return;
    orders = result.orders;
    if (orders.some(order=>order.fraudState==='pending')) {
      // A new checkout may arrive while its short server-side check is still running.
      setTimeout(()=>{
        if (id===queryId && container.isConnected && !document.hidden && !busy) loadOrders(true);
      },4500);
    }
    container.dataset.day = result.workDay;
    container.dataset.configured = result.steadfastConfigured;
    container.dataset.total = result.total;
    container.innerHTML = orderTable(result);
    markSelected();
  } catch (e) {
    if (!background && id===queryId && count.isConnected) {
      count.classList.add('list-error');
      count.textContent = e.message;
      orders = [];
      container.replaceChildren();
      markSelected();
    }
  } finally {
    if (!background && id === queryId) {
      container.inert = false;
      container.setAttribute('aria-busy','false');
    }
  }
}

// Only editor controls created here supply paths into the draft.
const read = path => path.split('.').reduce((value, key) => value[key], draft);
function write(path, value) {
  const parts = path.split('.');
  const key = parts.pop();
  const target = parts.length ? read(parts.join('.')) : draft;
  target[key] = value;
  setDirty(true);
}

const box = (glyph, title, body, help = '') => `<section class="box stack" tabindex="-1">
  <div class="box-heading">${icon(glyph)}<div><h2>${title}</h2>${help ? '<p class="muted small">' + help + '</p>' : ''}</div></div>
  ${body}</section>`;
const grid = (...items) => `<div class="group">${items.join('')}</div>`;
const required = new Set(['brand','domain','headerButton','hero.primary','hero.secondary','collection.buy',
  'reviewsButton','detail.galleryButton','detail.buy','checkout.confirm']);
function field(path, label, type = 'text', rules = '') {
  const value = esc(read(path));
  const attrs = `data-field="${path}" ${required.has(path) ? 'required' : ''} ${rules}`;
  if (type === 'color') return `<label class="col">${label}
    <span class="color-control"><input type="color" ${attrs} value="${value}"><span>${value}</span></span></label>`;
  const long = type === 'textarea';
  return `<label class="col ${long ? 'wide' : ''}">${label}
    ${long ? `<textarea ${attrs} maxlength="1000">${value}</textarea>` :
      `<input type="${type}" ${attrs} maxlength="1000" value="${value}">`}</label>`;
}
const amount = (path,label,min=0,max=1000000) => field(path,label,'number',`min="${min}" max="${max}" required`);
const check = (path,label) => `<label class="check"><input type="checkbox" data-field="${path}" ${read(path) ? 'checked' : ''}>${label}</label>`;
const fields = (base, names) => grid(...Object.entries(names).map(([key,label]) =>
  field(base + key, label, ['body','terms','metaDescription','message','assurance','success'].includes(key) ? 'textarea' : 'text')));
function preview(url) {
  if (!url || !/^\/(assets|uploads)\/[a-z0-9_-]+\.(?:jpg|png|webp|svg)$/i.test(url)) return icon('photo');
  // Only the thumbnail URL is versioned. Keep the editable CMS path intact.
  const src = /^\/assets\/(?!review-)[a-z]+-\d+\.jpg$/.test(url) ? url + '?v=mahera-1' : logoUrl(url);
  return `<img src="${esc(src)}" loading="lazy" alt="">`;
}
const media = (path,label) => `<div class="media">
  <div class="thumb">${preview(read(path))}</div>
  <div class="col">
    <label for="image-${path}">${label}</label>
    <div class="row">
      <input id="image-${path}" type="text" data-field="${path}" required value="${esc(read(path))}"
        maxlength="1000" placeholder="/assets/…" spellcheck="false">
      <label class="btn upload">${icon('upload')} আপলোড
        <input type="file" data-upload="${path}" aria-label="${label} আপলোড" accept="image/jpeg,image/png,image/webp">
      </label>
    </div>
  </div>
</div>`;
function controls(path,index,minimum) {
  const list = read(path);
  const button = (action,label,disabled) =>
    `<button type="button" class="icon ${action}" data-list="${path}" data-index="${index}" data-action="${action}"
      aria-label="${label}" title="${label}" ${disabled ? 'disabled' : ''}>${icon(action)}</button>`;
  return button('up','উপরে নিন',index === 0) + button('down','নিচে নিন',index === list.length-1) +
    button('remove','বাদ দিন',list.length <= minimum);
}

const add = (path,label,max) => `<div><button type="button" data-add="${path}" ${read(path).length >= max ? 'disabled' : ''}>
  ${icon('add')} ${label}</button></div>`;

function listEditor(path,label,min,max,row) {
  return read(path).map((item,i) => `<div class="segment stack" data-item="${path}.${i}">
    <div class="row between"><h3>${label} ${bn(i+1)}</h3>
      <div class="row actions">${controls(path,i,min)}</div></div>
    ${row(path+'.'+i)}</div>`).join('') + add(path,label+' যোগ করুন',max);
}

const gallery = (path,label,max,min=0) => box('photo',label,
  '<div class="media-grid">' + listEditor(path,'ছবি',min,max,key=>media(key,'ছবির ঠিকানা')) + '</div>',
  'JPG, PNG বা WebP ফাইল আপলোড করুন। প্রতিটি সর্বোচ্চ ৫ এমবি ও ১৬ মেগাপিক্সেল।');
const lines = (path,label,hint) => `<label class="col">${label}
  <small>${hint}</small>
  <textarea data-lines="${path}" rows="5">${esc(read(path).join('\n'))}</textarea></label>`;

function siteView() {
  return box('site','পরিচিতি', grid(field('brand','ব্র্যান্ডের নাম'), field('domain','ডোমেইন (যেমন maherabd.com)'),
    field('tagline','নামের নিচের লেখা'),field('headerButton','হেডারের বাটন')) + media('logo','লোগো')) +
    box('palette','রং',grid(field('accent','মূল রং','color'),field('footerColor','ফুটারের রং','color'))) +
    box('detail','ফুটার', check('showFooter','ফুটার দেখান') + fields('',{footerTagline:'ফুটারের লেখা',copyright:'কপিরাইট'})) +
    box('search','সার্চ ও শেয়ার',fields('',{metaTitle:'পেজের শিরোনাম',metaDescription:'সাইটের বিবরণ'}));
}

function homeView() {
  return box('photo','প্রথম ব্যানার',check('showHero','ব্যানার দেখান') + media('hero.image','প্রধান ছবি') +
    fields('hero.',{eyebrow:'শিরোনামের উপরের লেখা',line1:'শিরোনাম',line2:'রঙিন অংশ',social:'গ্রাহক সম্পর্কে লেখা',
      body:'বিবরণ',primary:'কালেকশন বাটন',secondary:'রিভিউ বাটন',badge:'ছবির ব্যাজ',badgeText:'ব্যাজের বিবরণ'})) +
    gallery('hero.avatars','ব্যানারের ছোট ছবি',8) +
    box('layers','বিশেষ সুবিধা',check('showBenefits','সুবিধাগুলো দেখান') +
      listEditor('benefits','সুবিধা',0,8,path => grid(
        `<label class="col">আইকন<select data-field="${path}.icon">${options({
          sparkles:'ঝিলিক',check:'টিক চিহ্ন',truck:'ডেলিভারি ট্রাক',refresh:'পরিবর্তন'
        },read(path+'.icon'))}</select></label>`,field(path+'.title','শিরোনাম'),field(path+'.text','বিবরণ','textarea')))) +
    box('dashboard','কালেকশন',fields('collection.',{label:'উপরের লেখা',title:'শিরোনাম',highlight:'রঙিন অংশ',buy:'কেনার বাটন',more:'বিস্তারিত বাটন'}));
}

function slidesView() {
  const s = draft.slides;
  const seconds = (key, label, min = 1, max = 60, step = .1) =>
    `<label class="col">${label}
      <span class="seconds"><input type="number" required inputmode="decimal" data-seconds
        data-field="slides.${key}" min="${min}" max="${max}" step="${step}"
        value="${s[key] / 1000}"><span>সেকেন্ড</span></span></label>`;
  return `<p class="editor-note">${icon('info')} সব পণ্যের জন্য একই সময় প্রযোজ্য। সময় কমালে ছবি দ্রুত বদলাবে।</p>` +
    box('slides','পণ্যের উপরের গ্যালারি',
      check('slides.topAuto','উপরের ছবিগুলো নিজে থেকে চলবে') +
      seconds('topMs','একটি ছবি বাঁয়ে সরতে যত সময় লাগে'),
      'পণ্যের পেজে একসঙ্গে দেখা যায় এমন ছবির স্লাইড।') +
    box('photo','পণ্যের নিচের বড় ছবি',
      check('slides.largeAuto','বড় ছবি নিজে থেকে বদলাবে') +
      grid(seconds('largeMs','কতক্ষণ পর ছবি বদলাবে'),
        seconds('fadeMs','এক ছবি থেকে অন্যটিতে যেতে সময়',.1,2)),
      'দ্বিতীয় ঘরের সময় প্রথমটির চেয়ে কম রাখুন।') +
    box('bar','প্রগ্রেস বার',
      check('slides.showProgress','ছবির নিচে বার দেখান') + check('slides.themeColor','সাইটের মূল রং ব্যবহার করুন') +
      grid(amount('slides.progressHeight','বারের পুরুত্ব (১–১০ পিক্সেল)',1,10),
        field('slides.progressColor','বারের নিজস্ব রং','color')) +
      '<div class="progress-preview" aria-hidden="true"><span></span></div><small id="progressInfo"></small>',
      'বড় ছবি বদলানোর সময়ের সঙ্গে বারটি পূর্ণ হয়। বার লুকালেও ছবি বদলাবে।') +
    box('contact','গ্রাহকদের মতামত',
      check('slides.reviewAuto','রিভিউ নিজে থেকে চলবে') +
      grid(seconds('reviewMs','একটি রিভিউ কতক্ষণ স্থির থাকবে'),
        seconds('reviewMoveMs','পরের রিভিউতে যেতে সময়',.1,3,.05)),
      'হোমপেজ ও পণ্যের পেজের রিভিউতে এই সময় ব্যবহার হবে।');
}

function updateSlideEditor() {
  const s = draft.slides;
  const editor = document.querySelector('#editor');
  const input = key => editor.querySelector(`[data-field="slides.${key}"]`);
  input('fadeMs').setCustomValidity(s.fadeMs >= s.largeMs ? 'ছবি বদলানোর ব্যবধানের চেয়ে কম সময় দিন।' : '');
  input('progressColor').disabled = s.themeColor;
  const preview = editor.querySelector('.progress-preview');
  const validTime = input('largeMs').validity.valid;
  const validHeight = input('progressHeight').validity.valid;
  preview.hidden = !s.largeAuto || !s.showProgress || !validTime || !validHeight;
  preview.style.height = validHeight ? s.progressHeight + 'px' : '2px';
  preview.style.setProperty('--bar-color',s.themeColor ? draft.accent : s.progressColor);
  preview.style.setProperty('--bar-time',validTime ? s.largeMs + 'ms' : '3500ms');
  editor.querySelector('#progressInfo').textContent = !s.largeAuto ? 'বড় ছবির অটো স্লাইড বন্ধ থাকলে বার দেখা যাবে না।'
    : !s.showProgress ? 'বার লুকানো আছে।'
    : !validHeight ? 'বারের পুরুত্ব ১ থেকে ১০ পিক্সেলের মধ্যে দিন।'
    : !validTime ? 'ছবি বদলানোর সময় ১ থেকে ৬০ সেকেন্ডের মধ্যে দিন।'
    : `নমুনা বারটি ${bn(s.largeMs / 1000)} সেকেন্ডে পূর্ণ হবে।`;
}

function detailView() {
  return box('photo','পণ্যের গ্যালারি',check('showGallery','গ্যালারি দেখান') +
    fields('detail.',{eyebrow:'শিরোনামের উপরের লেখা',galleryButton:'গ্যালারির বাটন',note:'বাটনের নিচের লেখা'})) +
    box('detail','পণ্যের বিস্তারিত',check('showDetails','পণ্যের বিস্তারিত দেখান') +
      fields('detail.',{sectionLabel:'উপরের লেখা',sectionTitle:'সেকশনের শিরোনাম',badge:'ছবির ব্যাজ',
        title:'মূল শিরোনাম',subtitle:'উপশিরোনাম',offer:'অফারের লেখা',regular:'নিয়মিত দামের লেবেল',
        stock:'স্টকের লেখা',cod:'পেমেন্টের লেখা',assurance:'সেবার নিশ্চয়তা',featuresTitle:'বৈশিষ্ট্যের শিরোনাম',buy:'অর্ডার বাটন'}),
      'এই সেটিংস সব পণ্যে প্রযোজ্য। নির্দিষ্ট পণ্যের ছবি, দাম ও বৈশিষ্ট্য পণ্য মেনু থেকে বদলাতে পারবেন।');
}

function contactView() {
  return box('contact','হোয়াটসঅ্যাপ', grid(check('showContact','যোগাযোগ অংশ দেখান'),check('showFloating','ভাসমান বাটন দেখান'),
    field('phone','মোবাইল নম্বর','tel','pattern="01[3-9][0-9]{8}" placeholder="01XXXXXXXXX"')) +
    fields('contact.',{title:'শিরোনাম',text:'সহায়তার লেখা',message:'হোয়াটসঅ্যাপে প্রাথমিক বার্তা'})) +
    box('layers','ক্রেতাদের মতামত',check('showReviews','রিভিউ দেখান') +
      fields('',{reviewsTitle:'শিরোনাম',reviewsButton:'অর্ডার বাটন'})) +
    gallery('reviews','রিভিউয়ের ছবি',20);
}

function checkoutView() {
  return box('orders','অর্ডার ও ডেলিভারি',check('showOrder','অর্ডার ফর্ম চালু রাখুন') +
    grid(amount('insideFee','ঢাকার ভেতরে ডেলিভারি চার্জ (৳)',0,10000),amount('outsideFee','ঢাকার বাইরে ডেলিভারি চার্জ (৳)',0,10000))) +
    box('products','পণ্য নির্বাচন',fields('checkout.',{label:'উপরের লেখা',title:'ফর্মের শিরোনাম',variant:'প্যাকেজ',popular:'জনপ্রিয় ব্যাজ',
      size:'সাইজ',unit:'একক',help:'সাইজের সহায়তা',quantity:'পরিমাণ',subtotal:'পণ্যের মোট দাম'})) +
    box('user','ক্রেতার তথ্য',fields('checkout.',{info:'শিরোনাম',name:'নাম',phone:'ফোন',address:'ঠিকানা'})) +
    box('wallet','পেমেন্ট ও নিশ্চিতকরণ',fields('checkout.',{payment:'পেমেন্টের শিরোনাম',cod:'ক্যাশ অন ডেলিভারি',
      codNote:'পেমেন্টের নির্দেশনা',summary:'সারসংক্ষেপ',delivery:'ডেলিভারি',inside:'ঢাকার ভেতরে',outside:'ঢাকার বাইরে',
      total:'সর্বমোট',confirm:'অর্ডার বাটন',terms:'শর্তাবলি',success:'সফল অর্ডারের বার্তা'}));
}

function productsView() {
  if (editing !== -1) return productView();
  const total = draft.products.length;
  const live = draft.products.filter(p=>p.active).length;
  const tiles = draft.products.map((p,i)=>`<article class="box tile" data-item="products.${i}">
    <div class="tile-body">
      <div class="thumb">${preview(p.cover)}</div>
      <div class="tile-summary">
        <span class="pill ${p.active?'live':''}">${p.active?'প্রকাশিত':'লুকানো'}</span>
        <h2>${esc(p.name)}</h2><small>/${esc(p.slug)}</small>
        <strong>${money(p.variants[0].price)}</strong>
      </div>
    </div>
    <div class="row actions">
      <button type="button" data-edit="${i}">${icon('edit')} সম্পাদনা</button>
      ${p.active ? `<a class="btn icon" href="/${esc(p.slug)}" aria-label="${esc(p.name)} দেখুন" target="_blank" rel="noopener">${icon('newTab')}</a>` : ''}
      ${controls('products',i,0)}
    </div>
  </article>`).join('');
  return `<div class="row between inventory-head">
      <div class="row"><h2>${bn(total)}টি পণ্য</h2>
        <span class="pill live">প্রকাশিত ${bn(live)}</span><span class="pill">লুকানো ${bn(total-live)}</span></div>
      <button class="primary" type="button" id="newProduct" ${total >= 80 ? 'disabled' : ''}>${icon('add')} নতুন পণ্য</button>
    </div><div class="inventory">${tiles || `<div class="box empty">${icon('products')}<h2>এখনও কোনো পণ্য নেই</h2>
      <p class="muted">নতুন পণ্য বাটন থেকে প্রথম পণ্যটি যোগ করুন।</p></div>`}</div>`;
}

const newVariant = () => ({name:'',description:'',price:1,needsSize:true});
function newProduct() {
  if (!confirmLeave()) return;
  draft = structuredClone(saved);
  editing = draft.products.length;
  draft.products.push({slug:'',name:'',english:'',subtitle:'',description:'',badge:'',active:false,cover:'',
    images:[''],features:[],oldPrice:0,sizes:['48','50','52','54','56','58'],variants:[newVariant()]});
  dirty = true;
  renderPage();
  window.scrollTo(0,0);
  document.querySelector('#editor input[type=text]').focus();
}

function productView() {
  const base = 'products.' + editing + '.';
  return `<div><button type="button" data-view="products">${icon('back')} সব পণ্য</button></div>` +
    box('products','পণ্যের পরিচিতি',check(base+'active','স্টোরে প্রকাশ করুন') + grid(
      field(base+'name','পণ্যের নাম','text','required'),field(base+'english','ইংরেজি নাম'),
      field(base+'slug','পেজের ঠিকানা (যেমন muslima-set)','text','pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required'),
      field(base+'badge','ব্যাজ'),field(base+'subtitle','উপশিরোনাম'),amount(base+'oldPrice','আগের দাম (৳), না থাকলে ০'),
      field(base+'description','সংক্ষিপ্ত বিবরণ','textarea')) + media(base+'cover','প্রচ্ছদ ছবি')) +
    box('wallet','প্যাকেজ ও বিক্রয়মূল্য',listEditor(base+'variants','প্যাকেজ',1,10,path =>
      grid(field(path+'.name','প্যাকেজের নাম','text','required'),amount(path+'.price','বিক্রয়মূল্য (৳)',1),
        field(path+'.description','প্যাকেজের বিবরণ','textarea'),check(path+'.needsSize','সাইজ বাছাই করতে হবে'))),
      'প্রতিটি প্যাকেজের আলাদা নাম দিন। প্রথম প্যাকেজের দাম কালেকশন ও পণ্যের পেজে দেখানো হবে।') +
    box('layers','সাইজ ও বৈশিষ্ট্য',grid(lines(base+'sizes','সাইজ','প্রতি লাইনে একটি করে, সর্বোচ্চ ৩০টি'),
      lines(base+'features','পণ্যের বৈশিষ্ট্য','প্রতি লাইনে একটি করে, সর্বোচ্চ ৩০টি'))) +
    gallery(base+'images','পণ্যের গ্যালারি',20,1);
}

function renderEditor() {
  const screens = {products:productsView,home:homeView,detail:detailView,slides:slidesView,contact:contactView,checkout:checkoutView,site:siteView};
  const editor = document.querySelector('#editor');
  editor.dataset.page = view;
  editor.innerHTML = screens[view]();
  // Keep the whole form mounted so section jumps never reset unsaved fields.
  const panels = editor.querySelectorAll(':scope > section');
  if (view !== 'slides' && panels.length > 1) {
    const links = Array.from(panels, (section,i) => {
      const heading = section.querySelector('h2').textContent;
      section.id = 'section-' + i;
      section.setAttribute('aria-label', heading);
      return `<button type="button" data-jump="${i}" aria-controls="${section.id}">${esc(heading)}</button>`;
    });
    panels[0].insertAdjacentHTML('beforebegin',
      `<nav class="jumps" aria-label="সরাসরি সেকশনে যান">${links.join('')}</nav>`);
  }
  if (view === 'slides') updateSlideEditor();
  setDirty(dirty);
}

function changeList(button) {
  const {add, list, action, index} = button.dataset;
  const path = add || list;
  const values = read(path);
  let target;
  if (add) {
    values.push(add === 'benefits' ? {icon:'sparkles',title:'',text:''} : add.endsWith('.variants') ? newVariant() : '');
    target = values.length - 1;
  } else {
    const i = Number(index);
    if (action === 'remove') {
      if (!confirm('তালিকা থেকে বাদ দেবেন? সেভ করলে পরিবর্তন কার্যকর হবে।')) return;
      values.splice(i,1);
      target = Math.max(0,i-1);
    } else {
      target = action === 'up' ? i-1 : i+1;
      [values[i],values[target]] = [values[target],values[i]];
    }
  }
  setDirty(true);
  renderEditor();
  const row = document.querySelector(`[data-item="${path}.${target}"]`);
  if (row) {
    row.scrollIntoView({block:'nearest'});
    row.querySelector(add ? 'input,select' : 'button:not(:disabled)')?.focus({preventScroll:true});
  } else document.querySelector(`[data-add="${path}"]`)?.focus();
}

async function run(action) {
  if (busy) return;
  const previous = document.activeElement;
  const error = document.querySelector('#error');
  if (error) error.hidden = true;
  busy = true;
  app.inert = true;
  app.setAttribute('aria-busy','true');
  try { await action(); }
  catch (e) {
    if (error?.isConnected) {
      error.hidden = false;
      error.textContent = e.message;
    } else notify(e.message,true);
  } finally {
    busy = false;
    app.inert = false;
    app.removeAttribute('aria-busy');
    if (previous?.isConnected) previous.focus({preventScroll:true});
  }
}

app.addEventListener('click', e => {
  const link = e.target.closest('#sidebar a[data-view]');
  if (link) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    navigate(link.dataset.view);
    return;
  }
  const button = e.target.closest('button, .shade');
  if (!button || busy) return;
  const d = button.dataset;
  if (d.navGroup) {
    setSidebarGroup(button.getAttribute('aria-expanded')==='true' ? null : button);
    revealSidebarItem(button);
  } else if (button.id === 'collapseSidebar') {
    collapsed = !collapsed;
    updateSidebar();
    revealActiveLink();
    try { localStorage.setItem(sidebarKey,collapsed ? '1' : '0'); } catch { /* Keep the in-memory choice. */ }
  } else if (d.menu) toggleMenu(d.menu === 'open');
  else if (d.mask != null) {
    hideMerchantValues = !hideMerchantValues;
    maskMerchant(button.closest('.merchant'));
  }
  else if (d.reload != null) loadSummary(button.closest('.merchant').parentElement);
  else if (d.parcels) listParcels(button.closest('.merchant'),d.parcels,Number(d.page || 1));
  else if (d.closeParcels != null) button.closest('dialog').close();
  else if (d.token) issueWebhookToken(button);
  else if (d.hideToken != null) document.querySelector('#hookSecret').replaceChildren();
  else if (d.orderTools != null) openOrderTools(orders[Number(d.orderTools)],button,saved,(order,catalog)=>{
    ({site:saved,revision} = catalog);
    navigate('manual',-1,{repeatOrder:order});
  });
  else if (d.customerTools != null) openCustomerTools(orders[Number(d.customerTools)],button,()=>loadOrders());
  else if (d.advance != null) openAdvance(orders[Number(d.advance)],button);
  else if (d.fraud != null) {
    const output = button.closest('.order').querySelector('.order-report');
    button.disabled = true;
    showFraud(orders[Number(d.fraud)].phone, output).finally(()=>button.disabled=false);
  }
  else if (d.book || d.sync) run(() => updateCourier(button));
  else if (d.verify != null) run(() => configureCourier({action:'verify'}));
  else if (d.disconnect != null) {
    if (confirm('Steadfast-এর সেভ করা কী মুছে ফেলবেন? আগের বুকিং বাতিল হবে না।')) {
      run(() => configureCourier({action:'disconnect'}));
    }
  }
  else if (button.id === 'focusSearch') document.querySelector('#search [name=q]').focus();
  else if (d.dismiss != null) button.closest('dialog').close();
  else if (d.startReturn) navigate('returns',-1,{orderId:d.startReturn});
  else if (button.id==='owOtherDay') {
    const form = document.getElementById('owDayForm');
    form.hidden = !form.hidden;
    button.setAttribute('aria-expanded',String(!form.hidden));
    if (!form.hidden) form.querySelector('input').focus();
  }
  else if (d.work) navigate('orders',-1,workSearch(d.work,d.workDate));
  else if (d.follow != null) {
    editOrder(orders[Number(d.follow)]);
    document.getElementById('orderDetails').elements.followUp.focus();
  } else if (d.due) {
    const input = button.form.elements.followUp;
    // Use the shop day from the order list even when the device clock is wrong.
    const day = new Date(document.getElementById('orders').dataset.day);
    if (d.due==='tomorrow') day.setUTCDate(day.getUTCDate()+1);
    input.value = d.due==='clear' ? '' : day.toISOString().slice(0,10);
  }
  else if (d.details != null) editOrder(orders[Number(d.details)]);
  else if (button.id === 'courierOpen' || button.id === 'courierQuick') openCourierActions(button);
  else if (button.id === 'actions') {
    const panel = document.getElementById('print-tools');
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded',String(!panel.hidden));
  } else if (button.id === 'applyBatch' || button.id === 'markPrinted') {
    if (document.getElementById('orders').inert) return;
    changeBatch(button.id === 'markPrinted' ? 'printed' : document.getElementById('bulkAction').value, pickedOrders());
  } else if (button.id === 'packingList') {
    if (!document.getElementById('orders').inert) openPackingList(pickedOrders());
  } else if (d.sticker != null || button.id === 'printStickers') {
    if (document.getElementById('orders').inert) return;
    const rows = d.sticker != null ? [orders[Number(d.sticker)]] : pickedOrders();
    if (rows.length) previewStickers(rows,saved.brand);
  } else if (d.printOne != null) {
    const row = button.closest('.order');
    row.classList.add('print-one');
    try { window.print(); } finally { row.classList.remove('print-one'); }
  }
  else if (button.id === 'alertBell') navigate('notifications');
  else if (button.id === 'refreshDashboard') loadDashboard(true);
  else if (d.filter || button.id === 'duplicates') {
    if (d.filter) search[d.filter] = d.value;
    else search.duplicates = !search.duplicates;
    search.page = 1;
    loadOrders();
  } else if (button.id === 'moreFilters') {
    const panel = document.getElementById('order-filters');
    const threshold = panel.querySelector('[name=riskThreshold]');
    if (!panel.hidden && !threshold.reportValidity()) return;
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded',String(!panel.hidden));
  } else if (button.id === 'clearChecks') {
    const fields = document.getElementById('search').elements;
    fields.risk.value = fields.advance.value = '';
    fields.riskThreshold.disabled = true;
    search = {...search,risk:'',advance:'',page:1};
    document.getElementById('appliedChecks').hidden = true;
    document.getElementById('moreFilters').focus();
    loadOrders();
  } else if (button.id === 'clearFilters') {
    const defaults = search.work ? workSearch(search.work,search.workDate) : orderSearch(search.origin==='web',!!search.fulfillment);
    navigate(activePage(), -1, {...defaults,status:search.status,stage:search.stage});
  } else if (button.id === 'density') {
    const compact = document.querySelector('.ledger').classList.toggle('compact');
    button.setAttribute('aria-pressed',String(compact));
    button.textContent = compact ? 'View: Compact' : 'View: Comfortable';
  } else if (d.invoice != null) {
    const extra = document.getElementById(button.getAttribute('aria-controls'));
    extra.hidden = !extra.hidden;
    button.setAttribute('aria-expanded',String(!extra.hidden));
  } else if (button.id === 'printOrders') {
    if (document.querySelector('#orders [data-pick]:checked')) window.print();
  } else if (d.orders != null) {
    const filters = {q:d.orderId || '',status:d.orders,page:1,pageSize:20};
    if (d.orderId) filters.exactId = d.orderId;
    navigate('orders', -1, filters);
  } else if (d.view) navigate(d.view);
  else if (d.jump != null) {
    const section = document.getElementById('section-' + d.jump);
    section.focus({preventScroll:true});
    section.scrollIntoView({block:'start'});
  }
  else if (d.edit != null) {
    const slug = draft.products[Number(d.edit)].slug;
    navigate('products',saved.products.findIndex(p=>p.slug === slug));
  }
  else if (d.add || d.action) changeList(button);
  else if (button.id === 'newProduct') newProduct();
  else if (['logout','listLogout'].includes(button.id) && confirmLeave()) run(async () => {
    session = await api('logout',{pushDevice:pushDeviceId()});
    clearLocalPush();
    notice.hidden = true;
    saved = draft = null;
    dirty = false;
    orders = [];
    search = {q:'', status:'', page:1};
    document.body.classList.remove('menu');
    history.replaceState({adminIndex:pageIndex},'',pagePaths.dashboard);
    authView();
  });
  else if (button.id === 'refresh') loadOrders();
  else if (d.page) {
    search.page += Number(d.page);
    loadOrders();
    window.scrollTo(0,0);
  }
});

app.addEventListener('input', e => {
  const input = e.target;
  const {field,lines} = input.dataset;
  if (lines) {
    write(lines,input.value.split('\n').map(s=>s.trim()).filter(Boolean));
  } else if (field) {
    const value = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value;
    write(field,input.hasAttribute('data-seconds') ? Math.round(value * 1000) : value);
    if (input.type === 'color') input.nextElementSibling.textContent = input.value;
    if (view === 'slides') updateSlideEditor();
  }
});

app.addEventListener('change', e => {
  const input = e.target;
  const {status,upload,field} = input.dataset;
  if (input.dataset.listFilter) {
    search[input.dataset.listFilter] = input.value;
    search.page = 1;
    loadOrders();
  } else if (input.name==='risk' && input.form?.id==='search') {
    input.form.elements.riskThreshold.disabled = !['below','above'].includes(input.value);
  } else if (input.id==='workDate') {
    if (!input.validity.valid || !input.value) {
      input.value = search.workDate;
      return;
    }
    search = {...search,workDate:input.value,page:1};
    loadOrders();
  } else if (input.id==='workList') {
    navigate('orders',-1,workSearch(input.value));
  } else if (input.id==='pageSize') {
    search.pageSize = Number(input.value);
    search.page = 1;
    loadOrders();
  } else if (input.id==='bulkAction') {
    markSelected();
  } else if (input.dataset.review != null) {
    const action = input.value;
    input.value = '';
    changeBatch(action,[orders[Number(input.dataset.review)]]);
  } else if (input.matches('[data-all],[data-mobile-all],[data-pick]')) {
    if (!input.hasAttribute('data-pick')) {
      document.querySelectorAll('#orders [data-pick]').forEach(pick => pick.checked = input.checked);
    }
    markSelected();
    // Keep partial selections uninterrupted until all visible rows are marked.
    if (input.checked && !document.querySelector('#orders [data-pick]:not(:checked)')) openCourierActions(input);
  } else if (status != null) {
    const order = orders[Number(status)];
    const next = input.value;
    input.value = order.status;
    if (next === order.status) return;
    queryId++;
    run(async () => {
      await api('status',{id:order.id,status:next,previous:order.status,version:order.version});
      notify('অর্ডারের অবস্থা পরিবর্তন হয়েছে।');
      await loadOrders();
    });
  } else if (input.form?.id === 'search' && input.name === 'sort') {
    input.form.requestSubmit();
  } else if (upload && input.files.length) {
    const image = input.files[0];
    input.value = '';
    if (image.size > 5*1024*1024) return notify('৫ এমবি বা ছোট ছবি ব্যবহার করুন।', true);
    const form = new FormData();
    form.set('image',image);
    run(async () => {
      notify('ছবি আপলোড হচ্ছে…');
      const {url} = await api('upload',form);
      write(upload,url);
      document.getElementById('image-'+upload).value = url;
      input.closest('.media').querySelector('.thumb').innerHTML = preview(url);
      notify('ছবি আপলোড হয়েছে। পরিবর্তন সেভ করুন।');
    });
  } else if (field && input.closest('.media')) {
    input.closest('.media').querySelector('.thumb').innerHTML = preview(input.value);
  }
});

async function saveChanges() {
  const response = await api('admin/site',{site:draft,revision});
  saved = response.site;
  revision = response.revision;
  dirty = false;
  draft = structuredClone(saved);
  renderPage();
  notify('পরিবর্তন সেভ হয়েছে।');
}

async function authenticate(form, values) {
  const route = form.id === 'password' ? 'password' : session.setupRequired ? 'setup' : 'login';
  if (route !== 'login' && values.password !== values.repeat) throw new Error('নতুন পাসওয়ার্ড দুবার একইভাবে লিখুন।');
  delete values.repeat;
  if (values.key) values.key = values.key.trim();
  values.username = values.username.trim();
  if (values.email) values.email = values.email.trim();
  const remember = route==='login' && document.getElementById('rememberOwner').checked;
  session = await api(route,values);
  rememberOwner(remember ? values.username : '');
  form.reset();
  if (route === 'password') {
    form.elements.username.value = session.owner.username;
    form.elements.email.value = session.owner.email;
    clearLocalPush();
    return notify('লগইনের তথ্য সেভ হয়েছে।');
  }
  ({site:saved,revision} = await api('admin/site'));
  openCurrentPage();
}

app.addEventListener('submit', e => {
  e.preventDefault();
  const form = e.target;
  if (form.id === 'advanceForm' || form.id === 'manualForm' || form.closest('#business,#alerts,#insights,#coupons,#returns,#fraudPage,#facebookAds,#metaPixel,#campaigns,#utm,#productProfit,#backups,#partial,#returnAnalytics')) return;
  if (form.id === 'owDayForm') return navigate('orders',-1,workSearch('scheduledDay',form.querySelector('input').value));
  if (form.id === 'orderDetails') return run(()=>saveOrderDetails(form));
  if (form.id === 'editor') {
    if (dirty) run(saveChanges);
    return;
  }
  const values = Object.fromEntries(new FormData(form));
  if (form.id === 'steadfastForm') {
    run(() => configureCourier({apiKey:values.apiKey.trim(), secretKey:values.secretKey.trim()}));
  } else if (form.id === 'search') {
    if (values.from && values.to && values.from > values.to) {
      notify('শেষ তারিখ শুরুর তারিখের আগে হতে পারে না।',true);
      return;
    }
    if (values.riskThreshold) values.riskThreshold = Number(values.riskThreshold);
    search = {...search,...values,status:search.status,page:1};
    if (search.q !== search.exactId) delete search.exactId;
    const summary = document.getElementById('appliedChecks');
    summary.querySelector('span').textContent = appliedChecks();
    summary.hidden = !appliedChecks();
    loadOrders();
  } else run(() => authenticate(form,values));
});

load().catch(e=>{
  app.innerHTML = `<main class="center" id="main"><div class="box stack"><p role="alert">${esc(e.message)}</p>
    <a href="/admin">আবার চেষ্টা করুন</a></div></main>`;
});
