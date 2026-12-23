<?php
declare(strict_types=1);

// Run with php tests/check.php. The child server gets a fresh, private SQLite database.
if (PHP_SAPI !== 'cli') {
    exit;
}

function check(bool $ok, string $message): void
{
    if (!$ok) {
        throw new RuntimeException($message);
    }
}

function client(string $base): Closure
{
    $curl = curl_init();
    $csrf = '';
    return function (string $path, ?array $data = null, int $expected = 200, bool $withCsrf = true, ?string $authorization = null) use ($curl, $base, &$csrf) {
        curl_reset($curl); // Retains the in-memory cookie jar for this browser.
        curl_setopt_array($curl, [
            CURLOPT_URL => $base . $path, CURLOPT_PROXY => '', CURLOPT_COOKIEFILE => '',
            CURLOPT_TIMEOUT => 10, CURLOPT_RETURNTRANSFER => true, CURLOPT_USERAGENT => 'MaheraCheckoutTest/1',
        ]);
        if ($data !== null) {
            $headers = $withCsrf ? ["X-CSRF-Token: $csrf"] : [];
            if ($authorization !== null) {
                $headers[] = 'Authorization: '.$authorization;
            }
            $body = $data;
            if ($path !== '/api/upload') {
                $headers[] = 'Content-Type: application/json';
                $body = json_encode((object)$data, JSON_THROW_ON_ERROR);
            }
            curl_setopt_array($curl, [CURLOPT_HTTPHEADER => $headers, CURLOPT_POSTFIELDS => $body]);
        }
        $response = curl_exec($curl);
        $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        check($response !== false && $status === $expected, "$path expected HTTP $expected, got $status " . curl_error($curl));
        $GLOBALS['requests']++;
        if (!str_starts_with($path, '/api/')) {
            return $response;
        }
        $json = json_decode($response, true, 32, JSON_THROW_ON_ERROR);
        $csrf = $json['csrf'] ?? $csrf;
        return $json;
    };
}

// Only touch this test server's disposable database. Simulate an installation before slide settings.
function exerciseSlides(Closure $guest, Closure $admin, string $temp): void
{
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $fresh = $admin('/api/admin/site');
    $defaults = $fresh['site']['slides'];
    check($defaults['topMs'] === 6000 && $defaults['largeMs'] === 3500 && $defaults['reviewMs'] === 3000,
        'Original slide timing');
    $before = $fresh['site'];
    unset($before['slides']);
    $before['hero']['line1'] = 'আগের ব্যানার';
    $legacy = json_encode($before, JSON_THROW_ON_ERROR);
    $replace = $db->prepare('UPDATE settings SET content = ?, revision = revision + 1 WHERE id = 1 AND revision = ?');
    $replace->execute([$legacy, $fresh['revision']]);
    $snapshot = $admin('/api/admin/site');
    check($snapshot['site'] === $before + ['slides' => $defaults] && $snapshot === $guest('/api/site'),
        'Legacy display and admin agree without replacing custom content');
    check($snapshot['revision'] === $fresh['revision'] + 1
        && $db->query('SELECT content FROM settings')->fetchColumn() === $legacy, 'Reads do not write defaults');

    foreach ([
        ['topMs' => 900], ['largeMs' => 60100], ['reviewMs' => 3050], ['topMs' => '6000'],
        ['fadeMs' => 150], ['fadeMs' => 2100], ['largeMs' => 1000, 'fadeMs' => 1000],
        ['reviewMoveMs' => 125], ['reviewMoveMs' => 3050], ['progressHeight' => 0],
        ['progressHeight' => 11], ['progressColor' => '#abc'], ['themeColor' => 'false'],
        ['showProgress' => 1], ['reviewAuto' => null], ['unknown' => true],
    ] as $invalid) {
        $candidate = $snapshot;
        $candidate['site']['slides'] = $invalid + $defaults;
        $admin('/api/admin/site', $candidate, 422);
    }
    $candidate = $snapshot;
    unset($candidate['site']['slides']['topAuto']);
    $admin('/api/admin/site', $candidate, 422);
    check($admin('/api/admin/site') === $snapshot, 'Invalid settings do not publish or advance the revision');
    $snapshot['site']['slides'] = [
        'topAuto' => false, 'topMs' => 1000, 'largeAuto' => false, 'largeMs' => 60000,
        'fadeMs' => 2000, 'showProgress' => false, 'progressHeight' => 10, 'progressColor' => '#AF315a',
        'themeColor' => false, 'reviewAuto' => false, 'reviewMs' => 2500, 'reviewMoveMs' => 150,
    ];
    $saved = $admin('/api/admin/site', $snapshot);
    check($saved['site'] === $snapshot['site'] && $saved === $guest('/api/site') && $saved === $admin('/api/admin/site'),
        'Existing shop can save and reload custom slide settings');
    $replace->execute([$legacy, $saved['revision']]);
    check($replace->rowCount() === 1 && $db->query('SELECT content FROM settings')->fetchColumn() === $legacy,
        'Restore original settings content with a revision guard');
}

