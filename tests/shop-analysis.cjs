'use strict';

// Synthetic receipts only. The parent runner creates one isolated store per test.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

const day = '2022-01-03';
const privateData = /PRIVATE|01700000678|Partial item|Returned item|Prior day|Next day/;
function seed(tmp) {
  assert.equal(path.dirname(tmp),path.resolve(os.tmpdir()));
  assert(/^mahera-ui-mobile-[a-zA-Z0-9_-]+$/.test(path.basename(tmp)));
  execFileSync('php',['-r',`
    $db=new PDO('sqlite:'.$argv[1]);
    $db->beginTransaction();
    $db->exec('CREATE TABLE manual_orders (orderId TEXT PRIMARY KEY REFERENCES orders(id), details TEXT NOT NULL);
      CREATE TABLE business_dates (orderId TEXT PRIMARY KEY REFERENCES orders(id), status TEXT NOT NULL, day TEXT NOT NULL)');
    $put=$db->prepare("INSERT INTO orders
      (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
      VALUES (?,?,'fixture',?,?,?,?,?,?,?,?,?,?,?,'PRIVATE buyer','01700000678','PRIVATE address')");
    $product='Rose, "Set"';
    foreach ([
      ['first','2022-01-02T18:00:00+00:00','delivered',$product,'Full','M',2,450,'inside',60,960],
      ['second','2022-01-01T07:00:00+00:00','delivered',$product,'Full','M',1,500,'outside',120,1890],
      ['third','2022-01-03T17:59:59+00:00','delivered',$product,'=1+1','L',2,250,'inside',61,561],
      ['partial','2022-01-03T00:00:00+00:00','partial','Partial item','Other','L',1,900,'inside',0,900],
      ['return','2022-01-03T00:00:00+00:00','returned','Returned item','Other','M',1,800,'inside',0,800],
      ['old','2022-01-02T17:59:59+00:00','delivered','Prior day','Other','L',1,450,'inside',0,450],
      ['next','2022-01-03T18:00:00+00:00','delivered','Next day','Other','M',1,400,'inside',0,400]
    ] as [$id,$date,$status,$name,$variant,$size,$qty,$price,$zone,$fee,$total]) {
      $key='PRIVATE-'.$id;
      $put->execute([$key,$key,$date,$status,$name===$product?'rose':$id,$name,$variant,$size,$qty,$price,$zone,$fee,$total]);
    }
    $manual=['items'=>[
      ['slug'=>'rose','product'=>$product,'variant'=>'Full','size'=>'M','quantity'=>1,'unitPrice'=>500],
      ['slug'=>'rose','product'=>$product,'variant'=>'Full','size'=>'L','quantity'=>2,'unitPrice'=>550],
      ['slug'=>'bag','product'=>'Bag','variant'=>'@Pocket','size'=>'','quantity'=>3,'unitPrice'=>80]
    ],'discount'=>70,'advance'=>300,'note'=>'PRIVATE memo','transactionId'=>'PRIVATE PAYMENT'];
    $db->prepare('INSERT INTO manual_orders VALUES(?,?)')->execute(['PRIVATE-second',json_encode($manual,JSON_THROW_ON_ERROR)]);
    $db->exec("INSERT INTO business_dates VALUES('PRIVATE-second','delivered','2022-01-03')");
    $db->commit();
  `,path.join(tmp,'mahera.sqlite')],{windowsHide:true});
}

