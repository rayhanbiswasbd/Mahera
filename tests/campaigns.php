<?php
declare(strict_types=1);

// The mock Graph transport in courier-router.php rejects unknown pages.
function exerciseCampaigns(Closure $guest, Closure $admin, string $temp): void
{
    $path='/api/admin/campaigns';
    $ads='/api/admin/facebook-ads';
    $db=new PDO('sqlite:'.$temp.'/mahera.sqlite');
    foreach (['facebook-ads','order'] as $bucket) {
        $db->prepare('DELETE FROM limits WHERE bucket=?')->execute([$bucket.hash('sha256','127.0.0.1')]);
    }
    $guest($path,null,401);
    $guest($path,[],401);
    $admin($path,[],403,false);
    $empty=$admin($path);
    check($empty['accounts']===[],'No ad account initially');
    $today=$empty['today'];
    $connect=static fn(string $id)=>$admin($ads,['action'=>'connect','accountId'=>$id,
        'accessToken'=>'verified-token-demo','version'=>''])['accounts'][0];
    $remove=static fn(array $a)=>$admin($ads,['action'=>'disconnect','accountId'=>$a['id'],'version'=>$a['version']]);
    $query=static fn(array $a)=>['from'=>$today,'to'=>$today,'accountId'=>$a['id'],'version'=>$a['version']];
    $a=$connect('123456789012345');
    $before=$admin($path);
    check(count($before['accounts'])===1 && !isset($before['accounts'][0]['report']),'Report selector is minimal');
    $q=$query($a);
    $admin($path,['from'=>(new DateTimeImmutable($today))->modify('-90 days')->format('Y-m-d')]+$q,422);
    $admin($path,['page'=>'anything']+$q,422);
    $admin($path,['from'=>'2024-02-30']+$q,422);
    $initial=$admin($path,$q);
    $t=$initial['totals'];
    check(count($initial['rows'])===3 && $t['spend']==70 && $t['clicks']===503 && $t['value']==280
        && $t['purchases']==12 && $t['roas']==4 && $t['cpo']==5.83 && $t['spendBdt']===null,
        'Multi-page weighted sums, no generic/website double count and no guessed FX');
    check($initial['rows'][2]['cpo']===null && $initial['rows'][2]['roas']===null
        && !str_contains(json_encode([$before,$initial]),'token-demo') && !isset($initial['paging']),
        'No invalid ratio or leakage of tokens and paging');
    $a=$admin($ads,['action'=>'rate','accountId'=>$a['id'],'version'=>$a['version'],'bdtRate'=>'120'])['accounts'][0];
    $admin($path,$q,409);
    $site=$guest('/api/site');
    $p=$site['site']['products'][0];
    $v=$p['variants'][0];
    $total=$v['price']+$site['site']['outsideFee'];
    $receipt=$guest('/api/order',['requestId'=>bin2hex(random_bytes(16)),'revision'=>$site['revision'],
        'slug'=>$p['slug'],'variant'=>0,'size'=>$v['needsSize']?$p['sizes'][0]:'','quantity'=>1,'zone'=>'outside',
        'total'=>$total,'name'=>'Local demo buyer','address'=>'Private sample address','phone'=>'০১৭০০০০০০০০',
        'utm'=>['source'=>'facebook','campaign'=>'Eid','id'=>'123456789012345678']]);
    $admin('/api/status',['id'=>$receipt['id'],'status'=>'delivered']);
    $result=$admin($path,$query($a));
    [$first,$second]=$result['rows'];
    check($first['roas']==4.4 && $first['cpo']==5 && $first['shop']['orders']===1 && $first['shop']['delivered']===1
        && $first['shop']['revenue']===$total && $first['shopRoas']==round($total/6000,2)
        && $first['shopCpo']==6000 && $second['shop']===null && $result['totals']['shopCpo']==8400,
        'Exact UTM ID match, currency conversion and all-campaign cost');

    $limits=['action'=>'limits','accountId'=>$a['id'],'version'=>$a['version'],
        'budget'=>'10','minRoas'=>'4.4','maxCpo'=>'5','revision'=>''];
    $guest($path,$limits,401);
    $admin($path,$limits,403,false);
    foreach ([['budget'=>'-10'],['maxCpo'=>'0'],['minRoas'=>[]],['maxCpo'=>'25.123'],['token'=>1]] as $bad) {
        $admin($path,$bad+$limits,422);
    }
    $watch=$admin($path,$limits)['watch'];
    check($watch['overBudget'] && $watch['spent']==10.25 && $watch['latest']===null,'Daily account budget uses saved Meta spend');
    $admin($path,$limits,409);
    check($admin($path)['accounts'][0]['watch']===$watch,'Alert preferences persist without querying Meta');

    // An isolated SKU has two FIFO lots. Recorded general advertising is not
    // deducted again from the spend already returned by the campaign API.
    $oid='campaign-sale';
    $db->prepare("INSERT INTO orders
        (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
        VALUES (?,?,'fixture',?,'delivered','campaign-test','Set','Test','M',2,500,'outside',100,1100,
        'Private campaign buyer','01700000000','Private sample address')")->execute([$oid,$oid,gmdate('c')]);
    $db->prepare("INSERT INTO order_utm VALUES (?,'facebook','paid','demo','123456789012345679','','')")->execute([$oid]);
    $unpriced=$admin($path,$query($a))['rows'][1];
    check($unpriced['profit']===null && $unpriced['costs']['missing']===2,'Unknown purchase costs do not become zero');
    $ledger='/api/admin/business';
    $entry=static fn(array $record)=>$admin($ledger,$record+['date'=>$today,'requestId'=>bin2hex(random_bytes(16))]);
    $entry(['kind'=>'expense','category'=>'বিজ্ঞাপন','amount'=>888]);
    $entry(['kind'=>'payment','orderId'=>$oid,'amount'=>1030,'fee'=>70,'reference'=>'Demo payment']);
    $sku=hash('sha256',json_encode(['campaign-test','Test','M'],JSON_THROW_ON_ERROR));
    $seed=$db->prepare("INSERT INTO business_entries(requestId,fingerprint,createdAt,payload) VALUES(?,'fixture',?,?)");
    foreach ([100,200] as $cost) {
        $seed->execute(['campaign-stock-'.$cost,gmdate('c'),json_encode(['kind'=>'adjustment',
            'sku'=>$sku,'slug'=>'campaign-test','product'=>'Set','variant'=>'Test','size'=>'M',
            'quantity'=>1,'date'=>$today,'note'=>'demo','unitCost'=>$cost],JSON_THROW_ON_ERROR)]);
    }
    $ret='/api/admin/returns';
    $case=$admin($ret,['action'=>'create','orderId'=>$oid,'revision'=>0,'orderStatus'=>'delivered',
        'type'=>'return','quantities'=>[1],'reason'=>'Private campaign return'])['id'];
    $step=static fn($from,$status,$extra=[])=>$admin($ret,['action'=>'update','id'=>$case,'from'=>$from,'status'=>$status]+$extra);
    $step('requested','approved');
    $step('approved','received');
    $step('received','completed',['refund'=>300,'reference'=>'Demo refund']);
    $admin($ret,['action'=>'adjust','id'=>$case,'revision'=>0,'orderStatus'=>'delivered',
        'resalable'=>[1],'expense'=>10,'note'=>'Demo']);
    $settled=$admin($path,$query($a));
    $net=$settled['rows'][1];
    check($net['profit']==-1880 && $net['costs']['cost']===300 && $net['costs']['recovery']===100
        && $net['costs']['fees']===70 && $net['costs']['refunds']===300 && $net['costs']['returnExpenses']===10
        && $settled['rows'][2]['profit']===null,'UTM cohort uses exact FIFO, fees, refund, return costs, recovered stock and one Meta spend');
    check($settled['rows'][0]['warnings']===[] && $net['warnings']===['roas','cpo']
        && $settled['rows'][2]['warnings']===[],'Boundary and undefined ratios never trigger warnings');
    $messages=$admin('/api/admin/alerts')['adWarnings'];
    check(count($messages)===1 && $messages[0]['watch']['latest']['count']===1 &&
        !str_contains(json_encode([$settled,$messages]),'Private') && !isset($admin('/api/admin/alerts?summary=1')['adWarnings']),
        'Latest warnings only in full notification list, no private order fields');
    $disable=['budget'=>null,'minRoas'=>null,'maxCpo'=>null,'revision'=>$watch['revision']]+$limits;
    $admin($path,$disable);
    check(!isset($admin('/api/admin/alerts')['adWarnings']),'Disabled thresholds clear obsolete warnings');
    $admin($path,$limits);
    $remove($a);
    check(!isset($admin('/api/admin/alerts')['adWarnings']) && !$db->query('SELECT 1 FROM campaign_watch')->fetchColumn(),
        'Disconnect removes alerts');
    $db->prepare('DELETE FROM limits WHERE bucket=?')->execute(['campaign-report'.hash('sha256','127.0.0.1')]);
    foreach (['1002'=>200,'2011'=>502,'2012'=>502,'2013'=>422,'2014'=>502,'2015'=>200,'1009'=>200,'1008'=>200] as $id=>$status) {
        $a=$connect((string)$id);
        $r=$admin($path,$query($a),$status);
        check(!str_contains(json_encode($r),'token-demo'),'No remote credentials in error response');
        if ($id===1002) check($r['rows']===[] && $r['totals']['roas']===null,'Empty campaigns');
        if ($id===2015) check($r['totals']['roas']===null && $r['rows'][0]['roas']===null,'No partial purchase values');
        if ($id===1009) check($r['rows'][1]['profit']===null && !$r['aligned'] && $r['totals']['shopCpo']===null,'Timezone mismatch suppressed');
        if ($id===1008) check($r['aligned'] && $r['totals']['shopCpo']==35 && $r['rows'][1]['profit']==500,
            'BDT uses native spend across both tagged orders');
        $remove($a);
    }
}
