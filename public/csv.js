'use strict';

// UTF-8 BOM for Bengali spreadsheet import. Quote delimiters, quotes and newlines.
// Values that could become formulas are text. Signed number values stay numeric.
function downloadCsv(filename,headers,rows) {
  const cell = value=>{
    let text = String(value ?? '').replace(/\0/g,'');
    if (typeof value==='string' && /^(?:[\t\r\n]|[\s\u200B-\u200F\u202A-\u202E\u2060\uFEFF]*[=+\-@＝＋－＠])/.test(text)) text="'"+text;
    return '"'+text.replace(/"/g,'""')+'"';
  };
  const lines = [headers,...rows].map(row=>row.map(cell).join(',')+'\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff',...lines],{type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try { link.click(); }
  finally {
    link.remove();
    // Give mobile browsers time to open their file preview.
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
}
