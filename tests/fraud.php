<?php
declare(strict_types=1);

// All calls use the loopback router and the disposable database from tests/check.php.
function exerciseStandaloneFraud(Closure $guest, Closure $admin, string $temp): void
{
    $route = '/api/admin/fraud';
    $settings = $route.'-key';
    $phone = ['phone'=>'01700000000'];
    $credentials = ['apiKey'=>'demo-api-key'];
    $guest($settings, null, 401);
    $guest($settings, $credentials, 401);
    $guest($route, $phone, 401);
    $admin($settings, $credentials, 403, false);
    $admin($route, $phone, 403, false);
    $admin($route, null, 405);
    $state = $admin($settings);
    check(!$state['configured'] && !$state['available'], 'No lookup before setup');
    $admin($route, $phone, 409);
    foreach ([[], ['apiKey'=>[]], ['apiKey'=>''], ['apiKey'=>"bad\r\nheader"],
        ['action'=>'other'], ['url'=>'https://private-fixture.invalid']+$credentials] as $bad) {
        $admin($settings, $bad, 422);
    }
    check(!is_file($temp.'/multi-fraud-calls'), 'Invalid configuration never sends a number');
    $admin($settings, $credentials);
    check($admin($settings)['available'] && !$admin('/api/orders')['steadfastConfigured'],
        'Standalone lookup does not enable shipping');
    check(!is_file($temp.'/multi-fraud-calls'), 'Saving settings never calls the external service');
    $result = $admin($route, $phone);
    check($result['report']['delivery_ratio'] === 85.48 && !$result['cached'], 'Standalone report');
    $admin($settings, ['action'=>'disconnect']);
    $admin($route, $phone, 409);
    check($admin('/api/orders')['orders'][0]['deliveryRatio'] === null,
        'Disconnected standalone report disappears from the list');
}