async function shopAnalysis(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const filter = find('#variantProduct');
  const rows = find('#variantRows [data-variant-row]');
  const sizes = find('#sizeMix [data-size-row]');
  const receipts = find('#variantTotals');
  const variants = find('#salesVariants');
  const zones = find('#salesZones');
  await page.goto('/admin/sales');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    seed(tmp);
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await variants.waitFor();

  const requests = [];
  page.on('request',request=>{
    const route = new URL(request.url()).pathname;
    if (request.method()==='POST' && !['/api/steadfast/poll','/api/admin/fraud-retry'].includes(route)) requests.push(route);
  });
  async function report(date) {
    for (const field of ['from','to']) await find('#salesRange [name='+field+']').fill(date);
    const [response] = await Promise.all([page.waitForResponse('**/api/admin/sales'), find('#salesRange button').press('Enter')]);
    assert(response.ok());
    await find('#insights[aria-busy=false] #salesVariants').waitFor();
    return response.json();
  }
  async function csv(button,name) {
    const [download] = await Promise.all([page.waitForEvent('download'),find(button).press('Enter')]);
    try {
      assert.equal(download.suggestedFilename(),'mahera-'+name+'-'+day+'-'+day+'.csv');
      const file = fs.readFileSync(await download.path(),'utf8');
      assert.equal(file.charCodeAt(0),0xfeff);
      assert.doesNotMatch(file,privateData);
      return file.slice(1).trimEnd().split('\r\n');
    } finally {
      await download.delete();
    }
  }
  async function metric(zone,values) {
    const section = zones.locator('[data-zone='+zone+']');
    const keys = ['delivered','quantity','revenue','fee','average'];
    for (const [i,key] of keys.entries()) {
      const text = await section.locator('[data-metric='+key+']').innerText();
      assert.equal(text.trim(),values[i],zone+' '+key);
    }
  }
  async function layout(width) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>document.fonts.ready);
    for (const panel of [variants,zones]) {
      assert(await panel.evaluate(root=>document.documentElement.scrollWidth<=innerWidth+1 &&
        root.scrollWidth<=root.clientWidth+1 && [...root.querySelectorAll('button')].every(button=>
          button.scrollWidth<=button.clientWidth+1 && button.offsetHeight>=44)),device+' at '+width+'px');
      if (process.env.MAHERA_SHOTS && width!==768) {
        // Leave room for the sticky app bar when capturing tall phone sections.
        if (width<400) await page.setViewportSize({width,height:1400});
        await panel.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
        const id = await panel.getAttribute('id');
        await panel.screenshot({path:path.join(process.env.MAHERA_SHOTS,device+'-'+id+'-'+width+'.png'),scale:'css'});
        if (width<400) await page.setViewportSize({width,height:900});
      }
    }
  }

  const payload = await report(day);
  assert.doesNotMatch(JSON.stringify(payload),privateData);
  assert.equal(await find('#salesRevenue').innerText(),'৳৩,৪১১');
  assert.equal(await rows.count(),4);
  assert.equal(await sizes.count(),3);
  assert.match(await receipts.innerText(),/১০ পিস/);
  assert.match(await receipts.innerText(),/৳৩,২৪০/);
  assert.match(await rows.filter({hasText:'Full'}).filter({hasText:'M'}).innerText(),/৳১,৪০০/);
  assert.match(await rows.filter({hasText:'Bag'}).innerText(),/সাইজ নেই/);
  assert.match(await sizes.filter({hasText:'L'}).innerText(),/৪/);
  assert.match(await sizes.filter({hasText:'M'}).innerText(),/৩/);
  assert.match(await sizes.filter({hasText:'সাইজ নেই'}).innerText(),/৩/);
  await metric('inside',['২','৪','৳১,৫২১','৳১২১','৳৭৬১']);
  await metric('outside',['১','৬','৳১,৮৯০','৳১২০','৳১,৮৯০']);
  for (const width of [320,390,768,1350]) await layout(width);

  // The product filter is local. An unsubmitted date must never affect either export.
  await find('#salesRange [name=from]').fill('2022-01-02');
  await filter.selectOption('rose');
  assert.equal(await rows.count(),3);
  assert.equal(await sizes.count(),2);
  assert.match(await receipts.innerText(),/৭ পিস/);
  assert.match(await receipts.innerText(),/৳৩,০০০/);
  assert.equal(await rows.filter({hasText:'Bag'}).count(),0);
  const file = await csv('#variantCsv','variants');
  assert.equal(file.length,4);
  assert.equal(file[0],'"শুরু","শেষ","পণ্য","প্যাকেজ","সাইজ","পিস","ছাড়ের আগে পণ্যমূল্য"');
  const prefix = '"'+day+'","'+day+'","Rose, ""Set""",';
  assert(file.includes(prefix+'"Full","M","3","1400"'));
  assert(file.includes(prefix+'"Full","L","2","1100"'));
  assert(file.includes(prefix+'"\'=1+1","L","2","500"'));
  const area = await csv('#zoneCsv','zones');
  assert.equal(area.length,3);
  assert.equal(area[0],'"শুরু","শেষ","এলাকা","অর্ডার","পিস","মোট বিক্রি","ডেলিভারি চার্জ","গড় অর্ডার মূল্য"');
  assert(area.includes('"'+day+'","'+day+'","ঢাকার ভেতরে","2","4","1521","121","761"'));
  assert(area.includes('"'+day+'","'+day+'","ঢাকার বাইরে","1","6","1890","120","1890"'));

  await find('#variantClear').press('Enter');
  assert(await filter.evaluate(el=>el===document.activeElement));
  assert.equal(await filter.inputValue(),'');
  assert.equal(await rows.count(),4);
  assert.equal(await sizes.count(),3);
  const all = await csv('#variantCsv','variants');
  assert.equal(all.length,5);
  assert(all.includes('"'+day+'","'+day+'","Bag","\'@Pocket","","3","240"'));
  assert.deepEqual(requests,['/api/admin/sales']);

  await filter.selectOption('bag');
  await report('2022-01-04');
  assert.equal(await filter.inputValue(),'');
  assert.equal(await rows.count(),1);
  assert.match(await rows.innerText(),/Next day/);
  await metric('outside',['০','০','৳০','৳০','—']);
  await report('2022-01-05');
  for (const button of ['#variantCsv','#zoneCsv','#variantProduct']) assert(await find(button).isDisabled());
  assert.equal(await rows.count(),0);
  assert.match(await variants.innerText(),/ডেলিভারি হয়নি/);
  assert.match(await zones.innerText(),/ডেলিভারি হয়নি/);
  assert.doesNotMatch(await find('#insights').innerText(),/NaN|Infinity|Next day/);
  assert.deepEqual(requests,Array(3).fill('/api/admin/sales'));
  console.log('PASS',device,'delivery dates, size totals, local product selection, zones and fee averages, filtered private CSV and empty state');
}

runDevices(shopAnalysis).catch(error=>{console.error(error);process.exitCode=1;});
