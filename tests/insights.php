<?php
declare(strict_types=1);

// Runs after the business tests on the same disposable SQLite fixture.
function exerciseInsights(Closure $guest, Closure $admin, string $temp): void
{
    $sales = '/api/admin/sales';
    $clients = '/api/admin/clients';
    foreach ([$sales,$clients] as $route) {
        $guest($route, [], 401);
        $admin($route, [], 403, false);
        $admin($route, null, 405);
    }
    $month = $admin($sales,[]);
    check($month['period']==='month' && $month['from']===substr($month['today'],0,7).'-01'
        && $month['summary']['revenue']===$admin('/api/admin/business')['summary']['revenue'], 'Monthly sales match profit report');
    $day = new DateTimeImmutable('today',new DateTimeZone('Asia/Dhaka'));
    foreach (['today'=>0,'yesterday'=>1,'week'=>6] as $period=>$offset) {
        $result = $admin($sales,compact('period'));
        check($result['from']===$day->modify("-$offset days")->format('Y-m-d')
            && $result['to']===($period==='yesterday'?$result['from']:$month['today']), 'Sales range '.$period);
    }
    $range = ['period'=>'custom','from'=>'2004-04-05','to'=>'2004-04-05'];
    foreach ([['period'=>'bad'],['period'=>'custom'],['from'=>'2004-04-06']+$range,
        ['to'=>'2004-04-31']+$range,['from'=>[]]+$range,['to'=>'2999-01-01']+$range] as $bad) {
        $admin($sales,$bad,422);
    }
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $insert = $db->prepare("INSERT INTO orders
        (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,
            unitPrice,zone,fee,total,name,phone,address)
        VALUES (?,?,'test',?,?,'insight-set','Sample item','Set','M',2,
            200,'inside',20,?,?,?,'Private home')");
    $phone = '01912345670';
    $add = static function (string $id,string $status,string $date,int $amount=420,string $name='Test customer',
            string $number='01912345670') use ($insert) {
        $insert->execute([$id,$id,$date,$status,$amount,$name,$number]);
    };
    $add('insight-web','delivered','2004-04-04T18:00:00+00:00',420,'First customer');
    $add('insight-manual','delivered','2004-04-04T17:59:59+00:00',690);
    $manual = ['items'=>[
        ['slug'=>'insight-set','product'=>'Sample item','variant'=>'Set','size'=>'M','quantity'=>2,'unitPrice'=>200],
        ['slug'=>'insight-bag','product'=>'Sample bag','variant'=>'Bag','size'=>'','quantity'=>1,'unitPrice'=>300]
    ],'discount'=>30,'advance'=>120,'email'=>'private@example.test','note'=>'Customer detail'];
    $db->prepare('INSERT INTO manual_orders(orderId,details) VALUES(?,?)')
        ->execute(['insight-manual',json_encode($manual,JSON_THROW_ON_ERROR)]);
    $db->exec("INSERT INTO business_dates(orderId,status,day) VALUES('insight-manual','delivered','2004-04-05')");
    foreach (['partial','returned','cancelled'] as $status) {
        $add('insight-'.$status,$status,'2004-04-05T17:59:59+00:00');
    }
    $result = $admin($sales,$range);
    $s = $result['summary'];
    check($s['delivered']===2 && $s['quantity']===5 && $s['subtotal']===1100 && $s['fee']===40
        && $s['discount']===30 && $s['revenue']===1110 && $s['partial']===1 && $s['legacy']===2
        && $result['web']['revenue']===420 && $result['manual']['revenue']===690,
        'Dhaka midnight, status date, partial outcome, discount, fee and multi-item purchase');
    check($result['products'][0]['quantity']===4 && $result['products'][0]['subtotal']===800
        && count($result['days'])===1 && $result['days'][0]['revenue']===1110, 'Daily and product grouping');
    check($result['previous']['from']==='2004-04-04' && $result['previous']['to']==='2004-04-04'
        && $result['previous']['summary']['delivered']===0,'Do not count a recorded delivery by its earlier order date');
    $later = $admin($sales,['period'=>'custom','from'=>'2004-04-06','to'=>'2004-04-07']);
    check($later['previous']===['from'=>'2004-04-04','to'=>'2004-04-05','summary'=>$s]
        && $later['summary']['revenue']===0 && !$later['days'] && !$later['products']
        && !$later['web']['delivered'] && !$later['manual']['delivered'],
        'Compare an equal number of days without mixing the current groups or exposing prior order details');
    $leap = $admin($sales,['period'=>'custom','from'=>'2004-03-01','to'=>'2004-03-07']);
    check($leap['previous']['from']==='2004-02-23' && $leap['previous']['to']==='2004-02-29','Leap day comparison');
    check($admin($sales,['period'=>'custom','from'=>'1900-01-01','to'=>'1900-01-01'])['previous']===null,
        'No partial comparison before earliest supported date');
    $encoded = json_encode([$result,$later], JSON_THROW_ON_ERROR);
    foreach (['Test customer','Private home','Customer detail','private@example.test',$phone,'insight-web'] as $sensitive) {
        check(!str_contains($encoded,$sensitive),'No customer identity or notes in sales');
    }

    foreach ([['page'=>0],['q'=>[]],['action'=>'unknown'],['action'=>'profile','phone'=>'123'],
        ['action'=>'list','phone'=>$phone]] as $bad) $admin($clients,$bad,422);
    $one = $admin($clients,['q'=>'first customer']);
    $client = $one['clients'][0];
    check($one['total']===1 && $one['repeatCount']===1 && $client['name']==='Test customer'
        && $client['orders']===5 && $client['returned']===1 && $client['delivered']===2
        && $client['purchased']===1110 && $client['returnRate']===33.3,'Old name search includes current name and whole history');
    check($admin($clients,['q'=>'০১৯১২৩৪৫৬৭০'])===$one,'Bengali phone search');
    check($admin($clients,['q'=>'+৮৮০ ১৯১২-৩৪৫৬৭০'])===$one,'Country code and formatted phone search');
    $profile = ['action'=>'profile','phone'=>$phone];
    $detail = $admin($clients,$profile);
    check($detail['client']===$client && $detail['note']==='' && $detail['version']===0
        && count($detail['orders'][3]['items'])===2 && !str_contains(json_encode($detail),'private@example.test'),
        'Profile explicitly includes order lines without unrelated manual details');
    $save = ['action'=>'note','phone'=>$phone,'note'=>'Private customer note <test>','version'=>0];
    $admin($clients,['note'=>str_repeat('ক',501)]+$save,422);
    $admin($clients,['version'=>'0']+$save,422);
    $admin($clients,['phone'=>'01998760542']+$save,404);
    $saved = $admin($clients,$save);
    check($saved['version']===1 && $admin($clients,$profile)['note']===$save['note'],'Private note roundtrip');
    $admin($clients,$save,409);
    foreach ([$admin($clients,['q'=>$phone]),$admin($sales,$range),$guest('/api/site')] as $data) {
        check(!str_contains(json_encode($data),'Private customer note'),'Private note absent from list, reports and public responses');
    }
    check($admin($clients,['version'=>1,'note'=>'']+$save)['version']===2
        && $admin($clients,$profile)['note']==='','Clearing a note advances its version');
    $admin($clients,$save,409);
    for ($i=0; $i<22; $i++) {
        $add("directory-$i",'new','2004-04-05T12:00:00+00:00',420,'Directory test',sprintf('01838111%03d',$i));
        $add("history-$i",'new','2004-04-05T12:00:00+00:00');
    }
    $page = $admin($clients,['q'=>'Directory test','page'=>2]);
    check($page['total']===22 && count($page['clients'])===2 && $page['clients'][0]['returnRate']===null
        && count($admin($clients,['page'=>2]+$profile)['orders'])===7,'Directory and history pagination');
}