function exerciseDashboard(Closure $admin, string $temp): void
{
    $admin('/api/dashboard', [], 405);
    $empty = $admin('/api/dashboard');
    $today = new DateTimeImmutable('today', new DateTimeZone('Asia/Dhaka'));
    check($empty['recent'] === [] && $empty['deliveredValue'] === 0 && array_sum($empty['counts']) === 0,
        'Empty dashboard');
    foreach (['today','dispatch','delivery','followup','upcoming','overdue'] as $key) {
        check($empty['work'][$key]===0, 'Empty work count '.$key);
    }
    check(count($empty['days']) === 30 && $empty['days'][0]['date'] === $today->modify('-29 days')->format('Y-m-d')
        && $empty['days'][29]['date'] === $today->format('Y-m-d')
        && array_sum(array_column($empty['days'], 'count')) === 0, 'Empty 30-day Dhaka chart');

    // The only rows at this point belong to this isolated fixture.
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $insert = $db->prepare("INSERT INTO orders (id, requestId, fingerprint, createdAt, status, slug, product,
        variant, size, quantity, unitPrice, zone, fee, total, name, phone, address)
        VALUES (?, ?, 'test', ?, ?, 'muslima-set', 'Test product', 'Test', '', 2, 500, 'outside', 120, 1120,
            'Private name', '01700000000', 'Private address')");
    $samples = [
        ['-29 days -1 second', 'delivered'], ['-29 days', 'cancelled'], ['-2 days', 'new'],
        ['-1 second', 'confirmed'], ['today', 'shipped'], ['today', 'delivered'],
    ];
    foreach ($samples as $i => [$when, $status]) {
        $id = 'fixture-'.$i;
        $insert->execute([$id, $id, gmdate('c', $today->modify($when)->getTimestamp()), $status]);
    }
    $summary = $admin('/api/dashboard');
    check($summary['counts'] === ['new'=>1, 'confirmed'=>1, 'shipped'=>1, 'delivered'=>2, 'cancelled'=>1, 'partial'=>0, 'preorder'=>0,
        'rts'=>0, 'pending_return'=>0, 'returned'=>0, 'pending_cancel'=>0, 'lost'=>0]
        && $summary['deliveredValue'] === 2240, 'All-time status counts and delivered totals including fees');
    check(count($summary['days']) === 30 && $summary['days'][0]['count'] === 1 && $summary['days'][28]['count'] === 1
        && $summary['days'][29]['count'] === 2 && array_sum(array_column($summary['days'], 'count')) === 5,
        'Dhaka midnight and 30-day boundaries, including cancelled orders');
    check(array_column($summary['recent'], 'id') === ['fixture-5','fixture-4','fixture-3','fixture-2','fixture-1']
        && array_keys($summary['recent'][0]) === ['id','createdAt','slug','product','quantity','total','status'],
        'Latest five orders without customer details');
    foreach (['today'=>['fixture-4','fixture-5'],'dispatch'=>['fixture-3'],'delivery'=>['fixture-4'],'followup'=>[]] as $key=>$ids) {
        $filtered = $admin('/api/orders',['work'=>$key]);
        $actual = array_column($filtered['orders'],'id');
        sort($actual);
        check($actual===$ids && $filtered['total']===$summary['work'][$key], 'Dhaka work scope '.$key);
    }
    $admin('/api/orders',['work'=>'invalid'],422);
    $admin('/api/orders',['work'=>['today']],422);
    $admin('/api/orders',['sort'=>'followUp'],422);
    check($admin('/api/orders',['work'=>'upcoming','sort'=>'followUp'])['total']===0, 'No reminders on legacy database');
    $scope = ['origin'=>'web', 'zone'=>'outside', 'carrier'=>'unassigned', 'q'=>'PRIVATE address',
        'from'=>$today->format('Y-m-d'), 'to'=>$today->format('Y-m-d')];
    $list = $admin('/api/orders', ['status'=>'delivered'] + $scope);
    check($list['total']===1 && $list['statusCounts']['shipped']===1 && $list['carrierCounts']['unassigned']===1
        && $list['orders'][0]['id']==='fixture-5', 'Legacy store, date boundaries, address and paired counts');
    check($admin('/api/orders', ['origin'=>'manual'])['total']===0
        && $admin('/api/orders', ['carrier'=>'steadfast'])['total']===0, 'Optional tables absent');
    foreach (['rts','pending_return','returned','pending_cancel','lost'] as $status) {
        $admin('/api/status', ['id'=>'fixture-4','status'=>$status]);
        check($admin('/api/orders', ['status'=>$status])['total']===1, "Operation status $status");
    }
    for ($i=6;$i<38;$i++) {
        $insert->execute(['fixture-'.$i, 'fixture-'.$i, gmdate('c', $today->getTimestamp()), 'new']);
    }
    $db->exec("UPDATE orders SET total=9900, phone='01800000000' WHERE id='fixture-7'");
    $workPage = $admin('/api/orders',['work'=>'today','page'=>2,'pageSize'=>20]);
    check($workPage['total']===34 && count($workPage['orders'])===14 && $workPage['statusCounts']['new']===32
        && $admin('/api/dashboard')['work']['today']===34, 'Daily work includes the whole filtered set before pagination');
    $paged = $admin('/api/orders', ['page'=>2, 'duplicates'=>true, 'sort'=>'oldest']);
    check(count($paged['orders'])===7 && $paged['total']===37 && $paged['statusCounts']['new']===32
        && $paged['orders'][0]['id']==='fixture-31', 'Counts and duplicate phones span pages');
    check($admin('/api/orders', ['sort'=>'highest'])['orders'][0]['id']==='fixture-7', 'Order by amount');
    foreach ([['sort'=>'total desc;'],['carrier'=>'other'],['origin'=>'other'],['duplicates'=>'false'],
        ['zone'=>'unknown'],['from'=>'2026-02-30'],['from'=>'2026-03-01','to'=>'2026-02-01']] as $bad) {
        $admin('/api/orders',$bad,422);
    }
    $web = ['origin'=>'web', 'stage'=>'processing'];
    $queue = $admin('/api/orders',$web);
    check($queue['total']===33 && count($queue['orders'])===20 && $queue['stageCounts']['approved']===4
        && $queue['stageCounts']['cancelled']===1, 'Initial review buckets span multiple pages');
    check(count($admin('/api/orders',$web+['page'=>2])['orders'])===13, 'Review page 2');
    foreach ([50,100] as $limit) {
        check(count($admin('/api/orders',$web+['pageSize'=>$limit])['orders'])===33, "Review page size $limit");
    }
    foreach ([['pageSize'=>'20'],['pageSize'=>0],['pageSize'=>200],['stage'=>'incomplete'],
        ['origin'=>'web','stage'=>'bogus'],['origin'=>'web','fulfillment'=>true]] as $bad) {
        $admin('/api/orders',$bad,422);
    }
    $review = '/api/admin/review';
    $admin($review,[],403,false);
    $rows = [['id'=>'fixture-6','status'=>'new','version'=>0],['id'=>'fixture-7','status'=>'new','version'=>0]];
    $admin($review,['action'=>'posted','rows'=>$rows],422);
    $admin($review,['action'=>'approved','rows'=>[$rows[0],$rows[0]]],422);
    $admin($review,['action'=>'approved','rows'=>array_fill(0,101,$rows[0])],422);
    $admin($review,['action'=>'approved','rows'=>[$rows[0],['id'=>'fixture-5','status'=>'delivered','version'=>0]]],409);
    check($admin('/api/orders',$web)['total']===33, 'No partial update for locked orders');
    foreach (['incomplete','good_no_response','no_response','advance_payment','on_hold','cancelled','processing','approved','rts'] as $action) {
        check($admin($review,compact('action','rows'))['updated']===2, 'Web batch '.$action);
        $stage = $action==='rts' ? 'approved' : $action;
        $result = $admin('/api/orders',['stage'=>$stage,'q'=>'fixture-6']+$web);
        $entry = $result['orders'][0];
        check($result['total']===1 && $entry['stage']===$stage && $entry['version']===$rows[0]['version']+1,
            'Reload review stage '.$action);
        $admin($review,['action'=>'processing','rows'=>$rows],409);
        foreach ($rows as $i=>$row) {
            $rows[$i]['status']=$entry['status'];
            $rows[$i]['version']=$entry['version'];
        }
        if ($stage === 'cancelled') $admin($review,compact('action','rows'));
        check($admin('/api/orders',['fulfillment'=>true,'q'=>'fixture-6'])['total']===(int)($stage==='approved'),
            'Approval controls fulfillment visibility');
    }
    check($entry['status']==='rts', 'RTS advances the lifecycle without booking');
    $edit = ['action'=>'details','rows'=>[$rows[0]],'note'=>'<test>','tags'=>'VIP','printed'=>true,'crossSale'=>false];
    $admin($review,['note'=>str_repeat('a',501)]+$edit,422);
    $admin($review,$edit);
    $admin($review,$edit,409);
    $edited = $admin('/api/orders',['fulfillment'=>true,'q'=>'vip'])['orders'][0];
    check($edited['printed'] && !$edited['crossSale'] && $edited['note']==='<test>' && $edited['status']==='rts',
        'Admin details remain independent of lifecycle');
    $admin('/api/status',['id'=>'fixture-6','status'=>'new','previous'=>'confirmed'],409);
    $admin('/api/status',['id'=>'fixture-6','status'=>'new','previous'=>'rts','version'=>$rows[0]['version']],409);
    $admin('/api/status',['id'=>'fixture-6','status'=>'new','previous'=>'rts','version'=>$edited['version']]);
    check($admin('/api/orders',['q'=>'fixture-6']+$web)['total']===1, 'Reopen into processing');

    check($admin('/api/dashboard')['work']['dispatch']===2 && $admin('/api/orders',['work'=>'dispatch','status'=>'rts'])['total']===1,
        'Dispatch includes ready and confirmed, filtered by tab');
    $task = ['action'=>'details','rows'=>[['id'=>'fixture-8','status'=>'new','version'=>0]],
        'note'=>'Callback','tags'=>'','printed'=>false,'crossSale'=>false];
    foreach (['2026-02-30',null,42,'0000-01-01'] as $badDate) $admin($review,['followUp'=>$badDate]+$task,422);
    $admin($review,['followUp'=>'']+$task,403,false);
    $day = $today->format('Y-m-d');
    foreach ([[$day,1,0,0],[null,1,0,0],[$today->modify('-1 day')->format('Y-m-d'),1,1,0],
              [$today->modify('+1 day')->format('Y-m-d'),0,0,1],['',0,0,0]] as [$date,$due,$late,$future]) {
        // Legacy clients omit followUp when saving notes.
        $admin($review,$date===null ? $task : ['followUp'=>$date]+$task);
        $admin($review,['followUp'=>'']+$task,409);
        $task['rows'][0]['version']++;
        $saved = $admin('/api/orders',['q'=>'fixture-8'])['orders'][0];
        check($saved['followUp']===($date ?? $day) && $saved['version']===$task['rows'][0]['version'] && $saved['status']==='new',
            'Schedule, update from old client, reschedule and clear');
        $work = $admin('/api/dashboard')['work'];
        foreach (['followup'=>$due,'overdue'=>$late,'upcoming'=>$future] as $key=>$n) {
            $filtered = $admin('/api/orders',['work'=>$key,'sort'=>'followUp']);
            check($work[$key]===$n && $filtered['total']===$n && array_column($filtered['orders'],'id')===($n ? ['fixture-8'] : []),
                'Dashboard and order list agree for '.$key);
        }
    }
    check((int)$db->query('SELECT COUNT(*) FROM order_followups')->fetchColumn()===0,'Completing removes the date only');
    $admin($review,['followUp'=>$day]+$task);
    $second = ['rows'=>[['id'=>'fixture-9','status'=>'new','version'=>0]]] + $task;
    $admin($review,['followUp'=>$today->modify('-1 day')->format('Y-m-d')]+$second);
    $due = $admin('/api/orders',['work'=>'followup','sort'=>'followUp']);
    check(array_column($due['orders'],'id')===['fixture-9','fixture-8'], 'Earlier follow-up first for equal creation times');
    foreach ([$task,$second] as $clear) {
        ++$clear['rows'][0]['version'];
        $admin($review,['followUp'=>'']+$clear);
    }
    $db->exec("DELETE FROM order_reviews WHERE orderId LIKE 'fixture-%'");
    // Status transitions add dated and history rows even for synthetic list orders.
    $db->exec("DELETE FROM order_history WHERE orderId LIKE 'fixture-%'");
    $db->exec("DELETE FROM business_dates WHERE orderId LIKE 'fixture-%'");
    $db->exec("DELETE FROM orders WHERE id LIKE 'fixture-%'");
}

