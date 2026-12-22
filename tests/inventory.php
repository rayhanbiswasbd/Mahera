<?php
declare(strict_types=1);

// Run on the private test store after the existing return and ledger exercises.
function exerciseInventory(Closure $guest, Closure $admin, string $temp): void
{
    $route = '/api/admin/business';
    $guest($route,null,401);
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $insert = $db->prepare("INSERT INTO orders
        (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,
         unitPrice,zone,fee,total,name,phone,address)
        VALUES (?,?,'inventory-test',?,?,?,'Old product','Bundle','M',?,500,'inside',0,?,'Buyer','01700000000','Private address')");
    foreach ([
        ['a','2003-01-03','delivered','a',3],
        ['reserve','2003-01-04','confirmed','a',2],
        ['b','2003-01-01','delivered','b',2],
        ['c','2003-01-01','lost','c',4]
    ] as [$id,$day,$status,$slug,$units]) {
        $insert->execute(['inv-'.$id,'inv-'.$id,$day.'T06:00:00+00:00',$status,'inv-'.$slug,$units,500*$units]);
    }
    $stocks = static fn(array $data)=>array_column($data['stock'],null,'slug');
    $read = static fn()=>$admin($route.'?from=2003-01-01&to=2003-01-04');
    $initial = $stocks($read());
    $a = $initial['inv-a']['sku'];
    $b = $initial['inv-b']['sku'];
    $c = $initial['inv-c'];
    check($c['onHand']===-4 && $c['shortage']===4 && $c['fifoValue']===0 && $c['unknownCost']===0
        && $c['latestPurchase']===null && $c['previousPurchase']===null,
        'Missing stock does not create negative value, unknown units or a purchase quote');

    $ids = [];
    $post = static function (array $body) use ($admin,$route,&$ids): int {
        $id = $admin($route,$body+['requestId'=>bin2hex(random_bytes(16))])['id'];
        $ids[] = $id;
        return $id;
    };
    $buy = static fn(string $sku,string $date,int $quantity,int $unitCost)=>$post(
        compact('sku','date','quantity','unitCost')+['kind'=>'purchase','supplier'=>'Private vendor','reference'=>'Private invoice']);
    $buy($a,'2003-01-02',4,250);
    $buy($a,'2003-01-01',2,100);
    $buy($a,'2003-01-01',1,150);
    $state = $stocks($read())['inv-a'];
    check($state['latestPurchase']===['date'=>'2003-01-02','unitCost'=>250]
        && $state['previousPurchase']===['date'=>'2003-01-01','unitCost'=>150],
        'Backdated purchase inserts into second place with id as day tie-breaker');
    $newest = $buy($a,'2003-01-02',2,300);
    $state = $stocks($read())['inv-a'];
    check($state['latestPurchase']['unitCost']===300 && $state['previousPurchase']['unitCost']===250,
        'Same-day purchases sorted by most recent ledger id');
    $post(['kind'=>'void','entryId'=>$newest,'date'=>$admin($route)['today'],'note'=>'Incorrect price']);
    $post(['kind'=>'adjustment','sku'=>$a,'date'=>'2003-01-04','quantity'=>1,'unitCost'=>70,'note'=>'Opening balance']);
    $buy($b,'2003-01-04',3,90);
    $data = $read();
    $before = $stocks($data);
    $state = $before['inv-a'];
    check($state['fifoValue']===1070 && $state['onHand']===5 && $state['reserved']===2
        && $state['available']===3 && $state['shortage']===0 && $state['unknownCost']===0
        && $data['summary']['cost']===350 && $data['summary']['purchases']===1620,
        'FIFO includes reserved goods and adjustments while excluding spent lots and voided receipts');
    check($state['latestPurchase']['unitCost']===250 && $state['previousPurchase']['unitCost']===150
        && $before['inv-b']['fifoValue']===90 && $before['inv-b']['previousPurchase']===null,
        'Voids restore prior quotes, adjustments never update price and purchases first cover shortages');

    $claim = $db->prepare("INSERT INTO return_cases
        (orderId,type,status,reason,replacement,items,ceiling,createdAt,receivedAt,closedAt)
        VALUES (?,'return','completed','Test','',?,?,?,?,?)");
    foreach (['a'=>3,'b'=>2] as $name=>$qty) {
        $stamp = gmdate('c');
        $claim->execute(['inv-'.$name,json_encode([['index'=>0,'quantity'=>$qty]]),$qty*500,$stamp,$stamp,$stamp]);
        $admin('/api/admin/returns',['action'=>'adjust','id'=>(int)$db->lastInsertId(),'revision'=>0,
            'orderStatus'=>'delivered','resalable'=>[$qty-1],'expense'=>0]);
    }
    $after = $stocks($read());
    check($after['inv-a']['onHand']===7 && $after['inv-a']['fifoValue']===1270 && $after['inv-a']['unknownCost']===0,
        'Restock two original 100-cost units without revaluing at purchase price or including damage');
    check($after['inv-b']['onHand']===2 && $after['inv-b']['fifoValue']===90 && $after['inv-b']['unknownCost']===1,
        'Unknown returned cost stays separate from one priced lot');
    $prior = $admin($route.'?from=2001-01-01&to=2001-01-01');
    check($stocks($prior)===$after && !str_contains(json_encode($prior),'Private vendor')
        && !str_contains(json_encode($prior),'Private invoice'), 'Current values do not depend on date range or expose suppliers');
    check(!str_contains(json_encode($guest('/api/site')),'latestPurchase'),'Purchase quotes remain private');

    $db->exec("DELETE FROM return_adjustments WHERE caseId IN (SELECT id FROM return_cases WHERE orderId IN ('inv-a','inv-b'))");
    $db->exec("DELETE FROM return_cases WHERE orderId IN ('inv-a','inv-b')");
    $remove = $db->prepare('DELETE FROM business_entries WHERE id=?');
    foreach (array_reverse($ids) as $id) $remove->execute([$id]);
    $db->exec("DELETE FROM orders WHERE fingerprint='inventory-test'");
}
