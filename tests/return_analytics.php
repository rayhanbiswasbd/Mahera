<?php
declare(strict_types=1);

function exerciseReturnAnalytics(Closure $guest, Closure $admin, string $temp): void
{
    $path='/api/admin/return-analytics';
    $guest($path,null,401);
    $admin($path,[],405);
    $admin($path.'?from=invalid',null,422);
    $admin($path.'?from=2021-01-01&to=2022-01-02',null,422);
    $admin($path.'?from=2021-01-02&to=2021-01-01',null,422);
    $admin($path.'?notes=1',null,422);
    $db=new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $put=$db->prepare("INSERT INTO orders
        (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
        VALUES (?,?,'ra-fixture','1997-05-15T18:30:00+00:00',?,'ra-set','Sample Set','Blue','M',2,200,
        'outside',50,450,'Private buyer','01900000000',?)");
    foreach (['cancelled','returned','delivered','partial'] as $i=>$status) {
        $id='ra-test-'.$i;
        $put->execute([$id,$id,$status,['District: Gazipur','Private Road, গাজীপুর','Private Street','House 12, Dhaka'][$i]]);
    }
    $db->exec("INSERT INTO order_utm(orderId,source,medium,campaign,campaignId,term,content)
        VALUES('ra-test-0','facebook','ad','Eid','55','',''),('ra-test-1','facebook','ad','Eid','55','','')");
    $details=['items'=>[
        ['slug'=>'ra-set','product'=>'Sample Set','variant'=>'Blue','size'=>'M','quantity'=>1,'unitPrice'=>200],
        ['slug'=>'ra-bag','product'=>'Sample Bag','variant'=>'Green','size'=>'','quantity'=>1,'unitPrice'=>200],
    ],'advance'=>0,'discount'=>0];
    $db->prepare("INSERT INTO manual_orders(orderId,details) VALUES ('ra-test-2',?)")
        ->execute([json_encode($details,JSON_THROW_ON_ERROR)]);
    $db->exec("INSERT INTO partial_deliveries (orderId,kept,damaged,total,fee,updatedAt,version)
        VALUES ('ra-test-3','[1]','[1]',250,50,'1997-05-16',1)");
    $insert=$db->prepare("INSERT INTO return_cases (orderId,type,status,reason,replacement,items,ceiling,refund,createdAt,closedAt)
        VALUES (?,'return','completed','Private reason','',?,200,100,'1997-05-16','1997-05-16')");
    foreach (['ra-test-1','ra-test-2'] as $id) {
        $insert->execute([$id,json_encode([['index'=>0,'quantity'=>1]])]);
    }
    $case=(int)$db->lastInsertId();
    $db->prepare("INSERT INTO return_adjustments(caseId,revision,day,createdAt,voided,payload)
        VALUES(?,1,'1997-05-16','1997-05-16',0,?)")->execute([$case,json_encode(['void'=>false,'expense'=>30,
            'resalable'=>[0],'replacements'=>[],'orderStatus'=>'delivered'])]);
    $known=$admin($path.'?from=2003-06-10&to=2003-06-10');
    check($known['summary']['damageCost']===300 && array_sum(array_column($known['groups']['product'],'loss'))===300,
        'Settled partial damaged units use FIFO cost without double counting the subsequent return');
    $report=$admin($path.'?from=1997-05-16&to=1997-05-16');
    $s=$report['summary'];
    check($s['orders']===4 && $s['returned']===3 && $s['cancelled']===1 && $s['partial']===1 && $s['cancelledValue']===450,
        'Dhaka placement day, each returned order counted once including settled partial');
    check($s['refund']===200 && $s['expense']===30 && $s['unposted']===1 && $s['damage']===2 && $s['damageCost']===null,
        'Refunds, posted costs and damaged units separated');
    $group=static fn($key)=>array_column($report['groups'][$key],null,'label');
    check($group('district')['গাজীপুর']['orders']===2 && $group('district')['জেলা অজানা']['orders']===1
        && $group('campaign')['Eid · 55']['cancelled']===1 && $group('product')['Sample Bag']['returned']===0,
        'Known district, campaign ID and per-line return');
    check(!preg_match('/Private|01900000000|ra-test-/u',json_encode($report)),'No personal address, invoice or reason exposed');
    $db->exec("DELETE FROM return_adjustments WHERE caseId=$case;
        DELETE FROM return_cases WHERE orderId LIKE 'ra-test-%';
        DELETE FROM partial_deliveries WHERE orderId LIKE 'ra-test-%';
        DELETE FROM order_utm WHERE orderId LIKE 'ra-test-%';
        DELETE FROM manual_orders WHERE orderId LIKE 'ra-test-%';
        DELETE FROM orders WHERE fingerprint='ra-fixture'");
    check($admin($path.'?from=1997-05-16&to=1997-05-16')['summary']['orders']===0,'Empty report');
}