function exerciseCourier(Closure $guest, Closure $admin, Closure $other, string $temp, array $receipt): void
{
    $route = '/api/steadfast';
    $book = $route.'/book';
    $status = $route.'/status';
    $id = ['id'=>$receipt['id']];
    $keys = ['apiKey'=>'fake-api-key', 'secretKey'=>'fake-secret-key'];
    $public = $guest('/api/site');
    $private = $admin('/api/admin/site');
    $guest($route, null, 401);
    foreach ([$route, $book, $status] as $path) {
        $guest($path, [], 401);
        $admin($path, [], 403, false);
    }
    $admin($book, null, 405);
    $admin('/api/steadfast/summary', null, 409);
    check(!$admin($route)['configured'] && !$admin('/api/orders')['steadfastConfigured'], 'No courier configured');
    $admin($book, $id, 409);
    $admin($route, ['apiKey'=>"invalid\r\nkey"] + $keys, 422);
    $invalid = $admin($route, ['secretKey'=>'incorrect-secret'] + $keys, 422);
    check(!$admin($route)['configured'], 'Rejected credentials not installed');
    $connected = $admin($route, $keys);
    $verified = $other($route, ['action'=>'verify']);
    $admin($route, ['secretKey'=>'incorrect-secret'] + $keys, 422);
    $settings = $other($route);
    check($connected['configured'] && $verified['configured'] && $settings['configured'],
        'Zero balance accepted and rejected replacement does not discard valid credentials');
    $safe = json_encode([$invalid, $connected, $verified, $settings], JSON_THROW_ON_ERROR);
    foreach ($keys as $key) {
        check(!str_contains($safe, $key), 'No echoed credentials in settings or error responses');
    }

    $admin($book, ['id'=>['nested']], 422);
    $admin($book, ['id'=>'MH-DEADBEEFDEAD'], 404);
    $admin($book, $id + ['cod_amount'=>1], 422);
    $admin($book, $id + ['recipient_phone'=>'01811111111'], 422);
    foreach (['delivered', 'shipped', 'cancelled'] as $blocked) {
        $admin('/api/status', $id + ['status'=>$blocked]);
        $admin($book, $id, 409);
    }
    $admin('/api/status', $id + ['status'=>'confirmed']);
    $version = $admin('/api/orders')['orders'][0]['version'];
    $preview = $id + ['status'=>'confirmed','version'=>$version];
    $admin($book, $id + ['version'=>$version], 422);
    $admin($book, ['version'=>'0'] + $preview, 422);
    $admin($book, $preview + ['cod_amount'=>1], 422);
    $admin($status, $preview, 422);
    $admin($book, ['version'=>$version+1] + $preview, 409);
    $admin($book, ['status'=>'new'] + $preview, 409);
    $admin('/api/admin/review', ['action'=>'on_hold','rows'=>[$preview]]);
    $held = $admin('/api/orders')['orders'][0];
    $heldPreview = $id + ['status'=>'new','version'=>$held['version']];
    $admin($book, $heldPreview, 409);
    $admin($book, $id, 409);
    $admin('/api/admin/review', ['action'=>'approved','rows'=>[$heldPreview]]);
    $admin($book, $preview, 409);
    $log = $temp.'/bookings.jsonl';
    check(!is_file($log), 'Blocked and stale bookings never reach transport');
    file_put_contents($temp.'/scenario', 'rejected');
    $admin($book, $id, 422);
    file_put_contents($temp.'/scenario', '');
    $shipment = $admin($book, $id)['shipment'];
    check($shipment['state'] === 'booked' && $shipment['consignmentId'] === '12345678'
        && $shipment['trackingCode'] === 'TRACK12345' && $shipment['deliveryStatus'] === 'in_review',
        'Booking receipt after a definite refusal');
    check($other($book, $id)['shipment'] === $shipment, 'Repeat request from another session returns the same booking');
    $calls = file($log, FILE_IGNORE_NEW_LINES);
    check(count($calls) === 2 && $calls[0] === $calls[1], 'One outbound request per attempt and no duplicate');
    $payload = json_decode($calls[1], true, 32, JSON_THROW_ON_ERROR);
    check($payload['invoice'] === $receipt['id'] && $payload['recipient_phone'] === '01700000000'
        && $payload['recipient_name'] === 'Test Customer' && $payload['recipient_address'] === 'Test address'
        && $payload['cod_amount'] === $receipt['total'], 'Stored recipient and exact total including delivery fee');
    $listed = $other('/api/orders');
    $admin('/api/admin/review',['action'=>'processing','rows'=>[
        ['id'=>$receipt['id'],'status'=>'confirmed','version'=>$listed['orders'][0]['version']]
    ]],409);
    $tracked = $admin('/api/orders', ['carrier'=>'steadfast','q'=>strtolower($shipment['trackingCode'])]);
    check($tracked['total']===1 && $tracked['orders'][0]['id']===$receipt['id']
        && $tracked['carrierCounts']['unassigned']===0, 'Tracking search and carrier lookup');
    check($listed['steadfastConfigured'] && $listed['orders'][0]['shipment'] === $shipment
        && $listed['orders'][0]['status'] === 'confirmed', 'Steadfast in_review corresponds to confirmed');
    check($admin($status, $id)['shipment']['deliveryStatus'] === 'pending'
        && $other('/api/orders')['orders'][0]['shipment']['deliveryStatus'] === 'pending', 'Courier status persisted');

    // Clone the fixture order to exercise uncertain outcomes independently.
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $clone = $db->prepare("INSERT INTO orders (id, requestId, fingerprint, createdAt, status, slug, product,
        variant, size, quantity, unitPrice, zone, fee, total, name, phone, address)
        SELECT ?, ?, fingerprint, createdAt, 'new', slug, product, variant, size, quantity, unitPrice, zone, fee,
        total, name, phone, address FROM orders WHERE id = ?");
    foreach (['timeout', 'mismatch', 'duplicate'] as $index => $scenario) {
        $invoice = 'MH-'.strtoupper(bin2hex(random_bytes(6)));
        $clone->execute([$invoice, bin2hex(random_bytes(16)), $receipt['id']]);
        file_put_contents($temp.'/scenario', $scenario);
        $admin($book, ['id'=>$invoice,'version'=>0,'status'=>'new'], 502);
        $uncertain = $other('/api/orders', ['q'=>$invoice])['orders'][0];
        check($uncertain['shipment']['state'] === 'unknown' && $uncertain['status'] === 'new', "Unresolved $scenario");
        $other($book, ['id'=>$invoice], 409);
        if ($index === 0) {
            file_put_contents($temp.'/scenario', 'missing');
            $admin($status, ['id'=>$invoice], 409);
            check($other('/api/orders', ['q'=>$invoice])['orders'][0]['shipment']['state'] === 'unknown',
                'Unrecognized status cannot confirm a booking');
            file_put_contents($temp.'/scenario', '');
        }
        $found = $admin($status, ['id'=>$invoice])['shipment'];
        check($found['state'] === 'booked' && $found['deliveryStatus'] === 'pending'
            && count(file($log)) === $index + 3, "Reconcile $scenario by invoice without resending");
    }
    $sealed = $db->query('SELECT credentials FROM steadfast_account')->fetchColumn();
    check(is_string($sealed) && !str_contains($sealed, $keys['secretKey']), 'Credential storage is sealed');
    $guest('/storage/steadfast.key', null, 404);
    check(!$admin($route, ['action'=>'disconnect'])['configured'], 'Disconnect merchant');
    $history = $other('/api/orders', ['q'=>$receipt['id']]);
    check(!$history['steadfastConfigured'] && $history['orders'][0]['shipment']['trackingCode'] === 'TRACK12345',
        'Tracking history survives a disconnect');
    $admin($book, $id, 409);
    check($admin($route, $keys)['configured'], 'Reconnect merchant');
    check($admin($book, $id)['shipment']['consignmentId'] === '12345678' && count(file($log)) === 5,
        'Reconnect does not release old bookings');
    check($admin('/api/orders', ['q'=>$receipt['id']])['orders'][0]['status'] === 'shipped', 'Pending status maps to shipped');
    check($guest('/api/site') === $public && $admin('/api/admin/site') === $private,
        'No courier secrets or revision changes in public or admin content');
}

