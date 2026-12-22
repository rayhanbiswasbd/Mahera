<?php
declare(strict_types=1);

// Run after insights and customer tools against check.php's disposable SQLite file.
function exerciseShopAnalysis(Closure $guest, Closure $admin, string $temp): void
{
    $sales = '/api/admin/sales';
    $clients = '/api/admin/clients';
    $guest($clients,['segment'=>'repeat'],401);
    $admin($clients,['sort'=>'spend'],403,false);
    foreach (['segment','sort'] as $field) {
        foreach ([null,false,[],1,'invalid'] as $input) $admin($clients,[$field=>$input],422);
        $admin($clients,['action'=>'profile','phone'=>'01912345670',$field=>'single'],422);
    }

    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $insert = $db->prepare("INSERT INTO orders
        (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,
         unitPrice,zone,fee,total,name,phone,address)
        VALUES (?,?,'shop-analysis',?,?,'other-set','Set','Bundle','M',2,200,?,?,?,?,?,'Private street')");
    $add = static function (string $id, string $date, string $status, string $phone, string $name,
        int $total=420, string $zone='inside', int $fee=20) use ($insert) {
        $id = 'analysis-'.$id;
        $insert->execute([$id,$id,$date,$status,$zone,$fee,$total,$name,$phone]);
    };
    $number = '01777770001';
    $when = '2002-07-03T18:00:00+00:00';
    $add('web',$when,'delivered',$number,'Private buyer');
    $add('manual','2002-07-03T17:59:59+00:00','delivered',$number,'Private buyer',1150,'outside',100);
    $manual = ['discount'=>50,'advance'=>100,'note'=>'Private note','items'=>[
        ['slug'=>'other-set','product'=>'Set','variant'=>'Bundle','size'=>'M','quantity'=>2,'unitPrice'=>250],
        ['slug'=>'other-set','product'=>'Set','variant'=>'Bundle','size'=>'L','quantity'=>1,'unitPrice'=>200],
        ['slug'=>'bag','product'=>'Bag','variant'=>'Red','size'=>'','quantity'=>1,'unitPrice'=>200],
        ['slug'=>'bag','product'=>'Bag','variant'=>'Blue','quantity'=>1,'unitPrice'=>200]
    ]];
    $db->prepare("INSERT INTO manual_orders(orderId,details) VALUES('analysis-manual',?)")
        ->execute([json_encode($manual, JSON_THROW_ON_ERROR)]);
    $db->exec("INSERT INTO business_dates(orderId,status,day) VALUES('analysis-manual','delivered','2002-07-04')");
    foreach (['partial','returned','cancelled'] as $status) $add($status,$when,$status,$number,'Private buyer');
    $range = ['period'=>'custom','from'=>'2002-07-04','to'=>'2002-07-04'];
    $report = $admin($sales,$range);
    $rows = $report['variants'];
    check(count($rows)===4 && $rows[0]===['slug'=>'other-set','product'=>'Set','variant'=>'Bundle','size'=>'M',
        'quantity'=>4,'subtotal'=>900] && array_column($rows,'variant')===['Bundle','Blue','Red','Bundle']
        && array_column($rows,'size')===['M','','','L'], 'Snapshot prices, size splits, stable ties and unsized items');
    check(array_sum(array_column($rows,'subtotal'))===1500 && array_sum(array_column($rows,'quantity'))===7
        && $report['summary']['revenue']===1570, 'Line values exclude order fees and discounts');
    $zero = ['delivered'=>0,'quantity'=>0,'revenue'=>0,'fee'=>0];
    check($report['zones']===['inside'=>['delivered'=>1,'quantity'=>2,'revenue'=>420,'fee'=>20],
        'outside'=>['delivered'=>1,'quantity'=>5,'revenue'=>1150,'fee'=>100]],
        'Zone value includes delivery charge exactly once per delivered receipt after discounts');
    $encoded = json_encode($report,JSON_THROW_ON_ERROR);
    foreach (['Private',$number,'analysis-web','analysis-manual'] as $text) {
        check(!str_contains($encoded,$text),'No private data in sales details');
    }
    $empty = $admin($sales,['period'=>'custom','from'=>'2002-07-05','to'=>'2002-07-05']);
    check(!$empty['variants'] && $empty['zones']===['inside'=>$zero,'outside'=>$zero]
        && $empty['previous']['summary']['revenue']===1570, 'Prior receipts do not leak into current breakdowns');

    $today = new DateTimeImmutable('today',new DateTimeZone('Asia/Dhaka'));
    $cutoff = $today->modify('-29 days')->getTimestamp();
    $name = 'Analysis cohort';
    $a = '01777770002';
    $b = '01777770003';
    $c = '01777770004';
    $d = '01777770005';
    $add('a1',$when,'delivered',$a,$name,300);
    $add('a2',gmdate('c',$cutoff-1),'delivered',$a,'New name',300);
    $add('b1',$when,'delivered',$b,$name,800);
    $add('b2',gmdate('c',$cutoff),'returned',$b,$name);
    $add('c',$when,'cancelled',$c,$name);
    $add('d',$when,'delivered',$d,$name,100);
    $filter = ['q'=>$name];
    $directory = static fn(array $args)=>$admin($clients,$args+$filter);
    $phones = static fn(array $args)=>array_column($directory($args)['clients'],'phone');
    check($directory([])===$directory(['sort'=>'recent','segment'=>'']), 'Existing customer list default');
    check($phones(['segment'=>'single'])===[$d,$c] && $phones(['segment'=>'returns'])===[$b],
        'One order and a return are distinct filters');
    $repeat = $directory(['segment'=>'repeat']);
    check($repeat['total']===1 && $repeat['purchased']===600 && $repeat['clients'][0]['name']==='New name',
        'Repeat requires two deliveries, matching historical names retains full receipts');
    $inactive = $directory(['segment'=>'inactive']);
    check(array_column($inactive['clients'],'phone')===[$d,$a] && $inactive['repeatCount']===1
        && $inactive['purchased']===700,'Thirty Dhaka calendar days since any order, requires a prior delivery');
    check($phones(['sort'=>'oldest'])===[$c,$d,$a,$b] && $phones(['sort'=>'spend'])===[$b,$a,$d,$c]
        && $phones(['sort'=>'delivered'])===[$a,$d,$b,$c], 'Stable oldest, purchase and completed delivery order');
    $admin('/api/admin/customer-tools',['action'=>'block','phone'=>$a,'reason'=>'Private reason','version'=>0]);
    $blocked = $directory(['blacklisted'=>true,'segment'=>'repeat','sort'=>'spend']);
    check($blocked['total']===1 && $blocked['clients'][0]['blacklisted'] && $blocked['purchased']===600
        && !str_contains(json_encode($blocked),'Private reason') && !$phones(['blacklisted'=>true,'segment'=>'returns']),
        'Historical search, blacklist, segment and totals compose before pagination');
    for ($i=0;$i<21;$i++) $add('paged-'.$i,$when,'delivered',sprintf('01777771%03d',$i),$name,1000+$i);
    $paged = $directory(['page'=>2,'segment'=>'single','sort'=>'spend']);
    check($paged['total']===23 && $paged['purchased']===21310
        && array_column($paged['clients'],'purchased')===[1000,100,0], 'Whole directory sorted before paging');

    $db->prepare('DELETE FROM customer_blocks WHERE phone=?')->execute([$a]);
    $db->exec("DELETE FROM business_dates WHERE orderId='analysis-manual';
        DELETE FROM manual_orders WHERE orderId='analysis-manual';
        DELETE FROM orders WHERE fingerprint='shop-analysis' AND id LIKE 'analysis-%'");
}
