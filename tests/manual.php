<?php
declare(strict_types=1);

// Included by check.php, with the same temporary SQLite and simulated courier.
function exerciseManual(Closure $guest, Closure $admin, string $temp): void
{
    $create = '/api/admin/orders';
    $lookup = '/api/admin/customers';
    foreach ([$create, $lookup] as $path) {
        $guest($path, [], 401);
        $admin($path, [], 403, false);
        $admin($path, null, 405);
    }
    $admin($lookup, ['phone'=>'019'], 422);
    $phone = '01900000765';
    $history = static fn() => $admin($lookup, ['phone'=>$phone]);
    check($history() === ['total'=>0, 'delivered'=>0, 'cancelled'=>0, 'latest'=>null], 'No guessed customer');
    $catalog = $admin('/api/admin/site');
    $products = array_column($catalog['site']['products'], null, 'slug');
    $jaynah = $products['jaynah-set'];
    $tashfiya = $products['tashfiya-set'];
    $first = ['slug'=>$jaynah['slug'], 'variant'=>0, 'size'=>$jaynah['sizes'][0], 'quantity'=>2];
    $second = ['slug'=>$tashfiya['slug'], 'variant'=>1, 'size'=>'', 'quantity'=>1];
    $subtotal = 2 * $jaynah['variants'][0]['price'] + $tashfiya['variants'][1]['price'];
    $body = [
        'requestId'=>bin2hex(random_bytes(16)), 'revision'=>$catalog['revision'], 'mode'=>'approved',
        'name'=>'Manual customer', 'phone'=>'০১৯০০০০০৭৬৫', 'address'=>'Test address, Dhaka', 'zone'=>'inside',
        'items'=>[$first, $second], 'fee'=>70, 'discount'=>150, 'advance'=>600,
        'email'=>'test@example.org', 'note'=>'Call on arrival', 'source'=>'Phone', 'payment'=>'bKash',
        'branch'=>'Main', 'transactionId'=>'fixture-001',
    ];
    $admin($create, ['revision'=>$body['revision'] - 1] + $body, 409);
    foreach ([
        ['requestId'=>''], ['mode'=>'invalid'], ['phone'=>'0134'], ['address'=>'bad'], ['zone'=>'unknown'],
        ['fee'=>10001], ['discount'=>-1], ['discount'=>$subtotal + 1], ['advance'=>$subtotal],
        ['advance'=>1.5], ['email'=>'invalid'], ['note'=>str_repeat('ন', 481)],
        ['due'=>1], ['total'=>0], ['items'=>[]], ['items'=>[$first, $first]], ['items'=>[['unitPrice'=>1] + $first]],
        ['items'=>[['quantity'=>21] + $first]], ['items'=>[['size'=>''] + $first]],
        ['items'=>[['size'=>'bad'] + $second]], ['items'=>[['variant'=>99] + $first]],
        ['items'=>[['slug'=>'missing'] + $first]], ['items'=>[['slug'=>'muslima-set'] + $first]],
    ] as $bad) {
        $admin($create, $bad + $body, 422);
    }
    check($history()['total'] === 0, 'Failed orders are never persisted');
    $receipt = $admin($create, $body);
    check($receipt['total'] === $subtotal + 70 - 150 && $receipt['due'] === $receipt['total'] - 600,
        'Order value is distinct from remaining COD');
    check($admin($create, $body) === $receipt && $history()['total'] === 1, 'Repeat manual request is idempotent');
    $admin($create, ['advance'=>0] + $body, 409);
    $admin($create, ['requestId'=>bin2hex(random_bytes(16)), 'transactionId'=>'FIXTURE-০০১'] + $body, 409);
    check($history()['total']===1, 'One paid manual receipt per normalized transaction ID');
    $order = $admin('/api/orders', ['q'=>$receipt['id']])['orders'][0];
    check($admin('/api/orders', ['origin'=>'web','q'=>$receipt['id']])['total']===0
        && $admin('/api/orders', ['origin'=>'manual','q'=>$receipt['id']])['total']===1,
        'Separate web and staff orders by snapshot presence');
    $details = $order['manual'];
    check($order['status'] === 'confirmed' && $order['phone'] === $phone && $order['total'] === $receipt['total']
        && $order['fee'] === 70 && $details['mode'] === 'approved' && $details['due'] === $receipt['due']
        && count($details['items']) === 2 && $details['items'][0]['quantity'] === 2
        && $details['items'][0]['size'] === $first['size'] && $details['items'][1]['variant'] === $tashfiya['variants'][1]['name']
        && $details['items'][1]['unitPrice'] === $tashfiya['variants'][1]['price'], 'Multi-product snapshot');
    foreach (['email','note','source','payment','branch','transactionId','advance','discount'] as $key) {
        check($details[$key] === $body[$key], "Manual order $key persisted");
    }

    file_put_contents($temp.'/scenario', '');
    $admin('/api/admin/review',['action'=>'on_hold','rows'=>[
        ['id'=>$receipt['id'],'status'=>'confirmed','version'=>$order['version']]
    ]],409);
    check($admin('/api/orders',['fulfillment'=>true,'q'=>$receipt['id']])['total']===1,
        'Manual approved order remains in fulfillment');
    $admin('/api/status', ['id'=>$receipt['id'],'status'=>'rts']);
    $admin('/api/steadfast/book', ['id'=>$receipt['id']]);
    check($admin('/api/orders', ['q'=>$receipt['id']])['orders'][0]['status']==='rts',
        'Ready-to-ship order can be booked and is not downgraded by review');
    $log = file($temp.'/bookings.jsonl', FILE_IGNORE_NEW_LINES);
    $entry = json_decode(end($log), true, 16, JSON_THROW_ON_ERROR);
    check($entry['invoice'] === $receipt['id'] && $entry['cod_amount'] === $receipt['due']
        && $entry['note'] === $body['note'] && !str_contains(end($log), $body['transactionId']),
        'Steadfast receives remaining COD and shipping note, never the transaction reference');

    $simple = array_diff_key($body, array_flip(['email','note','source','payment','branch','transactionId']));
    foreach (['manual'=>'new', 'preorder'=>'preorder'] as $mode=>$status) {
        $payload = ['requestId'=>bin2hex(random_bytes(16)), 'mode'=>$mode, 'name'=>'Latest customer',
            'discount'=>0, 'advance'=>$subtotal + $body['fee']] + $simple;
        $saved = $admin($create, $payload);
        $listed = $admin('/api/orders', ['q'=>$saved['id'], 'status'=>$status]);
        check($saved['due'] === 0 && $listed['total'] === 1 && $listed['orders'][0]['manual']['mode'] === $mode,
            "Fully prepaid $mode");
        $admin('/api/status', ['id'=>$saved['id'], 'status'=>$mode === 'manual' ? 'delivered' : 'cancelled']);
    }
    check($admin($lookup, ['phone'=>$body['phone']]) === [
        'total'=>3, 'delivered'=>1, 'cancelled'=>1, 'latest'=>['name'=>'Latest customer', 'address'=>$body['address']],
    ], 'Exact customer history and latest address');
    check($admin('/api/admin/site') === $catalog && !str_contains($guest('/'), $body['transactionId']),
        'Manual entries stay out of shop settings and public content');
}