function exerciseSummary(Closure $guest, Closure $admin, string $temp): void
{
    $path = '/api/steadfast/summary';
    $guest($path, null, 401);
    $admin($path, [], 405);
    $admin($path.'?state=invalid', null, 422);
    $admin($path.'?state=in_review&page=0', null, 422);
    $admin($path.'?state[]=cod_processing', null, 422);
    $admin($path.'?url=test', null, 422);
    $summary = $admin($path)['states'];
    check(count($summary) === 4 && $summary['in_review']['amount'] === 10450.5
        && $summary['delivery_processing']['count'] === 20 && $summary['return_requests']['amount'] === null,
        'Account figures are separate from local order counts and preserve decimal COD');
    $details = $admin($path.'?state=delivery_processing&page=2');
    check(!$details['hasNext'] && $details['items'][0]['invoice'] === 'DEMO-2'
        && !str_contains(json_encode($details), 'sensitive'), 'Page number and parcel privacy');
    check($admin($path.'?state=return_requests')['items'] === [], 'Empty state');
    try {
        file_put_contents($temp.'/scenario', 'incomplete');
        check($admin($path)['states'] === ['in_review'=>['count'=>0,'amount'=>null]], 'Missing is not zero');
        file_put_contents($temp.'/scenario', 'invalid');
        $admin($path, null, 502);
        file_put_contents($temp.'/scenario', 'quota');
        check(!str_contains(json_encode($admin($path, null, 429)), 'sensitive'), 'Provider errors are private');
    } finally {
        file_put_contents($temp.'/scenario', '');
    }
}

