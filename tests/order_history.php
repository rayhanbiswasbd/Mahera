<?php
declare(strict_types=1);

// Reuse the retried web/manual checkouts and simulated courier scans from this private server.
function exerciseOrderHistory(Closure $guest, Closure $admin, string $temp): void
{
    $path = '/api/admin/order-history';
    $guest($path, [], 401);
    $admin($path, null, 405);
    $admin($path, [], 403, false);
    foreach ([[], ['id'=>[]], ['id'=>' '], ['id'=>str_repeat('x',101)], ['id'=>'x','note'=>'private']] as $invalid) {
        $admin($path, $invalid, 422);
    }
    $admin($path, ['id'=>'missing-history-order'], 404);
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $read = static fn(string $id) => $admin($path, compact('id'));
    $webId = $db->query("SELECT orderId FROM steadfast_shipments WHERE consignmentId='12345678'
        AND deliveryStatus='delivered' ORDER BY rowid LIMIT 1")->fetchColumn();
    $web = $read($webId);
    $manualId = $db->query("SELECT m.orderId FROM manual_orders m JOIN orders o ON o.id=m.orderId
        WHERE o.requestId LIKE 'manual-%' ORDER BY m.rowid LIMIT 1")->fetchColumn();
    $manual = $read($manualId);
    foreach (['web'=>$web, 'manual'=>$manual] as $source=>$history) {
        $events = $history['events'];
        $first = end($events);
        check(!$history['legacy'] && $first['at']===$history['createdAt'] && $first['source']===$source
            && $first['fromStatus']===null && $first['toStatus']===($source==='web'?'new':'confirmed')
            && count(array_filter($events, fn($row)=>$row['fromStatus']===null))===1,
            'One real creation event per retried '.$source.' order');
    }
    $scans = array_filter($web['events'], fn($row)=>$row['source']==='courier');
    check(array_column($scans,'toStatus')===['delivered','shipped']
        && array_column($scans,'fromStatus')===['shipped','confirmed'],
        'Ignore duplicate, stale and non-transition courier scans');

    // Simulate an order predating the feature, with no recorded initial status.
    $id = 'MH-'.strtoupper(bin2hex(random_bytes(6)));
    $date = '2025-02-03T04:05:06+00:00';
    $db->prepare("INSERT INTO orders (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,
        quantity,unitPrice,zone,fee,total,name,phone,address)
        VALUES (?,?,'history',?,'new','fixture','Test','Test','',1,500,'outside',120,620,
            ?,'01700000000','Private address')")->execute([$id,$id,$date,$webId]);
    // The receipt number now also appears in an unrelated customer's name.
    $exact = $admin('/api/orders', ['exactId'=>$webId]);
    check($exact['total']===1 && array_column($exact['orders'],'id')===[$webId]
        && $admin('/api/orders', ['exactId'=>'missing-history-order'])['total']===0,
        'Order details use an exact ID without falling back to a customer search');
    $admin('/api/orders', ['exactId'=>[]], 422);
    $empty = $read($id);
    check($empty===['id'=>$id,'createdAt'=>$date,'status'=>'new','legacy'=>true,'events'=>[]],
        'Opening an old order does not invent its lifecycle or expose personal fields');
    $review = '/api/admin/review';
    $row = static fn(int $version) => ['id'=>$id,'status'=>'new','version'=>$version];
    $admin($review, ['action'=>'approved','rows'=>[$row(0), ['id'=>'missing-history-order']+$row(0)]], 409);
    check($read($id)===$empty, 'Conflict on second review rolls back status and history together');
    foreach (['processing','on_hold','on_hold','printed','approved'] as $version=>$action) {
        $admin($review, ['action'=>$action,'rows'=>[$row($version)]]);
    }
    $admin('/api/status', ['id'=>$id,'previous'=>'new','status'=>'cancelled'], 409);
    $admin('/api/status', ['id'=>$id,'status'=>'shipped']);
    $admin('/api/status', ['id'=>$id,'status'=>'shipped']);
    $result = $read($id);
    $rows = $result['events'];
    check($result['legacy'] && $result['status']==='shipped' && $result['createdAt']===$date
        && array_column($rows,'source')===['admin','review','review']
        && array_column($rows,'fromStatus')===['confirmed','new','new']
        && array_column($rows,'toStatus')===['shipped','confirmed','new']
        && array_column($rows,'fromStage')===[null,'on_hold','processing']
        && array_column($rows,'toStage')===[null,'approved','on_hold'],
        'Newest first with stable same-second order, one row per actual change, incomplete history stays marked');
    foreach ($rows as $event) {
        check(array_keys($event)===['at','source','fromStatus','toStatus','fromStage','toStage']
            && strtotime($event['at'])!==false, 'Private dated lifecycle fields only');
    }
    $tracked = $guest('/api/track', ['id'=>$id,'phone'=>'01700000000']);
    check($tracked['status']==='shipped' && !isset($tracked['events']) && !isset($tracked['legacy']),
        'Private order history stays out of customer tracking');
}
