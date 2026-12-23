function gallery(product, ui, large, badge = '') {
  const {esc, bn} = ui;
  const images = product.images.length ? product.images : [product.cover];
  const multiple = images.length > 1;
  const rail = !large && multiple;
  // One off-screen copy at each end keeps the portrait moving forward through the wrap.
  const slides = rail ? [images.at(-1), ...images, images[0]] : images;
  return `<div class="pd-gallery ${large ? 'pd-large' : 'pd-strip'}${rail ? ' pd-rail' : ''}"
    role="region" aria-label="${esc(product.name)} • ${large ? 'পণ্যের ছবি' : 'ছবির গ্যালারি'}">
    <div class="pd-window">
      <div class="pd-track"${multiple ? ' tabindex="0" aria-label="ছবি দেখতে বাম বা ডান তীর চাপুন"' : ''}>
        ${slides.map((src, i) => {
          const n = rail ? i - 1 : i;
          const copy = n < 0 || n >= images.length;
          const priority = large || n > 2 ? 'loading="lazy"' : n === 0 ? 'fetchpriority="high"' : '';
          return `<img src="${esc(src)}" alt="${copy ? '' : esc(product.name) + ' • ' + bn(n + 1)}"
            ${copy ? 'aria-hidden="true"' : ''} ${priority} width="480" height="640">`;
        }).join('')}
      </div>
      ${badge ? `<span class="pd-badge">${esc(badge)}</span>` : ''}
      ${multiple ? `<button type="button" class="pd-prev" aria-label="আগের ছবি">‹</button>
        <button type="button" class="pd-next" aria-label="পরের ছবি">›</button>` : ''}
    </div>
    ${multiple ? `<div class="pd-dots">${images.map((src, i) => `<button type="button"
        aria-label="ছবি ${bn(i + 1)} দেখুন" aria-current="${i === 0}">${large ? '' :
          `<img src="${esc(src)}" alt="" loading="lazy" width="64" height="80">`}</button>`).join('')}</div>
      ${large ? '<div class="pd-progress" aria-hidden="true"><span></span></div>' : ''}` : ''}
  </div>`;
}

const sizeLabel = (size, bn) => size.replace(/\d/g, digit => bn(Number(digit)));

// These shortcuts drive the checkout radios. Only the form supplies order values.
function pickSet(site, product, ui) {
  const {esc, money, bn, icon, wa} = ui;
  const t = site.checkout;
  const d = site.detail;
  const pack = product.variants[0];
  const ask = site.showContact && site.phone;
  const discounted = product.oldPrice > pack.price;
  const before = discounted ? `<span class="pd-before"><span>${site.showDetails ? esc(d.regular) : ''}</span>
    <s>${money(product.oldPrice)}</s></span>` : '';
  return `<div class="pd-pick">
    <div class="pd-cost" aria-live="polite">
      <b id="pd-unit-price">${money(pack.price)}</b>${before}
      ${site.showDetails && d.offer ? `<span class="pd-offer">${esc(d.offer)}</span>` : ''}
    </div>
    ${site.showOrder ? `<div class="pd-choices">
      ${product.variants.length > 1 ? `<fieldset>
        <legend>${esc(t.variant)}</legend>
        <div class="pd-packs">${product.variants.map((item, i) =>
          `<button type="button" data-pack="${i}" aria-pressed="${i === 0}">
            <span>${esc(item.name)}</span><b>${money(item.price)}</b>
          </button>`).join('')}</div>
      </fieldset>` : ''}
      <fieldset class="pd-fitting"${pack.needsSize ? '' : ' hidden'}>
        <legend>${esc(t.size)} ${t.unit ? `<small>(${esc(t.unit)})</small>` : ''}</legend>
        <div class="pd-fits">${product.sizes.map((size, i) =>
          `<button type="button" data-fit="${i}" aria-pressed="false">${esc(sizeLabel(size,bn))}</button>`).join('')}</div>
      </fieldset>
    </div>
    <div class="pd-actions">
      <a class="btn pd-top-button" href="#order">${icon('bag')}${esc(d.galleryButton)}</a>
      ${ask ? `<a class="pd-ask" href="${esc(wa(site))}" target="_blank" rel="noopener noreferrer"
        aria-label="হোয়াটসঅ্যাপে পণ্য সম্পর্কে জিজ্ঞেস করুন">${icon('whatsapp')}</a>` : ''}
    </div>
    <div id="pd-saved-actions">
      <button type="button" id="pd-add-cart">${icon('cart')}কার্টে রাখুন</button>
      <button type="button" id="pd-wish" aria-pressed="false">${icon('heart')}পছন্দে রাখুন</button>
    </div>` : ''}
    ${site.showGallery && d.note ? `<p class="pd-note">${esc(d.note)}</p>` : ''}
  </div>`;
}

