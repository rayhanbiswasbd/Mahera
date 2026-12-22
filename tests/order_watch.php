<?php
declare(strict_types=1);

// Only called with the disposable database owned by tests/check.php.
function watchOrder(PDO $db, DateTimeImmutable $today, string $key, string $when, string $status, string $phone): string
{
    $id = 'watch-'.$key;
    $db->prepare("INSERT INTO orders (id, requestId, fingerprint, createdAt, status, slug, product,
        variant, size, quantity, unitPrice, zone, fee, total, name, phone, address)
        VALUES (?, ?, 'watch', ?, ?, 'muslima-set', 'Test product', 'Test', '', 2, 500, 'outside', 120, 1120,
            'Private name', ?, 'Private address')")
        ->execute([$id,$id,gmdate('c',$today->modify($when)->getTimestamp()),$status,$phone]);
    return $id;
}

function exerciseOrderWatch(Closure $guest, Closure $admin, string $temp): void
{
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $today = new DateTimeImmutable('today',new DateTimeZone('Asia/Dhaka'));
    $empty = $admin('/api/dashboard')['watch'];
    $queues = ['waitingReview'=>0,'waitingDispatch'=>0,'waitingDelivery'=>0,'samePhone'=>0];
    $days = [];
    for ($i=0;$i<7;++$i) $days[] = ['date'=>$today->modify("+$i days")->format('Y-m-d'),'count'=>0];
    check($empty===$queues+['days'=>$days], 'No personal data or stale counts on the empty watch panel');
    $dayRequest = ['work'=>'scheduledDay','sort'=>'followUp'];
    $day = $days[0]['date'];
    $guest('/api/orders',['work'=>'samePhone'],401);
    $admin('/api/orders',['work'=>'waitingReview'],403,false);
    foreach (['',null,'0000-01-01','2026-02-30',42,[$day]] as $bad) {
        $admin('/api/orders',$dayRequest+['workDate'=>$bad],422);
    }
    $admin('/api/orders',$dayRequest,422);
    $admin('/api/orders',['work'=>'today','workDate'=>$day],422);
    check($admin('/api/orders',$dayRequest+['workDate'=>$day])['total']===0, 'Old stores can open an empty calendar day');

    // Pairs straddle Dhaka midnight. The duplicate group includes one older completed order.
    $cases = [
        ['-1 second','new','01700000002'], ['today','new','01700000001'],
        ['-1 day -1 second','confirmed','01700000001'], ['-1 day','confirmed','01700000003'],
        ['-4 days -1 second','shipped','01700000004'], ['-4 days','shipped','01700000002'],
        ['-2 days','rts','01700000005'], ['-15 days','preorder','01700000002'],
        ['-7 days','delivered','01700000002'], ['-7 days','cancelled','01700000004'],
        ['-7 days','pending_return','01700000005'], ['-7 days','partial','01700000003'],
    ];
    foreach ($cases as $i=>[$when,$status,$phone]) watchOrder($db,$today,(string)$i,$when,$status,$phone);
    for ($i=0;$i<20;++$i) {
        watchOrder($db,$today,'page-'.$i,'-1 day','new','017000001'.str_pad((string)$i,2,'0',STR_PAD_LEFT));
    }
    $dashboard = $admin('/api/dashboard');
    $watch = $dashboard['watch'];
    $expected = ['waitingReview'=>21,'waitingDispatch'=>2,'waitingDelivery'=>1,'samePhone'=>5];
    check($watch===$expected+['days'=>$days] && $dashboard['deliveredValue']===1120,
        'Dhaka review, dispatch and delivery ages use creation day and preserve delivered totals');
    foreach ($expected as $work=>$total) {
        $list = $admin('/api/orders',['work'=>$work,'pageSize'=>20,'sort'=>'oldest']);
        check($list['total']===$total && array_sum($list['statusCounts'])===$total
            && $list['carrierCounts']['unassigned']===$total && count($list['orders'])===min($total,20),
            'Watch drilldown includes all pages and tab counts for '.$work);
    }
    $review = $admin('/api/orders',['work'=>'waitingReview','pageSize'=>20,'page'=>2,'sort'=>'oldest']);
    check(array_column($review['orders'],'id')===['watch-0'], 'Exactly one receipt just before Dhaka midnight on page two');
    $dupes = $admin('/api/orders',['work'=>'samePhone','sort'=>'phone']);
    check(array_column($dupes['orders'],'id')===['watch-2','watch-1','watch-7','watch-5','watch-0'],
        'Group by phone and then creation time, retaining preorders and excluding terminal orders');
    $dupes = $admin('/api/orders',['work'=>'samePhone','status'=>'new','origin'=>'web','from'=>$day,'to'=>$day]);
    check($dupes['total']===1 && $dupes['orders'][0]['id']==='watch-1',
        'An active peer still counts outside the selected date, stage and status');
    check($admin('/api/orders',['work'=>'waitingDelivery','q'=>'watch-4','advance'=>'none'])['total']===1
        && $admin('/api/orders',['work'=>'waitingDispatch','status'=>'rts'])['total']===1,
        'Additional search, payment and status filters intersect the aged queues');
    check($db->query("SELECT COUNT(*) FROM sqlite_master WHERE name IN ('order_followups','order_history','order_reviews')")
        ->fetchColumn()===0, 'Watch reads never create optional history, follow-up or review tables');
    $db->exec("DELETE FROM orders WHERE fingerprint='watch' AND id LIKE 'watch-%'");
}

// The original dashboard fixture has now created and emptied the optional follow-up table.
function exerciseWatchCalendar(Closure $admin, string $temp): void
{
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $today = new DateTimeImmutable('today',new DateTimeZone('Asia/Dhaka'));
    $place = $db->prepare('INSERT INTO order_followups (orderId,dueDate) VALUES (?,?)');
    foreach ([-1,0,0,1,6,7] as $index=>$offset) {
        $id = watchOrder($db,$today,'day-'.$index,'-7 days',$index===1 ? 'delivered' : 'new','0170000020'.$index);
        $place->execute([$id,$today->modify("$offset days")->format('Y-m-d')]);
    }
    $dashboard = $admin('/api/dashboard');
    $days = $dashboard['watch']['days'];
    check(array_column($days,'count')===[2,1,0,0,0,0,1] && $dashboard['work']['overdue']===1
        && $dashboard['work']['followup']===3 && $dashboard['work']['upcoming']===3,
        'Calendar excludes overdue and day seven while existing work totals keep their range');
    foreach ($days as $entry) {
        $result = $admin('/api/orders',['work'=>'scheduledDay','workDate'=>$entry['date'],'sort'=>'followUp']);
        check($result['total']===$entry['count'] && array_column($result['orders'],'followUp')===
            array_fill(0,$entry['count'],$entry['date']), 'Due date is independent of creation date and status');
    }
    $db->exec("DELETE FROM order_followups WHERE orderId LIKE 'watch-day-%'");
    $db->exec("DELETE FROM orders WHERE fingerprint='watch' AND id LIKE 'watch-day-%'");
    check(array_sum(array_column($admin('/api/dashboard')['watch']['days'],'count'))===0,
        'Calendar updates when a follow-up is completed');
}