function exerciseMultiFraud(Closure $guest, Closure $admin, Closure $other, string $temp): void
{
    $route = '/api/admin/fraud';
    $settings = $route.'-key';
    $phone = ['phone'=>'01700000000'];
    $credentials = ['apiKey'=>'demo-api-key'];
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $shipping = $db->query('SELECT credentials FROM steadfast_account')->fetchColumn();
    $site = $admin('/api/admin/site');
    $state = $admin($settings);
    check(!$state['configured'] && $state['available'] && $admin($route,$phone)['report']['delivery_ratio'] === 75,
        'Use the existing report when only shipping credentials exist');
    $legacyCalls = count(file($temp.'/fraud-calls'));
    $calls = static fn() => count(file($temp.'/multi-fraud-calls'));
    $before = $calls();
    $saved = $admin($settings,$credentials);
    $state = $other($settings);
    check($saved['configured'] && $state['configured'] && $state['available'], 'Owner settings across sessions');
    $encoded = $db->query('SELECT credentials FROM fraud_account')->fetchColumn();
    check(is_string($encoded) && !str_contains($encoded,$credentials['apiKey'])
        && !str_contains((string)base64_decode($encoded),$credentials['apiKey'])
        && is_file($temp.'/fraud.key'), 'Only sealed credentials in private storage');
    $guest('/storage/fraud.key', null, 404);
    $admin($settings,['apiKey'=>''],422);
    foreach ([['phone'=>'123'], ['phone'=>[]], ['url'=>'https://private-fixture.invalid']+$phone] as $bad) {
        $admin($route,$bad,422);
    }
    check($admin('/api/orders')['orders'][0]['deliveryRatio'] === null && $calls() === $before,
        'Changing credentials hides old ratios without uploading the order list');

    $result = $admin($route,['phone'=>'+৮৮০ ১৭০০-০০০০০০']);
    $report = $result['report'];
    check(!$result['cached'] && $report['total_parcel'] === 620 && $report['delivered_count'] === 530
        && $report['cancelled_count'] === 90 && $report['delivery_ratio'] === 85.48
        && $report['level'] === 'safe' && $report['total_reports'] === 0 && $report['checkedAt'] > 0,
        'Multi-courier totals, verdict and report count');
    $carriers = array_change_key_case(array_column($report['carriers'],null,'name'));
    check(count($carriers) === 7 && $carriers['pathao']['total_parcel'] === 150
        && $carriers['pathao']['success_parcel'] === 120 && $carriers['pathao']['cancelled_parcel'] === 30
        && $carriers['redx']['success_ratio'] === 81.25 && $carriers['parceldex']['total_parcel'] === 0,
        'Carrier breakdown preserves decimal ratios and empty history');
    $repeat = $admin($route,$phone);
    check($repeat['cached'] && $repeat['report'] === $report && $calls() === $before+1,
        'Equivalent Bengali and local phone formats reuse the report');
    check($admin('/api/orders')['orders'][0]['deliveryRatio'] === 85.48
        && $other('/api/orders')['orders'][0]['deliveryRatio'] === null,
        'Cached ratio is confined to the requesting session');
    check(!$other($route,$phone)['cached'] && $calls() === $before+2, 'Independent session lookup');

    $responses = [$saved,$state,$result];
    foreach (['01700000001'=>429,'01700000002'=>502,'01700000004'=>502,'01700000005'=>502] as $number=>$status) {
        $responses[] = $admin($route,['phone'=>$number],$status);
    }
    $empty = $admin($route,['phone'=>'01700000003'])['report'];
    check($empty['total_parcel'] === 0 && $empty['delivery_ratio'] === null, 'No activity is not a zero success rate');
    $responses[] = $admin($settings,['apiKey'=>'invalid-test-key']);
    check($other('/api/orders')['orders'][0]['deliveryRatio'] === null, 'Replacement invalidates old ratios across sessions');
    $responses[] = $other($route,$phone,422);
    check(count(file($temp.'/fraud-calls')) === $legacyCalls, 'Errors never reroute a customer number to another service');
    $private = json_encode($responses, JSON_THROW_ON_ERROR);
    foreach (['demo-api-key','invalid-test-key','private-fixture','01700000000','01700000006','"logo"'] as $needle) {
        check(!str_contains($private,$needle), 'Responses strip secrets, echoed phones and upstream metadata');
    }
    $admin($settings,['action'=>'disconnect']);
    check(!$admin($settings)['configured'] && $db->query('SELECT COUNT(*) FROM fraud_account')->fetchColumn() === 0,
        'Disconnect removes the private credential record');
    check($db->query('SELECT credentials FROM steadfast_account')->fetchColumn() === $shipping
        && $admin('/api/orders')['steadfastConfigured'] && $admin('/api/admin/site') === $site,
        'Fraud settings leave shipping credentials and CMS untouched');
}