export function renderDetail(site, product, revision, ui) {
  const {esc, icon} = ui;
  const d = site.detail;
  const shop = site.showOrder || site.showDetails;
  const noteOnly = site.showGallery && !shop && d.note;
  return `<section class="pd-showcase">
    <div class="wrap pd-layout${site.showGallery ? '' : ' pd-plain'}">
      ${site.showGallery ? gallery(product, ui, false) : ''}
      <div class="pd-heading">
        ${site.showGallery && d.eyebrow ? `<p class="eyebrow">${esc(d.eyebrow)}</p>` : ''}
        <h1>${esc(product.name)}</h1>
        ${product.subtitle ? `<p class="pd-intro">${esc(product.subtitle)}</p>` : ''}
        ${noteOnly ? `<p class="pd-note">${esc(d.note)}</p>` : ''}
      </div>
      ${shop ? pickSet(site, product, ui) : ''}
    </div>
  </section>
  ${site.showDetails ? `<section class="pd-product wrap" id="details" tabindex="-1">
    <div class="pd-grid">
      <div class="pd-info">
        ${d.sectionLabel ? `<p class="pd-label">${esc(d.sectionLabel)}</p>` : ''}
        <h2>${esc(d.sectionTitle)}</h2>
        <h3>${esc(d.title)}</h3>
        <p>${esc(d.subtitle)}</p>
        ${product.features.length ? `<h4>${esc(d.featuresTitle)}</h4>
          <ul>${product.features.map(feature => `<li>${esc(feature)}</li>`).join('')}</ul>` : ''}
        <div class="pd-tags">
          ${d.stock ? `<span>${esc(d.stock)}</span>` : ''}
          ${d.cod ? `<span>${esc(d.cod)}</span>` : ''}
        </div>
        ${d.assurance ? `<p class="pd-assurance">${esc(d.assurance)}</p>` : ''}
        ${site.showOrder ? `<a class="btn pd-buy" href="#order">${icon('bag')}${esc(d.buy)}</a>` : ''}
      </div>
      ${gallery(product, ui, true, d.badge)}
    </div>
  </section>` : ''}
  ${ui.reviews(site, '#order')}
  ${ui.contact(site)}
  ${site.showOrder ? checkout(site, product, ui) : ''}`;
}

