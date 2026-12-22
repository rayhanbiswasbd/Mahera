'use strict';

// Insert dated history only in the isolated SQLite owned by runDevices.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

function history(tmp) {
  assert(/^mahera-ui-mobile-[a-zA-Z0-9_-]+$/.test(path.basename(tmp)));
  assert.equal(path.dirname(tmp),path.resolve(require('node:os').tmpdir()));
  execFileSync('php',['-r',`
    $db=new PDO('sqlite:'.$argv[1]);
    $put=$db->prepare("INSERT INTO orders
      (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
      VALUES (?,?,'fixture',?, ?,?,?,'Set','L',?,?,'inside',0,?,'Private buyer','01700000123','Private street')");
    foreach ([
      ['old','2021-06-01','delivered',2,500,'Previous product'],
      ['one','2021-06-03','delivered',1,750,'Sample, "Set"'],
      ['two','2021-06-04','delivered',1,750,'=9+1'],
      ['later','2021-06-04','partial',1,750,'Partial product']
    ] as [$id,$day,$status,$quantity,$price,$name]) {
        $put->execute([$id,$id,$day.'T10:00:00+00:00',$status,$id,$name,$quantity,$price,$quantity*$price]);
    }
  `,path.join(tmp,'mahera.sqlite')],{windowsHide:true});
}

async function salesTrends(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const layout = async width=>{
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>document.fonts.ready);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
      [...document.querySelectorAll('#salesSummary,#salesDownload,.sales-change,#salesProducts')]
        .every(el=>el.scrollWidth<=el.clientWidth+1)),device+' overflow at '+width);
    if (process.env.MAHERA_SHOTS) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-sales-'+width+'.png'),scale:'css'
    });
  };
  async function choose(from,to) {
    await find('#salesRange [name=from]').fill(from);
    await find('#salesRange [name=to]').fill(to);
    await Promise.all([page.waitForResponse('**/api/admin/sales'),find('#salesRange button').press('Enter')]);
    await find('#insights[aria-busy=false] #salesRevenue').waitFor();
  }
  await page.goto('/admin/sales');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    history(tmp);
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await find('#salesRevenue').waitFor();
  await choose('2021-06-03','2021-06-04');
  assert.equal(await find('#salesRevenue').textContent(),'৳১,৫০০');
  assert.match(await find('#salesRevenue + .sales-change').innerText(),/৫০% বেশি.*আগে ৳১,০০০/s);
  assert.match(await find('#salesSummary').innerText(),/অপরিবর্তিত/);
  for (const width of [320,390,1350]) await layout(width);

  // Only submitted filters apply to the file. Check Excel-safe text and private data.
  await find('#salesRange [name=from]').fill('2021-06-02');
  const [download] = await Promise.all([page.waitForEvent('download'),find('#salesDownload').press('Enter')]);
  assert.equal(download.suggestedFilename(),'mahera-sales-2021-06-03-2021-06-04.csv');
  const csv = fs.readFileSync(await download.path(),'utf8');
  assert.equal(csv.charCodeAt(0),0xfeff);
  assert(csv.includes('"নির্বাচিত সময়","2","2","1500"') && csv.includes('"আগের সময়","1","2","1000"'));
  assert(csv.includes('"Sample, ""Set"""') && !csv.includes('"=9+1"'));
  assert.doesNotMatch(csv,/Private|01700000123|Previous product|Partial product/);
  await download.delete();
  await choose('2021-06-05','2021-06-06');
  assert.match(await find('#salesRevenue + .sales-change').innerText(),/১০০% কম/);
  await choose('2021-06-01','2021-06-02');
  assert.doesNotMatch(await find('#salesSummary').innerText(),/%|NaN|Infinity/);
  assert.match(await find('#salesRevenue + .sales-change').innerText(),/আগে ৳০/);
  console.log('PASS',device,'period growth, decline, neutral zero base, date filters, responsive layout and private CSV');
}

runDevices(salesTrends).catch(error=>{console.error(error);process.exitCode=1;});