// Use the same disposable checkout, courier router and two independent owner sessions.
function exerciseWebFraud(Closure $guest, Closure $admin, Closure $other, string $temp): void
{
    // Earlier suites intentionally use most of this loopback client's request budgets.
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $peer = hash('sha256','127.0.0.1');
    $db->prepare('DELETE FROM limits WHERE bucket IN (?,?,?)')->execute(['order'.$peer,'fraud'.$peer,'web-fraud'.$peer]);
    $catalog = $guest('/api/site');
    $product = $catalog['site']['products'][0];
    $variant = $product['variants'][0];
    $cart = static fn(string $phone) => [
        'requestId'=>bin2hex(random_bytes(16)), 'revision'=>$catalog['revision'],
        'slug'=>$product['slug'], 'variant'=>0, 'size'=>$variant['needsSize'] ? $product['sizes'][0] : '',
        'quantity'=>1, 'zone'=>'outside', 'total'=>$variant['price']+$catalog['site']['outsideFee'],
        'name'=>'Web fixture', 'address'=>'Fixture address', 'phone'=>$phone,
    ];
    $row = static function (Closure $client, string $id): array {
        $orders = $client('/api/orders',['q'=>$id])['orders'];
        check(count($orders)===1 && $orders[0]['id']===$id && $orders[0]['status']==='new',
            'A report cannot approve, cancel or duplicate the web order');
        return $orders[0];
    };
    $calls = static fn() => count(file($temp.'/multi-fraud-calls'));
    $settings = '/api/admin/fraud-key';
    $admin($settings,['apiKey'=>'demo-api-key']);
    $before = $calls();
    $order = $cart('০১৭০০০০০৯৯৮');
    $guest('/api/order',['total'=>1]+$order,409);
    check($calls()===$before,'Rejected order sends no phone');
    $receipt = $guest('/api/order?fixture=web',$order,200,false);
    $id = $receipt['id'];
    check($receipt===['id'=>$id,'total'=>$order['total']], 'No private web check in the receipt');
    $tracking = $guest('/api/track',['id'=>$id,'phone'=>$order['phone']]);
    check(array_keys($tracking)===['id','createdAt','status','total','trackingCode','afterSales']
        && $tracking['status']==='new' && $calls()===$before+1, 'One automatic lookup, private tracking');
    foreach ([$admin,$other] as $owner) {
        $saved = $row($owner,$id);
        check($saved['fraudState']==='ready' && $saved['deliveryRatio']===85.48,
            'Web success rate persists across owner sessions without clicking');
    }
    check($guest('/api/order',$order)===$receipt,'Retry returns the same receipt');
    $another = $guest('/api/order',$cart('01700000998'));
    check($another['id']!==$id && $row($admin,$another['id'])['deliveryRatio']===85.48 && $calls()===$before+1,
        'Listing, retries and another order with the same normalized phone reuse the result');

    foreach ([
        ['01700000003','empty',null], ['01700000999','ready',0],
        ['01700000004','failed',null], ['01700000001','failed',null],
    ] as [$phone,$state,$rate]) {
        $result = $guest('/api/order',$cart($phone));
        $fixtures[$phone] = $result['id'];
        $item = $row($other,$result['id']);
        check($item['fraudState']===$state && $item['deliveryRatio']===$rate,
            'Distinguish empty history, zero success and unavailable results while accepting orders');
    }
    check($calls()===$before+5, 'One check per new phone, including failures');
    $number = ['phone'=>'01700000998'];
    $admin('/api/admin/fraud',$number);
    check($admin('/api/admin/fraud',$number)['cached'], 'Reuse matching owner report');
    // Model a later unsuccessful automatic check while an owner tab has a cached report.
    $sealed = $db->query('SELECT credentials FROM fraud_account WHERE id=1')->fetchColumn();
    $key = hash('sha256', 'check:'.$sealed.':'.$number['phone']);
    $db->prepare("UPDATE web_fraud_rates SET state='failed',ratio=NULL,checkedAt=? WHERE lookupKey=?")
        ->execute([time(),$key]);
    check($row($admin,$id)['fraudState']==='failed' && !$admin('/api/admin/fraud',$number)['cached']
        && $row($other,$id)['deliveryRatio']===85.48, 'Owner retry overrides stale cache and repairs rate');
    $retry = '/api/admin/fraud-retry';
    $guest($retry,[],401);
    $admin($retry,null,405);
    $admin($retry,[],403,false);
    $admin($retry,$number,422);
    $idle = ['checked'=>0,'changed'=>0,'failed'=>0];
    $due = static function (string $id) use ($db) {
        // Move only a queued test job's deadline, never the server clock.
        $update = $db->prepare('UPDATE web_fraud_retries SET retryAt=? WHERE orderId=? AND retryAt IS NOT NULL');
        $update->execute([time()-1,$id]);
        check($update->rowCount()===1,'Expected a queued retry');
    };
    $initial = $calls();
    $once = $guest('/api/order',$cart('01700000997'))['id'];
    $failed = $row($admin,$once);
    check($failed['fraudState']==='failed' && $failed['fraudRetries']===0
        && $failed['fraudRetryAt']===$failed['fraudCheckedAt']+60
        && $admin($retry,[])===$idle && $calls()===$initial+1, 'Transient error waits for its deadline');
    // Model another order after the initial 30s failure cooldown, before the 60s retry.
    $db->prepare('UPDATE web_fraud_rates SET checkedAt=checkedAt-31
        WHERE lookupKey=(SELECT lookupKey FROM web_fraud_retries WHERE orderId=?)')->execute([$once]);
    $newer = $guest('/api/order',$cart('01700000997'))['id'];
    $waiting = $row($admin,$newer);
    check($waiting['fraudRetryAt']===$failed['fraudRetryAt'] && $waiting['fraudRetries']===0
        && $row($admin,$once)['fraudRetryAt']===null && $calls()===$initial+1,
        'Repeated phone retains backoff and transfers the job to the latest eligible order');
    $admin('/api/status',['id'=>$once,'status'=>'cancelled']);
    $due($newer);
    check($other($retry,[])===['checked'=>1,'changed'=>1,'failed'=>0]
        && $admin($retry,[])===$idle && $calls()===$initial+2, 'One due job shared by owner sessions');
    $recovered = $row($admin,$newer);
    check($recovered['deliveryRatio']===85.48 && $recovered['fraudRetryAt']===null,
        'Successful retry updates the list and clears the queue without changing status');

    $timeout = $fixtures['01700000004'];
    for ($attempt=1; $attempt<=2; $attempt++) {
        $due($timeout);
        check($admin($retry,[])===['checked'=>1,'changed'=>1,'failed'=>1], 'Bounded network retry');
        $result = $row($other,$timeout);
        check($result['fraudState']==='failed' && $result['fraudRetries']===$attempt
            && $result['fraudRetryAt']===($attempt===1 ? $result['fraudCheckedAt']+300 : null),
            'Increase backoff then leave only manual retry');
    }
    check($other($retry,[])===$idle && $calls()===$initial+4,'Exhaustion and listing never spend another check');
    $bad = $guest('/api/order',$cart('01700000002'))['id'];
    $invalid = $row($admin,$bad);
    check($invalid['fraudState']==='failed' && $invalid['fraudRetryAt']===null,
        'Malformed provider data is not a transient transport error');
    foreach (['01700000994'=>'cancelled','01700000993'=>'changed'] as $phone=>$reason) {
        $skip = $guest('/api/order',$cart($phone))['id'];
        $row($admin,$skip);
        $due($skip);
        if ($reason==='cancelled') $admin('/api/status',['id'=>$skip,'status'=>'cancelled']);
        else $db->prepare('UPDATE orders SET phone=? WHERE id=?')->execute(['01700000789',$skip]);
        $beforeSkip = $calls();
        check($other($retry,[])===$idle && $calls()===$beforeSkip, 'Never retry an ineligible or reassigned phone');
    }
    $due($fixtures['01700000001']);
    $beforeRotation = $calls();
    $admin($settings,['apiKey'=>'replacement-test-key']);
    check($other($retry,[])===$idle,'Changing the API key cancels pending work');
    $stale = $row($other,$id);
    check($stale['deliveryRatio']===null && $stale['fraudState']===null && $calls()===$beforeRotation,
        'Key changes hide the old web result without submitting existing customers');
    $admin($settings,['action'=>'disconnect']);
    $legacy = count(file($temp.'/fraud-calls'));
    $fallback = $guest('/api/order',$cart('01700000996'));
    check($row($other,$fallback['id'])['deliveryRatio']===75 && count(file($temp.'/fraud-calls'))===$legacy+1,
        'Configured courier supplies the automatic rate when no dedicated key exists');
    $limited = $guest('/api/order',$cart('01700000001'))['id'];
    $row($admin,$limited);
    $due($limited);
    check($other($retry,[])['failed']===1 && count(file($temp.'/fraud-calls'))===$legacy+3
        && $calls()===$beforeRotation,'Fallback retries use only the original transport');
}
