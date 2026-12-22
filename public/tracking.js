const get = id => document.getElementById(id);
const form = get('trackingForm');
const submit = form.querySelector('button[type=submit]');
const error = get('trackingError');
const result = get('trackingResult');
const statusText = {
  new:'অর্ডার নেওয়া হয়েছে', confirmed:'অর্ডার নিশ্চিত হয়েছে', preorder:'প্রি-অর্ডার নেওয়া হয়েছে',
  rts:'পাঠানোর জন্য প্রস্তুত', shipped:'পাঠানো হয়েছে', delivered:'ডেলিভারি হয়েছে',
  partial:'আংশিক ডেলিভারি হয়েছে', pending_return:'ফেরতের অপেক্ষায়', returned:'ফেরত এসেছে',
  pending_cancel:'বাতিলের অপেক্ষায়', cancelled:'অর্ডার বাতিল হয়েছে', lost:'পার্সেল হারিয়েছে'
};
const serviceText = {
  requested:'আবেদন নেওয়া হয়েছে', approved:'অনুমোদন হয়েছে', received:'পণ্য ফেরত পাওয়া গেছে',
  completed:'সম্পন্ন হয়েছে', cancelled:'বাতিল হয়েছে'
};

function showResult(order) {
  get('trackingId').textContent = order.id;
  get('trackingDate').textContent = new Date(order.createdAt).toLocaleDateString('bn-BD',
    {timeZone:'Asia/Dhaka',year:'numeric',month:'long',day:'numeric'});
  get('trackingTotal').textContent = '৳' + order.total.toLocaleString('bn-BD');
  get('trackingCode').textContent = order.trackingCode || '';
  result.querySelector('[data-parcel]').hidden = !order.trackingCode;
  const service = order.afterSales;
  result.querySelector('[data-service]').hidden = !service;
  if (service) {
    get('serviceType').textContent = service.type === 'exchange' ? 'এক্সচেঞ্জ' : 'রিটার্ন';
    get('serviceState').textContent = serviceText[service.status] || 'প্রক্রিয়াধীন';
  }
  const status = get('trackingStatus');
  status.textContent = statusText[order.status] || 'প্রক্রিয়াধীন';
  form.reset();
  form.hidden = true;
  result.hidden = false;
  status.focus();
}

let pending;
function setBusy(busy) {
  form.setAttribute('aria-busy',String(busy));
  form.elements.id.readOnly = form.elements.phone.readOnly = busy;
  submit.disabled = busy;
  submit.textContent = busy ? 'অর্ডার খোঁজা হচ্ছে…' : 'অর্ডারের অবস্থা দেখুন';
}

form.addEventListener('submit',async event=>{
  event.preventDefault();
  if (pending) return;
  const request = pending = new AbortController();
  error.hidden = true;
  setBusy(true);
  const timeout = setTimeout(()=>request.abort(),15000);
  try {
    const response = await fetch('/api/track',{
      method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
      body:JSON.stringify({id:form.elements.id.value.trim(),phone:form.elements.phone.value.trim()}),
      signal:request.signal
    });
    const data = await response.json();
    if (request !== pending) return;
    if (response.ok) showResult(data);
    else {
      error.textContent = data.error || 'অর্ডার খুঁজে পাওয়া যায়নি। আবার চেষ্টা করুন।';
      error.hidden = false;
    }
  } catch {
    if (request !== pending) return;
    error.textContent = 'অর্ডার দেখা যাচ্ছে না। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।';
    error.hidden = false;
  } finally {
    clearTimeout(timeout);
    if (request === pending) {
      pending = null;
      setBusy(false);
    }
  }
});

function clearLookup() {
  pending?.abort();
  pending = null;
  setBusy(false);
  form.reset();
  form.hidden = false;
  error.hidden = true;
  result.hidden = true;
  result.querySelectorAll('dd,h2,#serviceType').forEach(el=>el.textContent='');
}
get('trackingReset').addEventListener('click',()=>{
  clearLookup();
  form.elements.id.focus();
});
window.addEventListener('pagehide',clearLookup);
try {
  // The storefront stores only this tab's receipt ID. The phone must always be entered.
  const id = JSON.parse(sessionStorage.getItem('mahera.receipt'));
  if (typeof id==='string' && /^MH-[A-F0-9]{12}$/.test(id)) form.elements.id.value = id;
} catch { /* Blocked session storage still allows manual lookup. */ }
setBusy(false);