function exerciseFraud(Closure $guest, Closure $admin, string $temp): void
{
    $route = '/api/steadfast/fraud';
    $phone = ['phone'=>'০১৭০০০০০০০০'];
    $guest($route, $phone, 401);
    $admin($route, $phone, 403, false);
    $admin($route, ['phone'=>'123'], 422);
    $admin($route, ['phone'=>'01700000000','url'=>'disabled'], 422);
    $result = $admin($route, $phone);
    $report = $result['report'];
    check(!$result['cached'] && $report['scoringDisabled'] === true && $report['score'] === null
        && $report['delivery_ratio'] === 75 && $report['cancelled_count'] === null
        && $report['total_reports'] === 0 && !isset($report['phone']), 'No invented score or exposed upstream data');
    $repeat = $admin($route, ['phone'=>'01700000000']);
    check($repeat['cached'] && $repeat['report'] === $report
        && count(file($temp.'/fraud-calls')) === 1, 'Cache a report by normalized number for this session');
    $admin($route, ['phone'=>'01700000001'], 429);
    $admin($route, ['phone'=>'01700000002'], 502);
    $scored = $admin($route, ['phone'=>'01700000003'])['report'];
    check($scored['score'] === 78 && $scored['level'] === 'medium' && $scored['total_reports'] === 1,
        'Display actual score if scoring is enabled');
}

function exerciseRateFilters(Closure $guest, Closure $admin, string $temp): void
{
    $guest('/api/orders',['risk'=>'failed'],401);
    foreach ([['risk'=>'bad'], ['risk'=>['below']], ['advance'=>'unknown'], ['riskThreshold'=>0],
        ['riskThreshold'=>'60'], ['riskThreshold'=>101]] as $bad) $admin('/api/orders',$bad,422);
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $scope = $db->query('SELECT credentials FROM steadfast_account WHERE id=1')->fetchColumn();
    check((bool)$scope,'Fixture owner has a connected account');
    $calls = count(file($temp.'/fraud-calls'));
    $create = $db->prepare("INSERT INTO orders (id,requestId,fingerprint,createdAt,slug,product,variant,
        size,quantity,unitPrice,zone,fee,total,name,phone,address)
        VALUES(?,?,?,?,'item','Test','single','',1,900,'outside',100,1000,'Rate fixture',?,'Test address')");
    $save = $db->prepare('INSERT INTO web_fraud_rates (lookupKey,checkedAt,state,ratio) VALUES(?,?,?,?)');
    $states = [['ready',0],['ready',69.99],['ready',70],['ready',100],['empty',null],
        ['failed',null],['pending',null],['unknown',null],[null,null]];
    for ($i=0;$i<30;$i++) {
        $phone = '01790000'.str_pad((string)$i,3,'0',STR_PAD_LEFT);
        $id = 'rate-test-'.$i;
        $create->execute([$id,$id,$id,gmdate('c'),$phone]);
        [$state,$ratio] = $states[$i] ?? ['ready',40];
        if ($state) $save->execute([hash('sha256',$scope.':'.$phone),time(),$state,$ratio]);
    }
    $base = ['origin'=>'web','q'=>'rate-test-','pageSize'=>20,'stage'=>'processing'];
    foreach (['below'=>23,'above'=>2,'unchecked'=>1,'empty'=>1,'failed'=>1,'pending'=>1,'unknown'=>1] as $risk=>$n) {
        $data = $admin('/api/orders',$base+['risk'=>$risk]);
        check($data['total']===$n && $data['stageCounts']['processing']===$n && $data['statusCounts']['new']===$n,
            'Threshold, status and review counts agree for '.$risk);
    }
    $second = $admin('/api/orders',$base+['page'=>2,'risk'=>'below']);
    check(count($second['orders'])===3 && array_column($second['orders'],'deliveryRatio')===[40,69.99,0],
        'Filter before paging, preserve zero');
    check($admin('/api/orders',$base+['risk'=>'above','riskThreshold'=>71,'advance'=>'none'])['total']===1,
        'Custom threshold with payment filter');
    check($calls===count(file($temp.'/fraud-calls')), 'Filtering never calls a provider');
    $paid = $admin('/api/orders',['advance'=>'partial','origin'=>'web']);
    check($paid['total']>0 && $paid['orders'][0]['webAdvance']['amount']>0
        && $paid['orders'][0]['due']>0, 'Web partial payments');
    check($admin('/api/orders',['advance'=>'with','origin'=>'manual'])['total']>0,'Manual paid order filter');
    $all = $admin('/api/orders')['total'];
    check($all===$admin('/api/orders',['advance'=>'none'])['total']+$admin('/api/orders',['advance'=>'with'])['total'],
        'Payments count active revisions once');
    $admin('/api/admin/fraud',['phone'=>'01790000008']);
    check($admin('/api/orders',$base+['risk'=>'unchecked'])['total']===0 &&
        $admin('/api/orders',$base+['risk'=>'above'])['total']===3, 'Fresh session-only rate participates');
}

