'use strict';

function mountReconciliation(container, data, load, requestId) {
  const panel = document.createElement('section');
  panel.className = 'box';
  panel.id = 'reconciliation';
  panel.innerHTML = `<div>
    <h2>${icon('payments')}কুরিয়ারের হিসাব মেলান</h2>
    <small>স্টেটমেন্ট থেকে একসঙ্গে একাধিক পেমেন্ট যাচাই ও জমা দিন।</small>
  </div><button type="button">${icon('upload')} CSV মিলিয়ে দেখুন</button>`;
  container.querySelector('.biz-layout').before(panel);
  panel.querySelector('button').addEventListener('click', openStatement);

  const labels = {
    invalid:'তথ্য সঠিক নয়', duplicate:'একই অর্ডার একাধিকবার', unknown:'অর্ডার পাওয়া যায়নি',
    undelivered:'ডেলিভারি হয়নি', early:'ডেলিভারির আগের তারিখ', settled:'পাওনা নেই',
    reference:'রেফারেন্স আগেই ব্যবহৃত', ready:'মিলেছে'
  };
  function outcome(row) {
    if (row.state!=='mismatch') return labels[row.state];
    return money(Math.abs(row.difference))+(row.difference<0?' কম':' বেশি');
  }
  function previewTable(result) {
    const amount = value=>value==null?'—':money(value);
    const skipped = result.rows.length-result.ready;
    return `<div class="statement-totals">
      <strong class="biz-positive">${bn(result.ready)}টি মিলেছে</strong>
      <strong>প্রাপ্ত ${money(result.amount)}</strong><span>ফি ${money(result.fee)}</span>
      <span class="biz-warning">বাদ ${bn(skipped)}টি</span></div>
      <small>${dashboardDate(result.date,{day:'numeric',month:'long',year:'numeric'})} · শুধু মিলে যাওয়া পেমেন্ট জমা হবে।</small>
      <table aria-label="স্টেটমেন্টের সঙ্গে পাওনার তুলনা">
        <thead><tr><th>অর্ডার ও রেফারেন্স</th><th>পাওনা</th><th>প্রাপ্ত</th><th>ফি</th><th>ফলাফল</th></tr></thead>
        <tbody>${result.rows.map(row=>`<tr data-state="${row.state}">
          <th scope="row"><b>${esc(row.invoice)||'—'}</b>
            <small>লাইন ${bn(row.line)} · ${esc(row.reference)}</small></th>
          <td data-label="পাওনা">${amount(row.due)}</td>
          <td data-label="প্রাপ্ত">${amount(row.amount)}</td>
          <td data-label="ফি">${amount(row.fee)}</td>
          <td data-label="ফলাফল" class="${row.state==='ready'?'biz-positive':'biz-warning'}">${outcome(row)}</td>
        </tr>`).join('')}</tbody>
      </table>`;
  }

  function openStatement() {
    if (busy) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'statementDialog';
    dialog.className = 'biz-dialog';
    dialog.setAttribute('aria-labelledby','statementTitle');
    dialog.innerHTML = `<form id="statementForm" autocomplete="off">
      <div class="biz-heading">
        <h2 id="statementTitle">কুরিয়ারের হিসাব মেলান</h2>
        <button type="button" class="icon" aria-label="বন্ধ করুন" data-dismiss>${icon('close')}</button>
      </div>
      <div class="biz-body" data-editor>
        <p>অগ্রিম ও আগের পেমেন্ট বাদ দিয়ে যে পাওনা বাকি, তার সঙ্গে প্রাপ্ত টাকা ও ফি মিলিয়ে দেখা হবে।</p>
        <div class="biz-pair">
          <label class="col">পেমেন্টের তারিখ
            <input type="date" name="date" required value="${data.today}" max="${data.today}"></label>
          <label class="col">CSV ফাইল বেছে নিন
            <input type="file" name="file" accept=".csv,text/csv"></label>
        </div>
        <label class="col">অথবা CSV পেস্ট করুন
          <textarea name="csv" rows="5" spellcheck="false" required maxlength="131072" dir="ltr"
            placeholder="invoice,amount,fee,reference&#10;MH-1234,৯০০,১০০,PAY-01"></textarea></label>
        <small>প্রথম লাইন রাখুন <code>invoice,amount,fee,reference</code>। এরপর প্রতি লাইনে অর্ডার নম্বর, হাতে পাওয়া টাকা, কুরিয়ার ফি ও রেফারেন্স দিন। রেফারেন্স ঐচ্ছিক।</small>
        <small>পূর্ণ টাকায় হিসাব দিন। সর্বোচ্চ ২৫০টি পেমেন্ট, UTF-8 ফাইলে ১২৮ কেবি।</small>
      </div>
      <div class="biz-body" data-results hidden tabindex="-1"></div>
      <div class="statement-actions">
        <p class="error" role="alert" hidden></p>
        <button type="button" data-statement-edit hidden>আবার সম্পাদনা করুন</button>
        <button type="submit" class="primary" data-preview>হিসাব মিলিয়ে দেখুন ${icon('right')}</button>
        <button type="submit" class="primary" data-post hidden></button>
      </div>
    </form>`;
    const find = selector=>dialog.querySelector(selector);
    const form = find('form');
    const editor = find('[data-editor]');
    const output = find('[data-results]');
    const edit = find('[data-statement-edit]');
    const preview = find('[data-preview]');
    const post = find('[data-post]');
    const error = find('[role=alert]');
    const {csv,file,date} = form.elements;
    let receipt;
    function showError(message) {
      error.textContent = message;
      error.hidden = false;
    }
    function editStatement() {
      receipt = null;
      output.hidden = edit.hidden = post.hidden = error.hidden = true;
      editor.hidden = preview.hidden = false;
      csv.focus();
    }
    edit.addEventListener('click',editStatement);
    file.addEventListener('change',async()=>{
      const selected = file.files[0];
      if (!selected) return;
      error.hidden = true;
      csv.value = '';
      if (selected.size>131072) return showError('সর্বোচ্চ ১২৮ কেবির CSV দিন।');
      try {
        const contents = new TextDecoder('utf-8',{fatal:true}).decode(await selected.arrayBuffer());
        if (file.files[0]===selected) csv.value = contents;
      } catch {
        showError('ফাইলটি পড়া যায়নি। UTF-8 CSV দিন।');
      }
    });
    csv.addEventListener('input',()=>{file.value=''; error.hidden=true;});
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      const commit = !!receipt;
      if (commit && (event.submitter!==post || !confirmLeave())) return;
      error.hidden = true;
      form.inert = true;
      await run(async()=>{
        try {
          const values = {date:date.value,csv:csv.value};
          if (!commit) {
            const result = await api('admin/reconciliation',{action:'preview',...values});
            output.innerHTML = previewTable(result);
            receipt = {action:'confirm',...values,requestId:requestId(),token:result.token};
            output.hidden = edit.hidden = false;
            editor.hidden = preview.hidden = true;
            post.textContent = bn(result.ready)+'টি পেমেন্ট জমা নিশ্চিত করুন';
            post.hidden = !result.ready;
            return;
          }
          const saved = await api('admin/reconciliation',receipt);
          dialog.close();
          notify(bn(saved.posted)+'টি কুরিয়ার পেমেন্ট জমা হয়েছে।');
          if (values.date>=data.from && values.date<=data.to) await load(data.from,data.to);
          else await load(values.date,values.date);
        } catch (e) {
          showError(e.message);
        }
      });
      form.inert = false;
      if (!dialog.open) return;
      if (!error.hidden) error.scrollIntoView({block:'nearest'});
      else if (!output.hidden) {
        output.focus({preventScroll:true});
        dialog.scrollTop = 0;
      }
    });
    find('[data-dismiss]').addEventListener('click',()=>{if (!busy) dialog.close();});
    dialog.addEventListener('cancel',event=>{if (busy) event.preventDefault();});
    dialog.addEventListener('close',()=>dialog.remove());
    container.append(dialog);
    dialog.showModal();
  }
}