function exerciseManualPrices(Closure $guest, Closure $admin): void
{
    $route = '/api/admin/orders';
    $catalog = $admin('/api/admin/site');
    $active = array_values(array_filter($catalog['site']['products'],fn($p)=>$p['active']));
    $item = static fn($p,$n)=>['slug'=>$p['slug'],'variant'=>0,'quantity'=>$n,
        'size'=>$p['variants'][0]['needsSize'] ? $p['sizes'][0] : ''];
    $a = $item($active[0],2);
    $b = $item($active[1],1);
    $lower = $active[0]['variants'][0]['price']-70;
    $higher = $active[1]['variants'][0]['price']+90;
    $subtotal = 2*$lower+$higher;
    $body = ['requestId'=>bin2hex(random_bytes(16)), 'revision'=>$catalog['revision'], 'mode'=>'manual',
        'name'=>'Price test','phone'=>'01700000894','address'=>'Test address','zone'=>'inside',
        'fee'=>60,'discount'=>100,'advance'=>300,
        'items'=>[$a+['priceOverride'=>$lower], $b+['priceOverride'=>$higher]]];
    $guest($route,$body,401);
    $admin($route,$body,403,false);
    foreach ([null,0,-1,1.5,true,'1500',[],1000001] as $invalid) {
        $admin($route,['items'=>[$a+['priceOverride'=>$invalid]]] + $body,422);
    }
    $admin($route,['items'=>[$a+['priceOverride'=>500,'unitPrice'=>1]]] + $body,422);
    $admin($route,['items'=>[$a,$a+['priceOverride'=>500]]] + $body,422);
    $admin($route,['revision'=>$catalog['revision']-1] + $body,409);
    $admin($route,['discount'=>$subtotal+1,'advance'=>0] + $body,422);
    $admin($route,['advance'=>$subtotal-100+60+1] + $body,422);
    $receipt = $admin($route,$body);
    check($receipt['total']===$subtotal-100+60 && $receipt['due']===$receipt['total']-300,
        'Manual price adjustments apply before order discount, shipping and advance');
    check($admin($route,$body)===$receipt,'Same price and request ID replay the receipt');
    $body['items'][0]['priceOverride']++;
    $admin($route,$body,409);
    $saved = $admin('/api/orders',['q'=>$receipt['id']])['orders'][0];
    check($saved['unitPrice']===$lower && $saved['due']===$receipt['due']
        && array_column($saved['manual']['items'],'unitPrice')===[$lower,$higher]
        && $saved['manual']['discount']===100 && $saved['total']===$receipt['total'],
        'Effective prices are saved in both manual and first-item snapshots');
    check($admin('/api/admin/site')===$catalog,'Per-order prices do not change the catalog');
}