function exercise(string $base, string $temp): void
{
    $guest = client($base);
    $admin = client($base);
    $other = client($base);
    check(str_contains($guest('/'), 'https://maherabd.com/'), 'Home canonical URL');
    check(str_contains($guest('/muslima-set'), 'https://maherabd.com/muslima-set'), 'Product URL');
    $robots = $guest('/robots.txt');
    check(str_contains($robots, 'Sitemap: https://maherabd.com/sitemap.xml')
        && str_contains($robots, 'Disallow: /api/'), 'Crawler discovery uses the configured host');
    $catalog = $guest('/api/site')['site'];
    $map = $guest('/sitemap.xml');
    $home = $guest('/');
    check(substr_count($map, '<loc>') === 1 + count($catalog['products'])
        && str_contains($map, '<loc>https://maherabd.com/</loc>')
        && !str_contains($map, '/order/track') && !str_contains($map, '/admin'), 'Public storefront URLs only');
    foreach ($catalog['products'] as $entry) {
        check(str_contains($map, '<loc>https://maherabd.com/'.$entry['slug'].'</loc>')
            && str_contains($home, 'href="/'.$entry['slug'].'"'), 'Published product discovery');
    }
    foreach ($catalog['reviews'] as $url) {
        check((bool)preg_match('~^/assets/review-10[1-7]\.jpg$~D', $url)
            && getimagesizefromstring($guest($url))[2] === IMAGETYPE_JPEG, 'Bundled demo gallery');
    }
    $schema = static function (string $html): array {
        check(preg_match('~<script type="application/ld\+json">(.*?)</script>~s', $html, $match) === 1,
            'Server-rendered JSON-LD');
        return json_decode($match[1], true, 32, JSON_THROW_ON_ERROR)['@graph'][1];
    };
    $web = $schema($home);
    check($web['@type'] === 'WebSite' && $web['creator']['name'] === 'rayhanbiswas'
        && $web['creator']['url'] === 'https://github.com/rayhanbiswasbd', 'Storefront owner and profile');
    foreach (['/muslima-set/?ref=guide'=>'/muslima-set?ref=guide', '/index.html'=>'/', '/index.php'=>'/'] as $alias=>$destination) {
        $request = curl_init($base.$alias);
        curl_setopt_array($request, [CURLOPT_RETURNTRANSFER=>true, CURLOPT_NOBODY=>true, CURLOPT_PROXY=>'',
            CURLOPT_TIMEOUT=>10, CURLOPT_FOLLOWLOCATION=>false]);
        check(curl_exec($request)!==false && curl_getinfo($request, CURLINFO_RESPONSE_CODE)===301
            && curl_getinfo($request, CURLINFO_REDIRECT_URL)===$base.$destination, 'Canonical redirect '.$alias);
    }
    $detail = $schema($guest('/muslima-set'));
    $item = array_column($catalog['products'], null, 'slug')['muslima-set'];
    check($detail['@type'] === 'Product' && $detail['url'] === 'https://maherabd.com/muslima-set'
        && $detail['offers'][0]['priceCurrency'] === 'BDT'
        && array_column($detail['offers'], 'price') === array_column($item['variants'], 'price'),
        'All and only real package prices on the canonical product');
    $adminShell = $guest('/admin');
    foreach (['/admin/', '/admin.html', '/admin/orders/', '/admin/new-order', '/admin/web-orders', '/admin/orders', '/admin/all-orders',
        '/admin/sales', '/admin/customers', '/admin/notifications', '/admin/coupons','/admin/returns',
        '/admin/stock', '/admin/purchases', '/admin/expenses', '/admin/profit', '/admin/payments',
        '/admin/products', '/admin/steadfast', '/admin/fraud-check', '/admin/facebook-ads', '/admin/meta-pixel', '/admin/campaigns', '/admin/utm', '/admin/product-profit', '/admin/backups', '/admin/home', '/admin/product-page', '/admin/slides',
        '/admin/contact', '/admin/checkout', '/admin/site', '/admin/password'] as $adminUrl) {
        check($guest($adminUrl) === $adminShell, 'Shared admin shell at '.$adminUrl);
    }
    check(str_contains($adminShell,'/admin.webmanifest') && !str_contains($guest('/'),'/admin.webmanifest'), 'Dashboard-only application');
    foreach (['/business.css','/business.js','/insights.js','/insights.css','/alerts.js','/alerts.css',
        '/owner-login.css','/assets/owner-wall.webp',
        '/client-filter.js','/client-filter.css','/shop-analysis.js','/shop-analysis.css',
        '/order-watch.js','/order-watch.css','/selected-summary.js','/selected-summary.css',
        '/order-tools.js','/order-tools.css','/invoice.js','/invoice.css',
        '/inventory.js','/inventory.css','/spending.js','/spending.css',
        '/packing.js','/packing.css','/restock.js','/restock.css','/csv.js',
        '/push.js','/customer-tools.js','/customer-tools.css','/reconciliation.js','/reconciliation.css',
        '/facebook-ads.js','/facebook-ads.css','/meta-pixel.js','/meta-pixel.css',
        '/campaigns.js','/campaigns.css','/utm.js','/utm.css','/product-profit.js','/product-profit.css','/backups.js','/backups.css',
        '/fraud.js','/fraud.css','/advance.js','/advance.css','/returns.js','/returns.css','/coupons.js','/coupons.css','/tracking.js','/tracking.css',
        '/stickers.js','/stickers.css','/install.js','/admin-sw.js','/admin.webmanifest'] as $asset) {
        check($guest($asset) === file_get_contents(dirname(__DIR__).'/public'.$asset), 'Served admin asset '.$asset);
    }
    $manifest = json_decode($guest('/admin.webmanifest'), true, flags: JSON_THROW_ON_ERROR);
    check($manifest['start_url'] === '/admin' && $manifest['scope'] === '/admin'
        && $manifest['display'] === 'standalone', 'Admin install target');
    foreach ([192,512] as $size) {
        $icon = '/assets/admin-'.$size.'.png';
        $image = getimagesizefromstring($guest($icon));
        check(in_array($icon, array_column($manifest['icons'],'src'), true) && $image && $image[0] === $size
            && $image[1] === $size && $image[2] === IMAGETYPE_PNG, 'Install icon '.$size);
    }
    $guest('/admin/unknown', null, 404);
    $guest('/admin/orders/extra', null, 404);
    $catalogPhotos = array_filter(glob(dirname(__DIR__).'/public/assets/*.jpg'),
        static fn($path) => !str_starts_with(basename($path), 'review-'));
    check(count($catalogPhotos) === 33, 'Expected bundled photo inventory');
    foreach ($catalogPhotos as $photo) {
        $bytes = $guest('/assets/'.basename($photo).'?v=mahera-1');
        $dimensions = getimagesizefromstring($bytes);
        check($bytes === file_get_contents($photo) && $dimensions && $dimensions[2] === IMAGETYPE_JPEG
            && $dimensions[0] >= 590 && $dimensions[1] >= 890, 'Invalid catalog photo '.basename($photo));
    }
    $guest('/api/dashboard', null, 401);
    $guest('/api/orders', null, 401);
    $guest('/api/admin/review', [], 401);
    $guest('/api/admin/site', null, 401);
    $guest('/api/setup', [], 403); // Missing CSRF.
    $session = $admin('/api/session');
    check($session['setupRequired'] && !$session['authenticated'], 'Fresh installation');
    foreach (['/storage/mahera.sqlite', '/storage/setup-key.txt', '/app/seed.json', '/app/api.php', '/.git/config'] as $path) {
        $guest($path, null, 404);
    }
    $key = file_get_contents($temp . '/setup-key.txt');
    $password = bin2hex(random_bytes(16));
    $admin('/api/setup', ['key' => 'bad', 'password' => $password], 403);
    $identity = ['username'=>'Owner.Shop', 'email'=>'owner@example.test'];
    $setup = compact('key', 'password') + $identity;
    $admin('/api/setup', compact('key', 'password'), 422);
    $admin('/api/setup', ['username'=>'ab'] + $setup, 422);
    $admin('/api/setup', ['email'=>'invalid'] + $setup, 422);
    $created = $admin('/api/setup', $setup);
    check($created['authenticated'] && $created['csrf'] !== $session['csrf'] && !is_file($temp . '/setup-key.txt'), 'One-time setup');
    check($created['owner']==$identity && $admin('/api/session')['owner']==$identity, 'Owner profile after setup and reload');
    check(!array_key_exists('owner',$other('/api/session')) && !str_contains(json_encode($guest('/api/site')),$identity['email']),
        'The guest session and storefront do not reveal the owner identity');
    $other('/api/setup', $setup, 409);
    $other('/api/login', compact('password'), 401);
    $other('/api/login', ['username'=>'  ', 'password'=>$password], 401);
    $unknown = $other('/api/login', ['username'=>'admin', 'password'=>$password], 401);
    $wrong = $other('/api/login', ['username'=>$identity['username'], 'password'=>bin2hex(random_bytes(16))], 401);
    check(!empty($unknown['error']) && $unknown['error']===$wrong['error'] && !$other('/api/session')['authenticated'],
        'Invalid credentials use the same error and grant no access');
    $emailLogin = $other('/api/login', ['username'=>strtoupper($identity['email']), 'password'=>$password]);
    check($emailLogin['authenticated'] && $emailLogin['owner']==$identity, 'Email login accepts case differences');

    exerciseSlides($guest, $admin, $temp);
    exerciseOrderWatch($guest,$admin,$temp);
    exerciseDashboard($admin, $temp);
    exerciseWatchCalendar($admin,$temp);
    $catalog = $admin('/api/admin/site');
    $admin('/api/admin/site', ['site' => [], 'revision' => $catalog['revision']], 422);
    $duplicate = $catalog;
    $variant = $duplicate['site']['products'][0]['variants'][0];
    $variant['price']++;
    $duplicate['site']['products'][0]['variants'][] = $variant;
    $admin('/api/admin/site', $duplicate, 422);
    $duplicate['site']['products'][0]['variants'][array_key_last($duplicate['site']['products'][0]['variants'])]['name'] .= ' ';
    $admin('/api/admin/site', $duplicate, 422);
    check($admin('/api/admin/site') === $catalog, 'Ambiguous stock keys rejected without changing published catalog');
    $admin('/api/upload', ['image' => new CURLStringFile('invalid', 'photo.png', 'image/png')], 422);
    $image = dirname(__DIR__) . '/public' . $catalog['site']['hero']['image'];
    $upload = $admin('/api/upload', ['image' => new CURLFile($image, 'image/jpeg', 'hero.jpg')]);
    check($guest($upload['url']) === file_get_contents($image), 'Serve uploaded image');
    $catalog['site']['hero']['image'] = $upload['url'];
    $catalog['site']['outsideFee'] = 120;
    $saved = $admin('/api/admin/site', $catalog);
    $admin('/api/admin/site', $catalog, 409); // Stale revision.
    $public = $guest('/api/site');
    check($public === $saved && count($public['site']['products']) === 5, 'Published site');
    $index = array_search('muslima-set', array_column($saved['site']['products'], 'slug'), true);
    check($index !== false, 'Muslima in public catalog');
    $p = $saved['site']['products'][$index];
    $order = [
        'revision' => $saved['revision'], 'requestId' => bin2hex(random_bytes(16)),
        'slug' => $p['slug'], 'variant' => 0, 'size' => $p['sizes'][0], 'quantity' => 2,
        'name' => 'Test Customer', 'phone' => '০১৭০০০০০০০০', 'address' => 'Test address',
        'zone' => 'outside', 'total' => 2 * $p['variants'][0]['price'] + 120,
    ];
    $guest('/api/order', ['total' => 1] + $order, 409);
    $guest('/api/order', ['priceOverride'=>1, 'total'=>122] + $order, 409);
    foreach (['size' => '', 'quantity' => 0, 'zone' => 'unknown', 'phone' => 'invalid'] as $key => $value) {
        $guest('/api/order', [$key => $value] + $order, 422);
    }
    $receipt = $guest('/api/order', $order);
    check($receipt['total'] === $order['total'], 'Server calculated total');
    $saved['site']['products'][$index]['active'] = false;
    $hidden = $admin('/api/admin/site', $saved);
    $guest('/muslima-set', null, 404);
    $guest('/muslima-set/', null, 404);
    check(!str_contains($guest('/sitemap.xml'), '/muslima-set</loc>')
        && !str_contains($guest('/'), 'href="/muslima-set"'), 'Hidden product removed from discovery');
    check(!in_array($p['slug'], array_column($guest('/api/site')['site']['products'], 'slug'), true), 'Hidden product');
    $next = ['requestId' => bin2hex(random_bytes(16))] + $order;
    $guest('/api/order', $next, 409);
    $guest('/api/order', ['revision' => $hidden['revision']] + $next, 422);
    check($guest('/api/order', $order) === $receipt, 'Retry after revision change');
    $guest('/api/order', ['name' => 'Changed'] + $order, 409);
    $results = $admin('/api/orders', ['page'=>1, 'status'=>'new', 'q'=>'০১৭']);
    check($results['total'] === 1 && $results['orders'][0]['id'] === $receipt['id'], 'Single order with searchable Bengali phone');
    $admin('/api/status', ['id' => $receipt['id'], 'status' => 'invalid'], 422);
    $admin('/api/status', ['id' => $receipt['id'], 'status' => 'confirmed']);
    check($admin('/api/orders', ['status'=>'confirmed'])['total'] === 1, 'Order status');
    check($admin('/api/dashboard')['counts']['confirmed'] === 1, 'Dashboard reflects updated status');
    check($admin('/api/orders', ['status'=>'new'])['total'] === 0, 'Status filter');
    exerciseStandaloneFraud($guest, $admin, $temp);
    exerciseCourier($guest, $admin, $other, $temp, $receipt);
    exerciseSummary($guest, $admin, $temp);
    exerciseFraud($guest, $admin, $temp);
    exerciseMultiFraud($guest, $admin, $other, $temp);
    exerciseSync($guest, $admin, $temp, $base, $receipt);
    file_put_contents($temp.'/scenario', '');
    exerciseManual($guest, $admin, $temp);
    exerciseBusiness($guest, $admin, $temp);
    exerciseInsights($guest, $admin, $temp);
    exerciseAlerts($guest, $admin, $temp);
    exerciseOwnerOnly($guest, $admin, $base, $temp, $password);
    exerciseCoupons($guest,$admin,$temp);
    exerciseReturns($guest,$admin,$temp);
    exerciseTracking($guest,$temp);
    exerciseWebFraud($guest,$admin,$other,$temp);
    exerciseWebAdvance($guest,$admin,$temp);
    exerciseRateFilters($guest,$admin,$temp);
    exerciseCustomerTools($guest,$admin,$temp);
    exerciseShopAnalysis($guest,$admin,$temp);
    exerciseReconciliation($guest,$admin,$temp);
    exerciseOrderHistory($guest,$admin,$temp);
    exerciseInventory($guest,$admin,$temp);
    exerciseManualPrices($guest,$admin);
    exerciseFacebookAds($guest,$admin,$temp);
    exerciseMetaPixel($guest,$admin,$temp);
    exerciseProductProfit($guest,$admin,$temp);
    exerciseUtm($guest,$admin,$temp);
    exerciseCampaigns($guest,$admin,$temp);
    exerciseAdsLogin($guest,$admin,$base,$temp);
    exerciseStockControl($guest,$admin,$temp);
    exercisePartial($guest,$admin,$temp);
    exerciseReturnAnalytics($guest,$admin,$temp);
    exercisePush($guest,$admin,$other,$temp,$password);
    exerciseTelegram($guest,$admin,$temp);
    $hidden['site']['showReviews'] = $hidden['site']['showHero'] = false;
    $hidden['site']['showContact'] = $hidden['site']['showFloating'] = false;
    $admin('/api/admin/site', $hidden);
    $published = $guest('/api/site')['site'];
    check(!$published['reviews'] && !$published['hero'] && !$published['phone'], 'Hidden media and contact redacted');
    check(!str_contains($guest('/'), 'review-101.jpg'), 'Disabled reviews absent from page');
    exerciseBackups($guest,$admin,$temp,$password);
    $nextPassword = bin2hex(random_bytes(16));
    $changedOwner = $admin('/api/password', ['current'=>$password, 'password'=>$nextPassword]);
    check($changedOwner['owner']==$identity, 'Password-only change preserves both login identifiers');
    $other('/api/orders', null, 401);
    check($admin('/api/admin/push',['action'=>'status'])['count']===0,'Password change revokes every push device');
    $admin('/api/orders');
    $admin('/api/logout', []);
    $admin('/api/dashboard', null, 401);
    $admin('/api/orders', null, 401);
    exerciseOwnerUpgrade($admin,$other,$temp,$nextPassword,$identity);
    // A valid username with the previous password must still be rate limited.
    $invalid = ['username'=>$identity['username'],'password'=>$password];
    for ($i = 0; $i < 8; $i++) {
        $admin('/api/login', $invalid, 401);
    }
    $admin('/api/login', $invalid, 429);
}

