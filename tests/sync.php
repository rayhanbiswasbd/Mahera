<?php
declare(strict_types=1);

// Uses only the claims created by exerciseCourier on this disposable database.
function exerciseSync(Closure $guest, Closure $admin, string $temp, string $base, array $receipt): void
{
    $profile = '/api/steadfast';
    $poll = $profile.'/poll';
    $generate = $profile.'/token';
    $hook = $profile.'/webhook';
    $remote = client($base);
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $id = $receipt['id'];
    $read = static fn(string $id) => $admin('/api/orders', ['q'=>$id])['orders'][0];
    check($read($id)['status'] === 'shipped', 'Manual status check also synchronizes the order');
    $guest($poll, [], 401);
    $guest($generate, [], 401);
    $admin($generate, [], 403, false);
    $admin($poll, [], 403, false);
    check(!$admin($profile)['webhookEnabled'], 'Callback not configured by default');
    $remote($hook, [], 401, false);
    $previous = $admin($generate, [])['token'];
    $token = $admin($generate, [])['token'];
    $settings = $admin($profile);
    check($settings['webhookEnabled'] && strlen($token) === 64 && $previous !== $token
        && !str_contains(json_encode($settings, JSON_THROW_ON_ERROR), $token)
        && $db->query('SELECT tokenHash FROM steadfast_webhook')->fetchColumn() === hash('sha256', $token),
        'Webhook token rotation, one-time display and hash storage');
    $event = [
        'invoice'=>$id, 'consignment_id'=>12345678, 'status'=>'delivered_approval_pending',
        'cod_amount'=>$receipt['total'], 'updated_at'=>'2025-12-10T04:00:00.100000Z',
    ];
    $post = static fn(array $overrides, int $expected=200) =>
        $remote($hook, $overrides + $event, $expected, false, 'Bearer '.$token);
    foreach (['pending_return','pending_cancel','returned','lost'] as $i=>$local) {
        $admin('/api/status',['id'=>$id,'status'=>$local]);
        $post(['status'=>'pending','updated_at'=>'2025-12-10T03:00:0'.$i.'Z']);
        check($read($id)['status']===$local, 'Transit scan respects '.$local);
    }
    $admin('/api/status',['id'=>$id,'status'=>'shipped']);
    $remote($hook, $event, 401, false, 'Bearer '.$previous);
    $post(['consignment_id'=>'9999999'], 409);
    $post(['invoice'=>'MH-MISSING'], 404);
    $post(['status'=>'not_a_parcel_status'], 422);
    $post(['updated_at'=>'invalid'], 422);
    check($post([])['status'] === 'success' && $read($id)['status'] === 'shipped',
        'A pending approval cannot settle an order');
    $post(['status'=>'cancelled', 'updated_at'=>'2025-12-10T04:00:00.099999Z']);
    $post(['status'=>'cancelled']);
    check($read($id)['shipment']['deliveryStatus'] === 'delivered_approval_pending',
        'Older and duplicate events cannot overwrite state');
    $eventTime = '2025-12-10T04:00:00.100001Z';
    $post(['status'=>'delivered','updated_at'=>$eventTime]);
    $post(['status'=>'delivered','updated_at'=>$eventTime]);
    $post(['status'=>'pending','updated_at'=>'2025-12-10T04:01:00Z']);
    $result = $read($id);
    check($result['status'] === 'delivered' && $result['shipment']['deliveryStatus'] === 'delivered'
        && $result['total'] === $receipt['total'], 'Verified webhook settles once without a stale regression');

    // Exercise three recovered invoices from the timeout and duplicate simulations.
    $others = $db->query('SELECT orderId FROM steadfast_shipments WHERE consignmentId IS NULL ORDER BY rowid')
        ->fetchAll(PDO::FETCH_COLUMN);
    check(count($others) >= 3, 'Recovered shipment fixtures');
    foreach (['partial_delivered'=>'partial', 'cancelled'=>'cancelled'] as $state=>$expected) {
        $other = array_shift($others);
        $cid = $expected === 'partial' ? '123451' : '123452';
        $post(['invoice'=>$other, 'consignment_id'=>'12345678', 'status'=>$state], 409);
        $post(['invoice'=>$other, 'consignment_id'=>$cid, 'status'=>$state]);
        $post(['invoice'=>$other, 'consignment_id'=>'123479', 'status'=>$state], 409);
        $bound = $read($other);
        check($bound['shipment']['consignmentId'] === $cid && $bound['status'] === $expected,
            'Recovered invoice binds one CID and maps courier state to '.$expected);
    }
    // Age only one row to test the fallback without sleeping a full minute.
    $db->exec('UPDATE steadfast_sync SET nextPoll = 0');
    file_put_contents($temp.'/scenario', 'delivered');
    try {
        $run = $admin($poll, []);
        check($run['checked'] === 1 && $run['changed'] === 1 && $read($others[0])['status'] === 'delivered',
            'Automatic invoice lookup settles the open order and skips final parcels');
        check($admin($poll, [])['checked'] === 0, 'Completed parcels stay outside the polling queue');
        $db->prepare("UPDATE steadfast_shipments SET deliveryStatus='pending' WHERE orderId=?")->execute([$others[0]]);
        check($admin($poll, [])['checked'] === 0, 'Other tabs share the per-shipment cooldown');
        $db->prepare("UPDATE steadfast_shipments SET deliveryStatus='delivered' WHERE orderId=?")->execute([$others[0]]);

        // Simulate a pre-sync store with a delivered receipt and a still-open local order.
        $db->prepare('DELETE FROM steadfast_sync WHERE orderId=?')->execute([$others[0]]);
        $db->prepare("UPDATE orders SET status='shipped' WHERE id=?")->execute([$others[0]]);
        file_put_contents($temp.'/scenario', 'missing');
        $legacy = $admin($poll, []);
        check($legacy['changed'] === 1 && $legacy['failed'] === 0 && $read($others[0])['status'] === 'delivered',
            'Existing final receipt settles the legacy order even when the courier is unavailable');
        check($admin($poll, [])['checked'] === 0, 'Final alignment runs only once');
    } finally {
        file_put_contents($temp.'/scenario', '');
    }
    check($admin('/api/dashboard')['deliveredValue'] === 2 * $receipt['total'],
        'Dashboard revenue includes full deliveries only');
}
