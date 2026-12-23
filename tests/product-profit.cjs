'use strict';

const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {runDevices} = require('./mobile.cjs');

function seed(tmp) {
  assert(/^mahera-ui-mobile-[a-zA-Z0-9_-]+$/.test(path.basename(tmp)));
  assert.equal(path.dirname(tmp),path.resolve(require('node:os').tmpdir()));
  execFileSync('php',['-r',String.raw`
    define('MAHERA_RENDER',true);
    require 'app/api.php';
    $db=Mahera\database($argv[1]);
    $put=$db->prepare("INSERT INTO orders
        (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
        VALUES (?,?,'fixture',?,'delivered',?,?,?,?,2,?,'inside',0,?,'Private buyer','01700000123','Private street')");
    $write=static fn($data)=>Mahera\writeBusiness($db,$data+[
        'date'=>Mahera\businessToday(),'requestId'=>bin2hex(random_bytes(16))
    ]);
    $catalog=array_values(array_column(Mahera\businessCatalog($db),null,'slug'));
    foreach ([[1000,600],[500,550],[750,650]] as $i=>[$price,$cost]) {
        $line=$catalog[$i];
        $write(['kind'=>'purchase','sku'=>$line['sku'],'quantity'=>4,'unitCost'=>$cost,'supplier'=>'Fixture']);
        $id='profit-'.$i;
        $put->execute([$id,$id,gmdate('c'),$line['slug'],$line['product'],$line['variant'],$line['size'],$price,$price*2]);
        Mahera\recordBusinessDate($db,$id,'delivered');
    }
    $write(['kind'=>'expense','category'=>'বিজ্ঞাপন','amount'=>450,'note'=>'Fixture']);
    // The same-day manual entry supersedes Meta. Yesterday only Meta is present.
    $db->exec("CREATE TABLE facebook_ads_accounts (account_id TEXT PRIMARY KEY, version TEXT, credentials TEXT, snapshot TEXT)");
    $date=new DateTimeImmutable(Mahera\businessToday());
    $snapshot=[
        'name'=>'Fixture','currency'=>'USD','bdtRate'=>'120','timezone'=>'Asia/Dhaka','checkedAt'=>gmdate('c'),
        'since'=>$date->modify('-6 days')->format('Y-m-d'),'until'=>Mahera\businessToday(),
        'daily'=>[
            $date->modify('-1 day')->format('Y-m-d')=>['spend'=>'0.75'],
            Mahera\businessToday()=>['spend'=>'9.99']
        ]
    ];
    $db->prepare("INSERT INTO facebook_ads_accounts VALUES ('2000','fixture','fixture',?)")
        ->execute([json_encode($snapshot,JSON_THROW_ON_ERROR)]);
  `,tmp],{windowsHide:true});
}

async function productProfit(page,device,tmp,password) {
  const find = selector=>page.locator(selector);
  const ready = ()=>find('#productProfit[aria-busy=false] #ppTotals').waitFor();
  const submit = async selector=>{
    await Promise.all([page.waitForResponse(r=>r.url().includes('/api/admin/product-profit?')),find(selector).press('Enter')]);
    await ready();
  };
  await page.goto('/admin/product-profit');
  await find('#auth').waitFor();
  if (await find('#auth [name=key]').count()) {
    seed(tmp);
    await find('#auth [name=key]').fill(fs.readFileSync(path.join(tmp,'setup-key.txt'),'utf8'));
    await find('#auth [name=repeat]').fill(password);
  }
  await find('#auth [name=password]').fill(password);
  await find('#auth button').tap();
  await ready();
  assert.equal(await find('.pp-item').count(),3);
  assert.deepEqual(await find('.pp-stats strong').allInnerTexts(),['৳৪,৫০০','৳৪৫০','৳৯০','৳৩৬০']);
  assert.equal(await find('.pp-net b').first().innerText(),'৳৫৬০');
  for (const width of [320,390,768,1350]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>document.fonts.ready);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
      [...document.querySelectorAll('#ppTotals,#ppCsv,.pp-range button,.pp-item summary')]
        .every(el=>el.scrollWidth<=el.clientWidth+1)),device+' overflow at '+width);
    if (process.env.MAHERA_SHOTS) await page.screenshot({
      path:path.join(process.env.MAHERA_SHOTS,device+'-product-profit-'+width+'.png'),scale:'css'
    });
  }
  await find('#ppSort').selectOption('loss');
  assert.equal(await find('.pp-net b').first().innerText(),'−৳২২০');
  await find('.pp-item summary').first().press('Enter');
  await find('.pp-item[open] dl').waitFor();
  assert.match(await find('.pp-item[open] dl').innerText(),/খাতার বিজ্ঞাপন\s*৳১০০/);
  await find('.pp-item summary').first().press('Enter');
  await submit('[data-pp=today]');
  assert.deepEqual(await find('.pp-stats strong').allInnerTexts(),['৳৪,৫০০','৳৪৫০','৳০','৳৪৫০']);
  const [download] = await Promise.all([page.waitForEvent('download'),find('#ppCsv').press('Enter')]);
  const day=await find('.pp-range [name=from]').inputValue();
  assert.equal(download.suggestedFilename(),'mahera-product-profit-'+day+'-'+day+'.csv');
  const csv=fs.readFileSync(await download.path(),'utf8');
  assert(csv.includes('"-200"') && csv.includes('"600"'));
  assert.doesNotMatch(csv,/Private|Fixture|01700000123/);
  await download.delete();
  await find('.pp-range [name=from]').fill('1900-01-01');
  await find('.pp-range [name=to]').fill('1900-01-01');
  await submit('.pp-range [type=submit]');
  assert.match(await find('#ppList').innerText(),/কোনো বিক্রি বা খরচ নেই/);
  assert(await find('#ppCsv').isDisabled());
  assert.equal(await find('.pp-stats strong').last().innerText(),'—');
  assert.match(await find('.pp-warning').innerText(),/Meta রিপোর্ট পাওয়া যায়নি/);
}

runDevices(productProfit).catch(error=>{console.error(error);process.exitCode=1;});