require_once __DIR__.'/fraud.php';
require_once __DIR__.'/facebook_ads.php';
require_once __DIR__.'/meta_pixel.php';
require_once __DIR__.'/campaigns.php';
require_once __DIR__.'/ads_login.php';
require_once __DIR__.'/utm.php';
require_once __DIR__.'/product_profit.php';
require_once __DIR__.'/stock_control.php';
require_once __DIR__.'/partial.php';
require_once __DIR__.'/return_analytics.php';
require_once __DIR__.'/backups.php';
require_once __DIR__.'/order_watch.php';
require_once __DIR__.'/order_history.php';
require_once __DIR__.'/manual.php';
require_once __DIR__.'/sync.php';
require_once __DIR__.'/business.php';
require_once __DIR__.'/inventory.php';
require_once __DIR__.'/insights.php';
require_once __DIR__.'/shop_analysis.php';
require_once __DIR__.'/alerts.php';
require_once __DIR__.'/customer_tools.php';
require_once __DIR__.'/reconciliation.php';
require_once __DIR__.'/push.php';
require_once __DIR__.'/telegram.php';
require_once __DIR__.'/staff.php';
require_once __DIR__.'/coupons.php';
require_once __DIR__.'/returns.php';
require_once __DIR__.'/tracking.php';
$root = dirname(__DIR__);
foreach (['app/api.php', 'app/steadfast.php', 'app/validation.php', 'public/index.php', 'tests/check.php', 'tests/courier-router.php',
    'app/telegram.php','tests/telegram.php',
    'app/stock_control.php','tests/stock_control.php',
    'app/ads_login.php','app/ads_controls.php','app/ads_sync.php','tools/sync-ads.php',
    'tests/ads_controls.php','tests/ads_sync.php','tests/ads_login.php','tests/ads_graph_fixture.php',
    'app/partial.php','tests/partial.php',
    'app/return_analytics.php','tests/return_analytics.php',
    'app/campaigns.php','tests/campaigns.php','app/utm.php','tests/utm.php','app/product_profit.php','tests/product_profit.php','app/backups.php','tests/backups.php',
    'app/meta_pixel.php','tests/meta_pixel.php','app/facebook_ads.php','tests/facebook_ads.php','app/fraud.php','tests/fraud.php','app/push.php','tests/push.php',
    'app/customer_tools.php','tests/customer_tools.php','app/adjustment.php',
    'app/reconciliation.php','tests/reconciliation.php',
    'app/coupons.php','tests/coupons.php','app/returns.php','tests/returns.php','app/tracking.php','tests/tracking.php',
    'app/insights.php', 'tests/insights.php', 'tests/shop_analysis.php', 'app/alerts.php', 'tests/alerts.php', 'tests/staff.php',
    'app/business.php', 'tests/business.php', 'tests/inventory.php', 'app/order_history.php', 'tests/order_history.php',
    'app/order_watch.php', 'tests/order_watch.php',
    'app/manual.php', 'app/sync.php', 'tests/manual.php', 'tests/sync.php'] as $file) {
    $lint = proc_open([PHP_BINARY, '-l', $file], [1 => STDOUT, 2 => STDERR], $pipes, $root);
    check(is_resource($lint) && proc_close($lint) === 0, "PHP syntax failed for $file");
}
foreach (['tests/ads_sync.php','tests/ads_controls.php'] as $script) {
    $sample = proc_open([PHP_BINARY,$script], [1 => STDOUT, 2 => STDERR], $pipes, $root);
    check(is_resource($sample) && proc_close($sample) === 0, "Ads fixture failed for $script");
}
$socket = stream_socket_server('tcp://127.0.0.1:0');
check(is_resource($socket), 'Cannot allocate local port');
$address = stream_socket_get_name($socket, false);
fclose($socket);
$temp = sys_get_temp_dir() . '/mahera-check-' . bin2hex(random_bytes(12));
check(mkdir($temp, 0700), 'Cannot create isolated fixture directory');
$server = null;
$requests = 0;
try {
    $env = ['MAHERA_STORAGE' => $temp, 'MAHERA_UPLOADS' => $temp . '/images'] + getenv();
    unset($env['PHP_CLI_SERVER_WORKERS']);
    // Repeat the same receipt, retry and notification checks on a restricted PHP handler.
    $limits = [];
    if (in_array('--shared-host', $argv, true)) {
        $disabled = trim(ini_get('disable_functions').',ignore_user_abort,register_shutdown_function', ',');
        $limits = ['-d', 'disable_functions='.$disabled];
    }
    $server = proc_open([PHP_BINARY, ...$limits, '-d', 'upload_max_filesize=5M', '-d', 'post_max_size=8M',
        '-S', $address, '-t', 'public', 'tests/courier-router.php'],
        [1 => ['file', "$temp/stdout.log", 'w'], 2 => ['file', "$temp/stderr.log", 'w']], $pipes, $root, $env);
    check(is_resource($server), 'Cannot run local PHP server');
    for ($i = 0; $i < 80; $i++) {
        $probe = @stream_socket_client("tcp://$address", $errno, $error, 0.1);
        if ($probe) {
            fclose($probe);
            break;
        }
        usleep(50000);
    }
    check($probe && proc_get_status($server)['running'], 'Test server did not start');
    exercise("http://$address", $temp);
} finally {
    if (is_resource($server)) {
        proc_terminate($server);
        proc_close($server);
    }
    // Only remove files created inside this run's newly allocated fixture directories.
    foreach (["$temp/sessions", "$temp/images", $temp] as $dir) {
        if (is_dir($dir) && !is_link($dir)) {
            foreach (new FilesystemIterator($dir) as $file) {
                if ($file->isFile() && !$file->isLink()) {
                    check(unlink($file->getPathname()), 'Temporary file cleanup failed');
                }
            }
            check(rmdir($dir), 'Temporary directory cleanup failed');
        }
    }
}
echo "PASS: $requests local HTTP checks; disposable server and test data removed.\n";
