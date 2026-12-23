'use strict';

// Capture once, before any admin navigation. No code or state in web storage.
// A same-origin authenticated POST retains the Strict session cookie.
(() => {
  if (location.pathname!=='/admin/facebook-ads') return;
  const params=new URLSearchParams(location.search);
  if (!['state','code','error'].some(key=>params.has(key))) return;
  history.replaceState(history.state,'',location.pathname);
  let result={action:'exchange',
    state:params.getAll('state').length===1 ? params.get('state') : '',
    code:!params.has('error') && params.getAll('code').length===1 ? params.get('code') : ''};
  window.takeAdsCallback=()=>{ const saved=result; result=null; return saved; };
  window.addEventListener('pagehide',()=>{result=null;},{once:true});
})();