function checkout(site, product, ui) {
  const {esc, money, bn, icon, wa} = ui;
  const t = site.checkout;
  const selected = product.variants[0];
  const fees = {inside: site.insideFee, outside: site.outsideFee};
  const canAsk = site.showContact && site.phone;
  return `<section class="pd-order" id="order" tabindex="-1">
    <p class="pd-label">${esc(t.label)}</p>
    <h2>${esc(t.title)}</h2>
    <div class="filigree" aria-hidden="true"><i></i></div>
    <form class="pd-card" method="post" action="/api/order" id="pd-form">
      <div class="pd-fields">
        <fieldset>
          <legend>${esc(t.variant)}</legend>
          ${product.variants.map((v, i) => `
            <label class="pd-variant">
              <input type="radio" name="variant" value="${i}"${i === 0 ? ' checked' : ''}>
              ${!i && t.popular ? `<span class="pd-popular">${esc(t.popular)}</span>` : ''}
              <span><strong>${esc(v.name)}</strong><small>${esc(v.description)}</small></span>
              <span class="pd-right">${money(v.price)}<span class="pd-check" aria-hidden="true"></span></span>
            </label>`).join('')}
        </fieldset>
        <fieldset id="pd-size"${selected.needsSize ? '' : ' hidden disabled'}>
          <legend>${esc(t.size)} <span>${t.unit ? `(${esc(t.unit)})` : ''}</span></legend>
          <div class="pd-sizes">
            ${product.sizes.map(size => `<label><input type="radio" name="size" required value="${esc(size)}">
              ${esc(sizeLabel(size, bn))}</label>`).join('')}
          </div>
          ${canAsk ? `<small>${esc(t.help)} → <a href="${esc(wa(site))}" target="_blank" rel="noopener noreferrer">${esc(site.phone)}</a></small>` : ''}
        </fieldset>
        <fieldset>
          <legend>${esc(t.quantity)}</legend>
          <div class="pd-quantity">
            <button type="button" id="pd-minus" aria-label="পরিমাণ কমান" disabled>−</button>
            <output id="pd-count" aria-live="polite">১</output>
            <button type="button" id="pd-plus" aria-label="পরিমাণ বাড়ান">+</button>
            <span>${esc(t.subtotal)} <b id="pd-subtotal">${money(selected.price)}</b></span>
          </div>
        </fieldset>
        <fieldset class="pd-customer">
          <legend>${esc(t.info)}</legend>
          <input type="text" name="name" aria-label="${esc(t.name)}" placeholder="${esc(t.name)} *"
            autocomplete="name" required minlength="2" maxlength="100">
          <input type="tel" name="phone" aria-label="${esc(t.phone)}" placeholder="${esc(t.phone)} *"
            autocomplete="tel" required maxlength="24">
          <textarea name="address" rows="3" aria-label="${esc(t.address)}" placeholder="${esc(t.address)} *"
            autocomplete="street-address" required minlength="6" maxlength="500"></textarea>
        </fieldset>
        <fieldset class="pd-shipping">
          <legend>${esc(t.delivery)}</legend>
          <div class="pd-zones">
            ${['inside', 'outside'].map(zone => `<label>
              <input type="radio" name="zone" value="${zone}"${zone === 'inside' ? ' checked' : ''}>
              <span>${esc(t[zone])}</span><b>${money(fees[zone])}</b>
            </label>`).join('')}
          </div>
        </fieldset>
      </div>
      <aside class="pd-bill">
        <div class="pd-item">
          <img src="${esc(product.cover)}" alt="" width="62" height="80" loading="lazy">
          <div><strong>${esc(product.name)}</strong><small>${esc(product.english)}</small></div>
        </div>
        <fieldset>
          <legend>${esc(t.payment)}</legend>
          <div class="pd-payment">
            <span aria-hidden="true">${icon('truck')}</span>
            <strong>${esc(t.cod)}</strong>
            <small>${esc(t.codNote)}</small>
          </div>
        </fieldset>
        <fieldset class="pd-coupon">
          <legend>কুপন কোড</legend>
          <div><input id="pd-coupon" aria-label="কুপন কোড" aria-describedby="pd-coupon-info" maxlength="32"
              placeholder="কোড থাকলে লিখুন" autocomplete="off" autocapitalize="characters" spellcheck="false">
            <button id="pd-apply" type="button">প্রয়োগ করুন</button></div>
          <small id="pd-coupon-info" role="status"></small>
        </fieldset>
        <section class="pd-summary" aria-live="polite" aria-atomic="true">
          <h3>${esc(t.summary)}</h3>
          <p><span id="pd-choice"></span> <span id="pd-line"></span></p>
          <p id="pd-discount" hidden><span>কুপন ছাড়</span><span id="pd-saving"></span></p>
          <p><span id="pd-zone"></span> <span id="pd-fee"></span></p>
          <p><strong>${esc(t.total)}</strong> <b id="pd-total"></b></p>
        </section>
        <p class="pd-error" role="alert" hidden tabindex="-1"></p>
        <small class="pd-terms">অর্ডার দিলে ডেলিভারির ইতিহাস যাচাইয়ের জন্য আপনার মোবাইল নম্বর যাচাই সেবায় পাঠানো হতে পারে।</small>
        ${ui.shopping.utm ? '<small class="pd-terms">কোন প্রচারের লিংক থেকে অর্ডার এসেছে তা দোকানের রিপোর্টে সংরক্ষিত হবে।</small>' : ''}
        <button type="submit" class="btn pd-submit">${icon('bag')}${esc(t.confirm)}</button>
        ${t.terms ? `<small class="pd-terms">${esc(t.terms)}</small>` : ''}
      </aside>
    </form>
  </section>`;
}

