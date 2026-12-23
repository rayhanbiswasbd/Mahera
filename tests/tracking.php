<?php
declare(strict_types=1);

// Called after the courier fixtures by tests/check.php on its disposable SQLite server.
function exerciseTracking(Closure $guest, string $temp): void
{
    $path = '/api/track';
    foreach (['/order/track','/order/track/'] as $page) {
        $html = $guest($page);
        check(str_contains($html,'id="trackingForm"') && str_contains($html,'method="post"')
            && str_contains($html,'/tracking.js') && str_contains($html,'/tracking.css'), 'Customer tracking page');
    }
    $guest('/tracking.js');
    $guest('/tracking.css');
    $guest($path,null,405);
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $id = 'MH-'.strtoupper(bin2hex(random_bytes(6)));
    $date = gmdate('c');
    $insert = $db->prepare("INSERT INTO orders (id, requestId, fingerprint, createdAt, status, slug, product,
        variant, size, quantity, unitPrice, zone, fee, total, name, phone, address)
        VALUES (?, ?, 'private', ?, 'new', 'test', 'Private product', 'Test', '', 2, 500, 'outside', 120, 1020,
            'Private name', '01700000000', 'Private address')");
    $insert->execute([$id,$id,$date]);
    $pair = ['id'=>$id,'phone'=>'০১৭০০০০০০০০'];
    $order = $guest($path,$pair,200,false);
    check($order===['id'=>$id,'createdAt'=>$date,'status'=>'new','total'=>1020,'trackingCode'=>null,'afterSales'=>null],
        'Exact public fields and saved order total only');
    check($guest($path,['id'=>strtolower($id),'phone'=>'+880 1700-000000'])===$order, 'Formatted phone and lowercase ID');
    check($guest($path,['phone'=>'+৮৮০ (১৭) ০০০০-০০০০']+$pair)===$order, 'Checkout phone with parentheses');
    $guest($path,['phone'=>'+880 (17) xxxx-0000']+$pair,422);
    $wrong = $guest($path,['phone'=>'01700000001']+$pair,404);
    check($wrong===$guest($path,['id'=>'MH-000000000000']+$pair,404), 'Identical missing and mismatched responses');
    foreach ([['phone'=>null],['id'=>[]],['id'=>'MH-short'],['phone'=>'01700000000','extra'=>'x']] as $bad) {
        $guest($path,$bad+$pair,422);
    }
    $db->prepare("UPDATE orders SET status='shipped' WHERE id=?")->execute([$id]);
    $db->prepare("INSERT INTO steadfast_shipments (orderId,state,startedAt,consignmentId,trackingCode)
        VALUES (?, 'pending', ?, '999999', 'TEST-456')")->execute([$id,time()]);
    $shipped = $guest($path,$pair);
    check($shipped['status']==='shipped' && $shipped['trackingCode']===null, 'No unconfirmed courier code');
    $db->prepare("UPDATE steadfast_shipments SET state='booked' WHERE orderId=?")->execute([$id]);
    $shipped['trackingCode'] = 'TEST-456';
    check($guest($path,$pair)===$shipped, 'Booked courier code only');

    $bucket = 'track'.hash('sha256','127.0.0.1');
    $hits = $db->prepare('SELECT hits FROM limits WHERE bucket=?');
    $hits->execute([$bucket]);
    $count = (int)$hits->fetchColumn();
    $hits->closeCursor();
    check($count>=10 && $count<=20, 'Tracking requests limited in a dedicated bucket');
    for ($i=$count;$i<20;$i++) $guest($path,$pair);
    $guest($path,$pair,429);
    $db->prepare('DELETE FROM limits WHERE bucket=?')->execute([$bucket]);
    $db->prepare('DELETE FROM steadfast_shipments WHERE orderId=?')->execute([$id]);
    $db->prepare('DELETE FROM orders WHERE id=?')->execute([$id]);
}