// Isolated owner checks. The loopback router fakes all courier traffic.
function exerciseWebAdvance(Closure $guest, Closure $admin, string $temp): void
{
    $path = '/api/admin/advance';
    $guest($path,[],401);
    $admin($path,[],403,false);
    $admin($path,null,405);
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $catalog = $guest('/api/site');
    $product = $catalog['site']['products'][0];
    $variant = $product['variants'][0];
    $cart = ['requestId'=>bin2hex(random_bytes(16)), 'revision'=>$catalog['revision'],
        'slug'=>$product['slug'], 'variant'=>0, 'size'=>$variant['needsSize'] ? $product['sizes'][0] : '',
        'quantity'=>1, 'zone'=>'outside', 'total'=>$variant['price']+$catalog['site']['outsideFee'],
        'name'=>'Advance fixture', 'address'=>'Fixture address', 'phone'=>'01700000889'];
    $receipt = $guest('/api/order',$cart);
    $other = $guest('/api/order',['requestId'=>bin2hex(random_bytes(16))]+$cart);
    $id = $receipt['id'];
    $total = $receipt['total'];
    $read = static fn() => $admin('/api/orders',['origin'=>'web','q'=>$id])['orders'][0];
    $initial = $read();
    check($initial['advanceEditable'] && $initial['webAdvance']===null && $initial['due']===$total
        && $initial['advanceVersion']===0, 'Web COD before payment');
    $payment = ['id'=>$id,'version'=>0,'verified'=>true,'amount'=>100,'method'=>'bkash','transactionId'=>'web-০০১'];
    foreach ([['amount'=>0], ['amount'=>100.5], ['amount'=>$total+1], ['method'=>'other'], ['verified'=>false],
        ['transactionId'=>''], ['transactionId'=>'bad trx'], ['version'=>-1], ['due'=>5]] as $invalid) {
        $admin($path,$invalid+$payment,422);
    }
    $admin($path,['id'=>'unknown']+$payment,404);
    $admin($path,['transactionId'=>'FIXTURE-001']+$payment,409);
    $manual = $admin('/api/orders',['origin'=>'manual'])['orders'][0];
    check(!$manual['advanceEditable'], 'Manual receipt remains immutable');
    $admin($path,['id'=>$manual['id']]+$payment,409);
    $mark = static fn(int $version,int $status=200) => $admin('/api/admin/review',[
        'action'=>'printed','rows'=>[['id'=>$id,'status'=>'new','version'=>$version]]
    ],$status);
    $saved = $admin($path,$payment);
    $order = $read();
    check($admin($path,$payment)===$saved && $saved['webAdvance']===$order['webAdvance']
        && $order['webAdvance']['transactionId']==='WEB-001' && $order['advanceVersion']===1
        && $order['due']===$total-100 && $order['total']===$total && $order['manual']===null
        && !$order['printed'] && $order['status']==='new' && $order['stage']===$initial['stage']
        && $order['version']===$initial['version']+1, 'First payment invalidates stale print version without changing stage');
    $mark($initial['version'],409);
    $mark($order['version']);
    check((bool)$read()['printed'], 'Current receipt can be marked printed');
    $admin($path,['amount'=>110]+$payment,409);
    $admin($path,['id'=>$other['id'],'transactionId'=>'WEB-001']+$payment,409);
    $corrected = $admin($path,['version'=>1,'method'=>'nagad','amount'=>$total]+$payment);
    check($corrected['due']===0 && $corrected['webAdvance']['method']==='nagad'
        && !$read()['printed'],'Full payment replaces earlier amount and clears previous print flag');
    $void = ['id'=>$id,'version'=>2,'action'=>'void'];
    $cleared = $admin($path,$void);
    check($admin($path,$void)===$cleared && $cleared['advanceVersion']===3 && $cleared['webAdvance']===null
        && $cleared['due']===$total, 'Void preserves version and restores COD exactly once');
    $admin($path,$payment,409);
    $admin($path,['version'=>3]+$payment);
    $history = $db->prepare('SELECT COUNT(*),SUM(isCurrent) FROM web_advances WHERE orderId=?');
    $history->execute([$id]);
    check($history->fetch(PDO::FETCH_NUM)===[4,1], 'Private history and single current revision');
    $history->closeCursor();
    $tracked = $guest('/api/track',['id'=>$id,'phone'=>$cart['phone']]);
    check($guest('/api/order',$cart)===$receipt && $tracked['total']===$total
        && !array_key_exists('webAdvance',$tracked) && !array_key_exists('due',$tracked) && !str_contains(json_encode($tracked),'WEB-001'),
        'Private advance never changes checkout retry or tracking');
    $report = '/api/admin/business';
    $before = $admin($report);
    $admin('/api/steadfast/book',['id'=>$id]);
    $log = file($temp.'/bookings.jsonl',FILE_IGNORE_NEW_LINES);
    $payload = json_decode(end($log),true,16,JSON_THROW_ON_ERROR);
    check($payload['invoice']===$id && $payload['cod_amount']===$total-100 && !str_contains(end($log),'WEB-001')
        && !$read()['advanceEditable'], 'Courier receives net COD only and freezes payment');
    $admin($path,['version'=>4]+$void,409);
    $admin('/api/status',['id'=>$id,'status'=>'delivered']);
    $after = $admin($report);
    $balance = array_column($after['orders'],null,'id')[$id];
    check($balance['cod']===$total-100 && $balance['due']===$total-100
        && $after['summary']['revenue']===$before['summary']['revenue']+$total
        && !str_contains(json_encode($after),'WEB-001'), 'Full revenue and reduced courier receivable');
    $entry = ['date'=>$after['today'],'kind'=>'payment','orderId'=>$id,'reference'=>'Courier fixture','fee'=>0];
    $admin($report,['requestId'=>bin2hex(random_bytes(16)),'amount'=>$total]+$entry,409);
    $admin($report,['requestId'=>bin2hex(random_bytes(16)),'amount'=>$total-100]+$entry);
    check(array_column($admin($report)['orders'],null,'id')[$id]['due']===0,'Remaining COD settles once');
    $admin('/api/status',['id'=>$other['id'],'status'=>'cancelled']);
    $admin($path,['id'=>$other['id'],'transactionId'=>'CANCELLED123']+$payment,409);
}