function initGallery(box, slides) {
  const dots = [...box.querySelectorAll('.pd-dots button')];
  if (!dots.length) return;
  const track = box.querySelector('.pd-track');
  const isRail = box.classList.contains('pd-rail');
  const isStrip = box.classList.contains('pd-strip');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const photos = [...track.children];
  const fill = box.querySelector('.pd-progress span');
  const auto = isStrip ? slides.topAuto : slides.largeAuto;
  if (isStrip) {
    box.style.setProperty('--strip-speed', slides.topMs + 'ms');
  } else {
    box.style.setProperty('--photo-fade', slides.fadeMs + 'ms');
    // Keep the timer independent of the bar's visibility.
    fill.parentElement.hidden = !auto || !slides.showProgress;
    fill.parentElement.style.height = slides.progressHeight + 'px';
    if (!slides.themeColor) fill.style.backgroundColor = slides.progressColor;
  }
  let active = 0, settling, resume, countdown;
  let visible = false, holding = false;
  const step = () => photos[1].offsetLeft - photos[0].offsetLeft;
  function mark(index) {
    active = (index + dots.length) % dots.length;
    dots.forEach((dot, i) => dot.setAttribute('aria-current', String(i === active)));
    // Keep the highlighted thumbnail in its own scroll area without moving the page.
    if (isStrip) {
      const thumb = dots[active];
      const list = thumb.parentElement;
      const frame = list.getBoundingClientRect();
      const item = thumb.getBoundingClientRect();
      const reveal = (start, end) => start < 0 ? start : Math.max(0, end);
      list.scrollBy({
        left: reveal(item.left - frame.left, item.right - frame.right),
        top: reveal(item.top - frame.top, item.bottom - frame.bottom),
        behavior: 'instant'
      });
    }
  }
  // Crossfade above the native track so touch scrolling still works between changes.
  function crossfade(previous, next) {
    const layer = document.createElement('div');
    layer.className = 'pd-crossfade';
    layer.setAttribute('aria-hidden', 'true');
    for (const image of [previous, next]) {
      const copy = image.cloneNode();
      copy.loading = 'eager';
      layer.append(copy);
    }
    track.after(layer);
    layer.addEventListener('animationend', () => layer.remove(), {once:true});
  }
  function show(index, animate = true) {
    const previous = photos[active];
    mark(index);
    const smooth = animate && !reduced.matches;
    if (!isStrip) {
      pause();
      track.scrollTo({left:photos[active].offsetLeft, behavior:'instant'});
      if (smooth && previous !== photos[active]) crossfade(previous, photos[active]);
      play();
      return;
    }
    const target = smooth && index === dots.length ? index : active;
    const left = photos[target + (isRail ? 1 : 0)].offsetLeft;
    track.scrollTo({left, behavior: smooth ? 'smooth' : 'instant'});
  }
  // Animate one photo width on the compositor, then advance the real scroll position
  // between frames. Native scrolling remains available for manual browsing.
  function play() {
    clearTimeout(resume);
    if (!auto || !visible || holding || document.hidden || reduced.matches || box.matches(':focus-visible, :has(:focus-visible)') ||
        track.scrollWidth <= track.clientWidth + 1) return;
    clearTimeout(settling);
    if (isStrip) {
      track.classList.add('pd-flow');
    } else if (!countdown) {
      // The fill itself is the clock. A new picture always gets a full interval.
      photos[(active + 1) % photos.length].loading = 'eager';
      countdown = fill.animate([{transform:'scaleX(0)'}, {transform:'scaleX(1)'}], {
        duration:slides.largeMs, easing:'linear', fill:'forwards'
      });
      countdown.onfinish = () => show(active + 1);
    }
  }
  function pause() {
    clearTimeout(resume);
    if (!isStrip) {
      if (countdown) {
        countdown.onfinish = null;
        countdown.cancel();
      }
      countdown = null;
      box.querySelector('.pd-crossfade')?.remove();
      return;
    }
    if (!track.classList.contains('pd-flow')) return;
    const shift = photos[0].getBoundingClientRect().left - track.getBoundingClientRect().left + track.scrollLeft;
    track.classList.remove('pd-flow');
    show(active + (shift < -step() / 2 ? 1 : 0), false);
  }
  function resumeLater() {
    clearTimeout(resume);
    resume = setTimeout(play, isStrip ? 1800 : 150);
  }
  if (isStrip) {
    photos[0].addEventListener('animationend', event => {
      if (event.animationName !== 'pd-forward' || !track.classList.contains('pd-flow')) return;
      track.classList.remove('pd-flow');
      show(active + 1, false);
      play();
    });
  }
  // The detail photo can peek into the first screen below the hero. Start its
  // timer when enough of the photo is visible to actually inspect the garment.
  const threshold = isStrip ? 0 : .35;
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting && entry.intersectionRatio >= threshold;
    if (visible) play();
    else pause();
  }, {threshold}).observe(track);
  document.addEventListener('visibilitychange', () => document.hidden ? pause() : play());
  reduced.addEventListener('change', () => reduced.matches ? pause() : play());
  box.addEventListener('focusin', pause);
  box.addEventListener('focusout', resumeLater);
  box.addEventListener('pointerdown', () => { holding = true; pause(); });
  const release = () => {
    if (!holding) return;
    holding = false;
    resumeLater();
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  track.addEventListener('wheel', event => {
    if (event.deltaX || event.shiftKey) { pause(); resumeLater(); }
  }, {passive:true});
  // Native scrolling handles touch dragging. Recenter a cloned edge after a swipe.
  track.addEventListener('scroll', () => {
    if (track.classList.contains('pd-flow')) return;
    // Ignore the instantaneous reposition made by show() during a crossfade.
    if (!isStrip && Math.abs(track.scrollLeft - photos[active].offsetLeft) < 1 &&
        (countdown || box.querySelector('.pd-crossfade'))) return;
    if (isStrip) resumeLater();
    else pause();
    clearTimeout(settling);
    settling = setTimeout(() => {
      if (track.scrollWidth <= track.clientWidth || !step()) return;
      const n = Math.round(track.scrollLeft / step()) - (isRail ? 1 : 0);
      if (n < 0 || n >= dots.length) show(n, false);
      else mark(n);
      if (!isStrip) play();
    }, 130);
  });
  dots.forEach((dot, i) => dot.addEventListener('click', () => show(i)));
  box.querySelector('.pd-next').addEventListener('click', () => show(active + 1));
  box.querySelector('.pd-prev').addEventListener('click', () => show(active - 1));
  box.addEventListener('keydown', event => {
    if (['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(event.key)) pause();
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    show(active + (event.key === 'ArrowRight' ? 1 : -1));
    if (dots.includes(event.target)) dots[active].focus({preventScroll:true});
  });
  new ResizeObserver(() => {
    if (isStrip) pause();
    track.tabIndex = track.scrollWidth > track.clientWidth ? 0 : -1;
    show(active, false);
    if (isStrip) play();
  }).observe(track);
  show(active, false);
}

function localPhone(value) {
  return value.trim()
    .replace(/[০-৯]/g, digit => '০১২৩৪৫৬৭৮৯'.indexOf(digit))
    .replace(/[\s()-]/g, '')
    .replace(/^\+?880/, '0');
}

function orderKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function purchaseConsent(submit) {
  let config;
  try {
    config = JSON.parse(document.getElementById('store').textContent)?.metaPurchase;
  } catch { return; }
  if (typeof config?.pixelId !== 'string' || !/^[1-9]\d{4,24}$/.test(config.pixelId) ||
      typeof config.capi !== 'boolean') return;

  const label = document.createElement('label');
  label.className = 'pd-meta';
  label.innerHTML = `<input type="checkbox" id="pd-meta-consent" autocomplete="off">
    <span><strong>বিজ্ঞাপনের ফল মাপতে সম্মতি দিচ্ছি (ঐচ্ছিক)</strong>
      <small>Meta এই অর্ডারের পণ্য, পরিমাণ, মোট দাম, ব্রাউজারের তথ্য ও আইপি ঠিকানা পাবে এবং বিজ্ঞাপনের কুকি ব্যবহার করতে পারবে।${config.capi ?
        ' মোবাইল নম্বরটি হ্যাশ করে পাঠানো হবে, যাতে Meta অ্যাকাউন্টের সঙ্গে মিলিয়ে দেখতে পারে।' : ''}
      সম্মতি ছাড়াও অর্ডার করতে পারবেন।</small>
    </span>`;
  submit.before(label);
  const input = label.querySelector('input');
  input.checked = false;
  window.addEventListener('pageshow', () => { input.checked = false; });
  return {input, pixelId: config.pixelId, capi: config.capi};
}

function purchaseOptIn(option) {
  if (!option?.input.checked) return;
  const {pixelId, capi} = option;
  const meta = {consent: true, pixelId, capi};
  if (capi) {
    const click = new URLSearchParams(location.search).get('fbclid');
    if (click && /^[A-Za-z0-9_-]{1,500}$/.test(click)) meta.fbclid = click;
  }
  return meta;
}

export function initDetail(site, product, revision, ui) {
  document.querySelectorAll('.pd-gallery').forEach(box => initGallery(box, site.slides));
  const form = document.getElementById('pd-form');
  if (!form) return;
  const {bn, money, esc} = ui;
  const t = site.checkout;
  const get = id => form.querySelector('#pd-' + id);
  const error = form.querySelector('.pd-error');
  const submit = form.querySelector('.pd-submit');
  const consent = purchaseConsent(submit);
  const fields = form.elements;
  let quantity = 1;
  let pending = false;
  let attempt;
  const coupon = get('coupon');
  const apply = get('apply');
  const message = get('coupon-info');
  let applied = null;
  let quote = null;
  const picker = document.querySelector('.pd-pick');
  const options = picker.querySelector('.pd-choices');
  const packButtons = [...options.querySelectorAll('[data-pack]')];
  const sizeButtons = [...options.querySelectorAll('[data-fit]')];
  const variants = form.querySelectorAll('[name="variant"]');
  const sizes = form.querySelectorAll('[name="size"]');
  const saved = ui.shopping.resume();
  if (saved) {
    variants[saved.variant].checked = true;
    const size = [...sizes].find(input => input.value === saved.size);
    if (size) size.checked = true;
    quantity = saved.quantity;
  }

  function remember() {
    if (!form.isConnected || pending) return;
    const variant = Number(fields.namedItem('variant').value);
    const size = product.variants[variant].needsSize ? form.querySelector('input[name="size"]:checked')?.value : '';
    ui.shopping.save(variant, size || '', quantity);
  }
  document.addEventListener('click', event => {
    if (!event.defaultPrevented && event.target.closest('a[href="#order"]')) {
      remember();
      startCheckout();
    }
  });

  options.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (pending || !form.isConnected || !button) return;
    const choice = button.hasAttribute('data-pack')
      ? variants[Number(button.dataset.pack)] : sizes[Number(button.dataset.fit)];
    if (choice && !choice.matches(':disabled')) {
      choice.checked = true;
      error.hidden = true;
      updateChoice();
    }
  });

  function update() {
    const variant = Number(fields.namedItem('variant').value);
    const chosen = product.variants[variant];
    const zone = fields.namedItem('zone').value;
    const fee = zone === 'outside' ? site.outsideFee : site.insideFee;
    const subtotal = chosen.price * quantity;
    get('size').hidden = get('size').disabled = !chosen.needsSize;
    picker.querySelector('#pd-unit-price').textContent = money(chosen.price);
    // The comparison price and offer are for the first (full) package only.
    picker.querySelectorAll('.pd-before, .pd-offer').forEach(node => node.hidden = variant !== 0);
    picker.querySelector('.pd-fitting').hidden = !chosen.needsSize;
    packButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === variant)));
    sizeButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(sizes[i].checked)));
    if (sizes[0] && (!chosen.needsSize || [...sizes].some(size => size.checked))) sizes[0].setCustomValidity('');
    get('minus').disabled = quantity === 1;
    get('plus').disabled = quantity === 20;
    get('count').value = bn(quantity);
    get('subtotal').textContent = money(subtotal);
    const size = chosen.needsSize && form.querySelector('input[name="size"]:checked')?.value;
    get('choice').textContent = `${chosen.name}${size ? ' (' + size + ')' : ''} × ${bn(quantity)}`;
    get('line').textContent = money(subtotal);
    get('zone').textContent = `${t.delivery} (${t[zone]})`;
    get('fee').textContent = money(fee);
    const discount = applied?.discount || 0;
    const total = subtotal - discount + fee;
    get('discount').hidden = !discount;
    get('saving').textContent = '−' + money(discount);
    get('total').textContent = money(total);
    document.dispatchEvent(new CustomEvent('pd-selection',{detail:{slug:product.slug,variant,size:size || '',quantity}}));
    return {variant, zone, quantity, total, ...(applied ? {coupon:applied.code} : {})};
  }

  function showCoupon(text = '', invalid = false) {
    message.textContent = text;
    coupon.setAttribute('aria-invalid',String(invalid));
    coupon.readOnly = !!applied;
    apply.textContent = applied ? 'মুছুন' : 'প্রয়োগ করুন';
    apply.disabled = !!quote;
    submit.disabled = !!quote || pending;
    update();
  }

  async function applyCoupon() {
    if (pending) return;
    const code = coupon.value.trim();
    if (!code) {
      showCoupon('কুপন কোড লিখুন।',true);
      coupon.focus();
      return;
    }
    quote?.controller.abort();
    const controller = new AbortController();
    const variant = Number(fields.namedItem('variant').value);
    quote = {controller,variant,quantity};
    applied = null;
    error.hidden = true;
    showCoupon('কুপন যাচাই করা হচ্ছে…');
    const timeout = setTimeout(()=>controller.abort(),12000);
    try {
      const response = await fetch('/api/coupon',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({coupon:code,revision,slug:product.slug,variant,quantity}),
        signal:controller.signal
      });
      const result = await response.json();
      if (quote?.controller !== controller) return;
      quote = null;
      if (!response.ok) {
        showCoupon((result.error || 'কুপনটি প্রয়োগ করা যায়নি।')+' কুপন ছাড়া অর্ডার করতে কোড মুছুন।',true);
        return;
      }
      applied = {code:result.code,discount:result.discount,variant,quantity};
      coupon.value = result.code;
      showCoupon(money(result.discount)+' ছাড় পেয়েছেন।');
    } catch {
      if (quote?.controller !== controller) return;
      quote = null;
      showCoupon('কুপন যাচাই করা যায়নি। আবার চেষ্টা করুন।',true);
    } finally {
      clearTimeout(timeout);
    }
  }
  apply.addEventListener('click',()=>{
    if (!applied) return applyCoupon();
    applied = null;
    coupon.value = '';
    showCoupon();
    coupon.focus();
  });
  coupon.addEventListener('input',()=>{
    quote?.controller.abort();
    quote = applied = null;
    showCoupon();
  });
  coupon.addEventListener('keydown',event=>{
    if (event.key==='Enter') {
      event.preventDefault();
      if (!applied && !quote) applyCoupon();
    }
  });
  function updateChoice() {
    const price = quote || applied;
    if (price && (price.variant !== Number(fields.namedItem('variant').value) || price.quantity !== quantity)) {
      applyCoupon();
    } else update();
    remember();
  }
  const saveActions = picker.querySelector('#pd-saved-actions');
  const currentVariant = () => Number(fields.namedItem('variant').value);
  const savedMessage = picker.querySelector('.saved-note');
  saveActions.querySelector('#pd-add-cart').onclick = () => {
    if (pending || !form.isConnected) return;
    const variant = currentVariant();
    const size = product.variants[variant].needsSize ? form.querySelector('input[name="size"]:checked')?.value : '';
    if (size==null) {
      savedMessage.textContent = 'কার্টে রাখার আগে সাইজ বেছে নিন।';
      sizeButtons.find(button=>!button.disabled)?.focus();
      return;
    }
    if (!window.maheraStockBlocked?.()) ui.saved.add(variant,size,quantity);
  };
  saveActions.querySelector('#pd-wish').onclick = () => ui.saved.toggle(currentVariant());

  let initiated = false;
  function startCheckout() {
    if (initiated || !form.isConnected || !ui.pixel?.allowed || window.maheraStockBlocked?.()) return;
    initiated = true;
    ui.pixel.track('InitiateCheckout',ui.productEvent(product,currentVariant(),quantity));
  }
  ui.shopping.restore = line => {
    if (pending || !form.isConnected) return;
    variants[line.variant].checked = true;
    for (const input of sizes) input.checked = input.value===line.size;
    quantity = line.quantity;
    updateChoice();
    if (window.maheraStockBlocked?.()) return;
    location.hash = 'order';
    document.querySelector('#order').focus();
    startCheckout();
  };
  form.addEventListener('input',startCheckout);
  form.addEventListener('click',event=>{
    if (event.target.closest('#pd-minus,#pd-plus,.pd-submit')) startCheckout();
  });
  get('minus').addEventListener('click', () => { quantity = Math.max(1, quantity - 1); updateChoice(); });
  get('plus').addEventListener('click', () => { quantity = Math.min(20, quantity + 1); updateChoice(); });
  form.addEventListener('change', event => {
    if (event.target.type === 'radio') updateChoice();
  });
  form.addEventListener('input', event => {
    event.target.setCustomValidity('');
    error.hidden = true;
  });
  update();
  if (location.hash==='#order') startCheckout();
  form.noValidate = true;
  form.addEventListener('submit', async event => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (window.maheraStockBlocked?.()) return;
    startCheckout();
    if (!form.isConnected || pending || quote) return;
    if (!applied && coupon.value.trim()) {
      await applyCoupon();
      if (applied) showCoupon('ছাড়ের পর মোট মূল্য দেখে অর্ডার নিশ্চিত করুন।');
      else coupon.focus();
      return;
    }
    const selection = update();
    const data = new FormData(form);
    const name = data.get('name').trim();
    const address = data.get('address').trim();
    const phone = localPhone(data.get('phone'));
    fields.namedItem('name').setCustomValidity([...name].length < 2 ? 'আপনার পুরো নাম লিখুন।' : '');
    fields.namedItem('phone').setCustomValidity(/^01[3-9]\d{8}$/.test(phone) ? '' : '১১ সংখ্যার সঠিক মোবাইল নম্বর লিখুন।');
    fields.namedItem('address').setCustomValidity([...address].length < 6 ? 'ডেলিভারির জন্য পুরো ঠিকানা লিখুন।' : '');
    const firstSize = get('size').querySelector('input');
    firstSize?.setCustomValidity(!get('size').disabled && !data.get('size') ? 'একটি সাইজ বেছে নিন।' : '');
    if (!form.reportValidity()) return;

    const body = {revision, slug: product.slug, ...selection, name, phone, address, size: data.get('size') || ''};
    const fingerprint = JSON.stringify(body);
    // A retry with the same details must reuse the key if the original response was lost.
    if (attempt?.fingerprint !== fingerprint) attempt = {fingerprint, requestId: orderKey()};
    // Consent is specific to this submission and never changes the order retry key.
    const metaPurchase = purchaseOptIn(consent);
    if (consent) consent.input.disabled = true;
    pending = true;
    options.inert = saveActions.inert = true;
    error.hidden = true;
    submit.disabled = true;
    submit.setAttribute('aria-busy', 'true');
    form.querySelectorAll('fieldset').forEach(group => { group.disabled = true; });
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 20000);
    try {
      const response = await fetch('/api/order', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'Accept': 'application/json'},
        body: JSON.stringify({...body, requestId: attempt.requestId, metaPurchase, utm: ui.shopping.utm}),
        signal: abort.signal
      });
      const result = await response.json();
      if (!response.ok) {
        error.textContent = result.error || 'অর্ডার গ্রহণ করা যায়নি। তথ্য যাচাই করে আবার চেষ্টা করুন।';
        if (applied && [409,422].includes(response.status)) {
          applied = null;
          showCoupon('কোডটি আবার প্রয়োগ করুন অথবা কুপন ছাড়া অর্ডার করতে কোড মুছুন।',true);
        }
        if (response.status === 409) {
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.textContent = 'পেজ রিফ্রেশ করুন';
          retry.addEventListener('click', () => window.location.reload());
          error.append(' ', retry);
        }
      } else if (result.id && Number.isFinite(result.total)) {
        const receipt = document.createElement('div');
        receipt.className = 'pd-card pd-receipt';
        receipt.tabIndex = -1;
        receipt.setAttribute('role', 'status');
        receipt.innerHTML = `<h3>${esc(t.success)}</h3>
          <p>অর্ডার নম্বর <b>${esc(String(result.id))}</b></p>
          <p>${esc(product.name)} • ${esc(product.variants[selection.variant].name)} × ${bn(quantity)}</p>
          <p>${esc(t.total)} <b>${money(result.total)}</b></p>
          ${applied ? `<p>কুপন ${esc(applied.code)} · ছাড় ${money(applied.discount)}</p>` : ''}
          <a class="btn pd-track-order" href="/order/track">অর্ডার ট্র্যাক করুন</a>
          <a href="/">হোমপেজে ফিরুন</a>`;
        picker.querySelectorAll('.pd-choices, .pd-note, .pd-cost').forEach(node => node.remove());
        picker.querySelector('.pd-top-button').textContent = t.success;
        ui.shopping.complete(result.id);
        ui.saved.bought(selection,body.size);
        saveActions.remove();
        form.replaceWith(receipt);
        receipt.focus();
        try {
          ui.pixel?.purchase(metaPurchase, result, product.slug, selection.quantity);
        } catch {
          // Blocking the pixel must never turn a confirmed order into a failed checkout.
        }
        return;
      } else {
        throw new Error('Unexpected order response');
      }
    } catch {
      error.textContent = 'অর্ডারের নিশ্চয়তা পাওয়া যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করে একই তথ্য দিয়ে আবার চেষ্টা করুন।';
    } finally {
      clearTimeout(timeout);
      if (form.isConnected) {
        pending = false;
        options.inert = saveActions.inert = false;
        form.querySelectorAll('fieldset').forEach(group => { group.disabled = false; });
        if (consent) consent.input.disabled = false;
        submit.disabled = false;
        submit.removeAttribute('aria-busy');
        update();
        error.hidden = false;
        error.focus();
      }
    }
  });
}
