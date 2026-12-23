<?php
declare(strict_types=1);

// Last order fixture in check.php. All requests use its private SQLite store and fake courier.
function exerciseBusiness(Closure $guest, Closure $admin, string $temp): void
{
    $route = '/api/admin/business';
    $guest($route, null, 401);
    $guest($route, [], 401);
    $admin($route, [], 403, false);
    $admin($route.'?from=2026-02-30', null, 422);
    $admin($route.'?from=2026-02-02&to=2026-02-01', null, 422);
    $admin($route.'?to[]=2026-01-01', null, 422);
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $public = $guest('/api/site');
    $catalog = $admin('/api/admin/site');
    $initial = $admin($route);
    $today = $initial['today'];
    $day = new DateTimeImmutable('today', new DateTimeZone('Asia/Dhaka'));
    $yesterday = $day->modify('-1 day')->format('Y-m-d');
    $read = static fn(string $date) => $admin($route.'?from='.$date.'&to='.$date);
    $report = static fn() => $read($today);
    $checkDaily = static function (int $offset, array $summary, int $adExpense) use ($admin): void {
        $daily = $admin('/api/dashboard')['daily']['days'][$offset];
        check(array_key_exists('bookProfit',$daily) && $daily['bookProfit'] === $summary['profit']
            && $daily['revenue'] === $summary['revenue'] && $daily['delivered'] === $summary['delivered']
            && $daily['adExpense'] === $adExpense, 'Daily dashboard matches single-day FIFO and booked ads');
    };
    $status = static fn(string $id, string $status) => $admin('/api/status', compact('id','status'));
    $entry = static fn(array $fields) => $fields + ['requestId'=>bin2hex(random_bytes(16)), 'date'=>$today];
    $post = static fn(array $fields, int $code=200) => $admin($route, $entry($fields), $code);
    $void = static fn(int $id, int $code=200) =>
        $post(['kind'=>'void','entryId'=>$id,'note'=>'ভুল এন্ট্রি'], $code);
    $stock = static fn(array $data, string $sku) => array_column($data['stock'], null, 'sku')[$sku];

    check($today === $day->format('Y-m-d') && $initial['from'] === $day->format('Y-m-01')
        && $initial['to'] === $today && $initial['entries'] === [], 'Default Dhaka business month');
    check(!$db->query("SELECT 1 FROM sqlite_master WHERE name='business_entries'")->fetchColumn(),
        'Opening a report never installs a ledger');
    check($initial['summary']['revenue'] === $admin('/api/dashboard')['deliveredValue']
        && $initial['summary']['partial'] === 1 && $initial['summary']['missing'] > 0
        && $initial['summary']['profit'] === null, 'Existing uncosted sales and partial delivery need review');
    $checkDaily(0,$report()['summary'],0);
    $byProduct = static fn()=>$admin('/api/admin/product-profit?from='.$today.'&to='.$today);
    check($byProduct()['bookProfit']===null,'Product profit does not treat missing cost as zero');
    $encoded = json_encode($initial, JSON_THROW_ON_ERROR);
    foreach (['Manual customer','01900000765','test@example.org','fixture-001','fake-secret-key'] as $private) {
        check(!str_contains($encoded, $private), 'No customer or merchant details in stock and finance');
    }

    // Exercise migration from an order without a recorded delivery timestamp, one second before midnight.
    $legacy = 'legacy-delivery';
    $db->prepare("INSERT INTO orders
        (id, requestId, fingerprint, createdAt, status, slug, product, variant, size, quantity,
         unitPrice, zone, fee, total, name, phone, address)
        VALUES (?, ?, 'test', ?, 'delivered', 'old-set', 'Old set', 'Test', '', 2,
          500, 'outside', 120, 1120, 'Example', '01700000000', 'Test address')")
        ->execute([$legacy, $legacy, gmdate('c',$day->getTimestamp()-1)]);
    $past = $read($yesterday)['summary'];
    $legacyRow = array_column($report()['orders'],null,'id')[$legacy];
    check(array_key_exists('deliveryDay',$legacyRow) && $legacyRow['deliveryDay']===null
        && $legacyRow['date']===$yesterday,'No invented courier waiting time for an undated legacy delivery');
    check($past['legacy'] === 1 && $past['revenue'] === 1120 && $past['missing'] === 2
        && $past['profit'] === null, 'Legacy date fallback uses the local order day and flags missing FIFO cost');
    $checkDaily(1,$past,0);
    // Keep the old invoices and snapshots, but settle them as returned to isolate the arithmetic below.
    foreach ($admin('/api/orders', ['pageSize'=>100])['orders'] as $prior) {
        if ($prior['status'] !== 'cancelled') $status($prior['id'], 'returned');
    }
    check($report()['summary']['profit'] === 0, 'Returned orders release prior commitments');

    $products = array_column($catalog['site']['products'], null, 'slug');
    $set = $products['sanzida-set'];
    $accessory = $products['afiya-set'];
    $getSku = static function (array $product, int $variant, string $size) use ($initial): string {
        foreach ($initial['stock'] as $item) {
            if ($item['slug'] === $product['slug'] && $item['variant'] === $product['variants'][$variant]['name']
                && $item['size'] === $size) return $item['sku'];
        }
        throw new RuntimeException('Catalogue SKU missing');
    };
    $a = $getSku($set, 0, $set['sizes'][0]);
    $b = $getSku($accessory, 1, '');
    $c = $getSku($set, 0, $set['sizes'][1]);
    check($a !== $c && !$stock($initial,$a)['tracked'] && !$stock($initial,$a)['low'],
        'Separate sizes, unknown stock is not a low-stock notification');
    $purchase = ['kind'=>'purchase', 'sku'=>$a, 'quantity'=>3, 'unitCost'=>600,
        'supplier'=>'Private supplier', 'reference'=>'invoice-1'];
    $adjust = ['kind'=>'adjustment','sku'=>$b,'quantity'=>2,'unitCost'=>300,'note'=>'প্রাথমিক মজুত'];
    $expense = ['kind'=>'expense','category'=>'বিজ্ঞাপন','amount'=>170,'note'=>'Shop ads'];
    $limit = ['kind'=>'threshold','sku'=>$a,'threshold'=>2];
    foreach ([
        ['kind'=>'unknown'], ['requestId'=>'bad'], ['sku'=>'bad'], ['sku'=>[]], ['supplier'=>' '],
        ['quantity'=>1.5], ['quantity'=>0], ['quantity'=>10001], ['unitCost'=>0], ['unitCost'=>1000001],
        ['date'=>'2026-02-30'], ['date'=>$day->modify('+1 day')->format('Y-m-d')], ['note'=>str_repeat('ক',241)]
    ] as $bad) $post($bad + $purchase, 422);
    $post(['note'=>''] + $adjust, 422);
    $post(['threshold'=>-1] + $limit, 422);
    $post(['category'=>'invalid'] + $expense, 422);
    $post(['amount'=>0] + $expense, 422);
    $post(['amount'=>'100'] + $expense, 422);
    check(!$report()['entries'], 'Invalid writes cannot affect any module');

    $first = $entry(['date'=>$yesterday,'quantity'=>2,'unitCost'=>500,'reference'=>'invoice-0'] + $purchase);
    $saved = $post($first);
    check(is_int($saved['id']) && $post($first) === $saved, 'Lost purchase response retries once');
    $post(['quantity'=>5] + $first, 409);
    $post($purchase);
    $post($adjust);
    $threshold = $post($limit);
    $shrink = ['kind'=>'adjustment','sku'=>$b,'quantity'=>-1,'note'=>'ক্ষতিগ্রস্ত'];
    $post(['quantity'=>-3] + $shrink, 409);
    $post($shrink);

    // Force a real transaction failure in this disposable database and retry the exact request.
    $cost = $entry($expense);
    $before = $report();
    $db->exec("CREATE TRIGGER fail_business_test AFTER INSERT ON business_entries
        BEGIN SELECT RAISE(ABORT,'fixture rollback'); END");
    try {
        $post($cost, 500);
        check($report() === $before, 'Failed write leaves no journal entry or balance change');
    } finally {
        $db->exec('DROP TRIGGER fail_business_test');
    }
    $bill = $post($cost);
    check($post($cost) === $bill, 'Retry after rollback is idempotent');
    $data = $report();
    $summary = $data['summary'];
    check($summary['purchases'] === 1800 && $summary['expenses'] === 170 && $summary['loss'] === 300
        && $summary['profit'] === -470 && $read($yesterday)['summary']['purchases'] === 1000,
        'Separate acquisition cost from daily expense and write-off');
    $checkDaily(0,$summary,170);
    $rows = array_column($byProduct()['rows'],null,'slug');
    check($rows['']['ads']===170 && $rows['afiya-set']['loss']===300,
        'Unallocated expense displayed separately on no-sale day');
    check($stock($data,$a)['onHand'] === 5 && $stock($data,$a)['threshold'] === 2 && !$stock($data,$a)['low']
        && $stock($data,$b)['onHand'] === 1 && $stock($data,$b)['low'], 'Current stock spans report dates');

    $customer = ['revision'=>$catalog['revision'], 'name'=>'Finance test', 'phone'=>'01900000999',
        'address'=>'Test address, Dhaka', 'zone'=>'inside'];
    $manual = $admin('/api/admin/orders', [
        'requestId'=>bin2hex(random_bytes(16)), 'mode'=>'approved', 'discount'=>100, 'advance'=>2000, 'fee'=>80,
        'items'=>[
            ['slug'=>$set['slug'],'variant'=>0,'size'=>$set['sizes'][0],'quantity'=>3],
            ['slug'=>$accessory['slug'],'variant'=>1,'size'=>'','quantity'=>1],
        ],
    ] + $customer);
    $id = $manual['id'];
    $data = $report();
    check($stock($data,$a)['reserved'] === 3 && $stock($data,$a)['available'] === 2 && $stock($data,$a)['low']
        && $stock($data,$b)['reserved'] === 1 && $stock($data,$b)['available'] === 0
        && $data['summary']['revenue'] === 0, 'Reserve both manual lines but recognize no sale');
    $payment = ['kind'=>'payment','orderId'=>$id,'amount'=>600,'fee'=>50,'reference'=>'TRX-001'];
    $post($payment, 409);
    $admin('/api/steadfast/book', ['id'=>$id]);
    file_put_contents($temp.'/scenario', 'delivered');
    try {
        $admin('/api/steadfast/status', ['id'=>$id]);
        $admin('/api/steadfast/status', ['id'=>$id]);
    } finally {
        file_put_contents($temp.'/scenario', '');
    }
    $data = $report();
    $summary = $data['summary'];
    $order = array_column($data['orders'], null, 'id')[$id];
    check($summary['delivered'] === 1 && $summary['legacy'] === 0 && $summary['revenue'] === $manual['total']
        && $summary['cost'] === 2*500+600+300 && $summary['profit'] === $manual['total']-1900-300-170
        && $stock($data,$a)['onHand'] === 2 && $stock($data,$a)['reserved'] === 0
        && $stock($data,$b)['onHand'] === 0, 'Repeated delivery consumes both FIFO lots and accessory exactly once');
    check($order['deliveryDay']===$today && array_column($read($yesterday)['orders'],null,'id')[$id]['deliveryDay']===$today,
        'Current COD includes the Dhaka delivery day outside the selected ledger period');
    check($order['cod'] === $manual['total']-2000 && $order['due'] === $manual['due']
        && $order['carrier'] !== '' && $summary['due'] === $manual['due'], 'Advances affect COD, not sales');

    foreach ([['amount'=>0,'fee'=>0],['fee'=>-1],['date'=>$yesterday],['reference'=>''],['orderId'=>'missing']] as $bad) {
        $post($bad + $payment, 422);
    }
    $transfer = $entry($payment);
    $paid = $post($transfer);
    check($post($transfer) === $paid, 'Payment response replay');
    $post($payment, 409); // A different request ID cannot reuse this order's transfer reference.
    $remaining = $manual['due']-650;
    $post(['amount'=>$remaining,'fee'=>1,'reference'=>'TRX-002'] + $payment, 409);
    $summary = $report()['summary'];
    check($summary['paid'] === 600 && $summary['fees'] === 50 && $summary['due'] === $remaining
        && $summary['profit'] === $manual['total']-1900-300-170-50, 'Only the courier fee reduces profit');
    $checkDaily(0,$summary,170);
    $checkDaily(1,$read($yesterday)['summary'],0);
    $reportByProduct = $byProduct();
    $rows = array_column($reportByProduct['rows'],null,'slug');
    check(count($rows)===2 && $rows['sanzida-set']['units']===3 && $rows['sanzida-set']['cost']===1600
        && $rows['afiya-set']['cost']===300 && $rows['afiya-set']['loss']===300
        && array_sum(array_column($rows,'discount'))===100 && array_sum(array_column($rows,'shipping'))===80
        && array_sum(array_column($rows,'fees'))===50 && round(array_sum(array_column($rows,'ads')),2)==170
        && round(array_sum(array_column($rows,'bookProfit')),2)==$summary['profit']
        && $reportByProduct['net']===$summary['profit'],'Multi-product FIFO, discount, income and overhead reconcile');
    $dashboard = $admin('/api/dashboard')['business'];
    $month = $admin($route);
    check($dashboard['profit'] === $month['summary']['profit'] && $dashboard['due'] === $remaining
        && $dashboard['expenses'] === 170 && $dashboard['purchases'] === $month['summary']['purchases']
        && $dashboard['low'] === count(array_filter($month['stock'],fn($item)=>$item['low'])),
        'Dashboard monthly totals, all-time balance and current low stock match the full reports');
    $prior = $read($yesterday)['summary'];
    check($prior['paid'] === 0 && $prior['fees'] === 0 && $prior['due'] === $remaining,
        'Daily cash flow and all-time receivable have different scopes');
    $final = $post(['amount'=>$remaining,'fee'=>0,'reference'=>'TRX-002'] + $payment);
    check($report()['summary']['due'] === 0, 'Courier settlement');
    $void($final['id']);
    $void($final['id'],409);
    check($report()['summary']['due'] === $remaining, 'Payment reversal reopens only its balance');

    $status($id, 'returned');
    $data = $report();
    $order = array_column($data['orders'], null, 'id')[$id];
    check($data['summary']['unmatched'] === 1 && $data['summary']['profit'] === null && $order['due'] === -650
        && $stock($data,$a)['onHand'] === 5 && $stock($data,$b)['onHand'] === 1,
        'Returned order restores stock and flags the unreconciled transfer');
    $checkDaily(0,$data['summary'],170);
    $checkDaily(1,$read($yesterday)['summary'],0);
    $void($paid['id']);
    $void($threshold['id']);
    $void($bill['id']);
    $data = $report();
    $checkDaily(0,$data['summary'],0);
    check($byProduct()['ads']===0 && $byProduct()['net']===-300,'Voided ads never enter product costs');
    $reversed = array_column($data['entries'], null, 'id')[$bill['id']];
    check($data['summary']['profit'] === -300 && $data['summary']['unmatched'] === 0
        && $data['summary']['expenses'] === 0 && $stock($data,$a)['threshold'] === 3
        && $reversed['voided'] && $reversed['voidNote'] === 'ভুল এন্ট্রি', 'Reversals leave an audit trail');

    $web = $guest('/api/order', [
        'requestId'=>bin2hex(random_bytes(16)), 'slug'=>$set['slug'],'variant'=>0,'size'=>$set['sizes'][1],
        'quantity'=>2, 'total'=>2*$set['variants'][0]['price']+$catalog['site']['insideFee'],
    ] + $customer);
    $id = $web['id'];
    check($stock($report(),$c)['reserved'] === 0, 'A new web order awaits approval');
    $admin('/api/admin/review',['action'=>'approved','rows'=>[['id'=>$id,'status'=>'new','version'=>0]]]);
    foreach (['confirmed','rts','shipped','pending_return','pending_cancel','partial'] as $step) {
        $status($id, $step);
        check($stock($report(),$c)['reserved'] === 2, 'Keep the right web size reserved at '.$step);
    }
    $summary = $report()['summary'];
    check($summary['partial'] === 1 && $summary['revenue'] === 0 && $summary['profit'] === null,
        'Partial delivery is never assumed fully paid');
    $checkDaily(0,$summary,0);
    $status($id, 'delivered');
    $data = $report();
    check($data['summary']['missing'] === 2 && $data['summary']['profit'] === null
        && $data['summary']['missingItems'][0]['size'] === $set['sizes'][1]
        && $data['summary']['due'] === $web['total'], 'Unbooked COD and explicit unknown unit costs');
    $checkDaily(0,$data['summary'],0);
    $checkDaily(1,$read($yesterday)['summary'],0);
    $correction = $post(['sku'=>$c,'quantity'=>2,'unitCost'=>400,'reference'=>'invoice-2'] + $purchase);
    check($report()['summary']['profit'] === $web['total']-800-300, 'Backfill purchase before same-day dispatch');
    $status($id,'lost');
    $summary = $report()['summary'];
    check($summary['loss'] === 1100 && $summary['cost'] === 0 && $summary['profit'] === -1100,
        'Lost parcel costs stock once without a sale');
    $checkDaily(0,$summary,0);
    $status($id,'cancelled');
    $void($correction['id']);
    check($stock($report(),$c)['available'] === 0 && $report()['summary']['profit'] === -300,
        'Cancellation and purchase reversal remove the matched movements');
    // A later replenishment cannot make a backdated withdrawal valid. Clone only our test order.
    $sold = $day->modify('-2 days');
    $db->prepare("INSERT INTO orders
        (id, requestId, fingerprint, createdAt, status, slug, product, variant, size, quantity,
         unitPrice, zone, fee, total, name, phone, address)
        SELECT 'prior-sale','prior-sale', fingerprint, ?, 'delivered', slug, product, variant, size, quantity,
         unitPrice, zone, fee, total, name, phone, address FROM orders WHERE id=?")
        ->execute([gmdate('c',$sold->getTimestamp()), $id]);
    $post(['date'=>$sold->format('Y-m-d'),'sku'=>$c,'quantity'=>2,'reference'=>'invoice-3'] + $purchase);
    $post(['sku'=>$c,'quantity'=>2,'reference'=>'invoice-4'] + $purchase);
    check($stock($report(),$c)['available'] === 2, 'Earlier delivery consumed the first lot before restock');
    $checkDaily(2,$read($sold->format('Y-m-d'))['summary'],0);
    $post(['date'=>$yesterday,'sku'=>$c] + $shrink, 409);
    check($stock($report(),$c)['available'] === 2, 'Rejected backdated withdrawal leaves stock intact');
    check($public === $guest('/api/site') && $catalog === $admin('/api/admin/site')
        && !str_contains($guest('/'), 'Private supplier'), 'Business records never publish or change CMS revision');
}
