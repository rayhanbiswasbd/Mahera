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
    $remove($a);
    foreach (['1002'=>200,'2011'=>502,'2012'=>502,'2013'=>422,'2014'=>502,'2015'=>200,'1009'=>200,'1008'=>200] as $id=>$status) {
        $a=$connect((string)$id);
        $r=$admin($path,$query($a),$status);
        check(!str_contains(json_encode($r),'token-demo'),'No remote credentials in error response');
        if ($id===1002) check($r['rows']===[] && $r['totals']['roas']===null,'Empty campaigns');
        if ($id===2015) check($r['totals']['roas']===null && $r['rows'][0]['roas']===null,'No partial purchase values');
        if ($id===1009) check(!$r['aligned'] && $r['totals']['shopCpo']===null,'Timezone mismatch suppressed');
        if ($id===1008) check($r['aligned'] && $r['totals']['shopCpo']==70,'BDT uses native amounts');
        $remove($a);
    }
}
