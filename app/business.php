<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

const EXPENSE_CATEGORIES = ['বিজ্ঞাপন','প্যাকেজিং','বেতন','ভাড়া','পরিবহন','অন্যান্য'];
const RESERVED_STATES = ['confirmed','rts','shipped','pending_return','pending_cancel','partial'];

function businessToday(): string
{
    return (new \DateTimeImmutable('now', new \DateTimeZone('Asia/Dhaka')))->format('Y-m-d');
}

// The caller owns the same transaction as the manual or courier status change.
// Before this feature only creation dates were available. Do not invent a backfill.
function recordBusinessDate(PDO $db, string $id, string $status): void
{
    if (!in_array($status, ['delivered','partial','lost'], true)) return;
    $db->exec('CREATE TABLE IF NOT EXISTS business_dates (
        orderId TEXT PRIMARY KEY REFERENCES orders(id), status TEXT NOT NULL, day TEXT NOT NULL
    )');
    $db->prepare('INSERT INTO business_dates(orderId,status,day) VALUES(?,?,?)
        ON CONFLICT(orderId) DO UPDATE SET status=excluded.status, day=excluded.day')
        ->execute([$id,$status,businessToday()]);
}

function businessDate(mixed $date, string $today): string
{
    if (!is_string($date) || $date < '1900-01-01' || $date > $today || !orderDay($date,false)) {
        fail(422, 'আজ বা তার আগের সঠিক তারিখ দিন।');
    }
    return $date;
}

// Orders retain the package name rather than the mutable position in the CMS.
function businessSku(array $item): string
{
    return hash('sha256', json_encode([$item['slug'],$item['variant'],$item['size']], JSON_FLAGS));
}

function stockItem(array $line): array
{
    return [
        'sku'=>businessSku($line), 'slug'=>$line['slug'], 'product'=>$line['product'],
        'variant'=>$line['variant'], 'size'=>$line['size'], 'cover'=>$line['cover'] ?? '',
        'active'=>isset($line['cover']), 'onHand'=>0, 'reserved'=>0, 'threshold'=>3, 'tracked'=>false,
        'fifoValue'=>0, 'unknownCost'=>0, 'shortage'=>0, 'latestPurchase'=>null, 'previousPurchase'=>null
    ];
}

function businessCatalog(PDO $db): array
{
    $items = [];
    foreach (siteData($db)['site']['products'] as $p) {
        foreach ($p['variants'] as $pack) {
            foreach ($pack['needsSize'] ? $p['sizes'] : [''] as $size) {
                $item = stockItem(['slug'=>$p['slug'],'product'=>$p['name'],'variant'=>$pack['name'],
                    'size'=>$size,'cover'=>$p['cover']]);
                $items[$item['sku']] = $item;
            }
        }
    }
    return $items;
}

function businessEntries(PDO $db): \Generator
{
    if (!orderTableExists($db,'business_entries')) return;
    $rows = $db->query('SELECT e.id, e.payload, reversal.payload AS correction
        FROM business_entries e LEFT JOIN business_entries reversal ON reversal.reverses=e.id
        WHERE e.reverses IS NULL ORDER BY e.id');
    foreach ($rows as $row) {
        $entry = json_decode($row['payload'], true, 16, JSON_THROW_ON_ERROR);
        $entry['id'] = $row['id'];
        $entry['voided'] = $row['correction'] !== null;
        if ($entry['voided']) {
            $entry['voidNote'] = json_decode($row['correction'], true, 16, JSON_THROW_ON_ERROR)['note'];
        }
        yield $entry;
    }
}

// These optional tables may not exist on a new or upgraded store. Load one
// consistent snapshot without exposing addresses, phones or customer notes.
function businessOrders(PDO $db): \Generator
{
    $partial = orderTableExists($db,'partial_deliveries');
    $manual = orderTableExists($db,'manual_orders');
    $courier = orderTableExists($db,'steadfast_shipments');
    $dates = orderTableExists($db,'business_dates');
    $coupons = orderTableExists($db,'coupon_redemptions');
    $advances = orderTableExists($db,'web_advances');
    $sql = 'SELECT o.id,o.status,o.slug,o.product,o.variant,o.size,o.quantity,o.unitPrice,o.zone,o.fee,o.total,
        date(o.createdAt, \'+6 hours\') AS placed, ' .
        ($manual ? 'm.details' : 'NULL') . ' AS manual, ' .
        ($advances ? 'COALESCE(a.amount,0)' : '0') . ' AS webAmount, ' .
        ($coupons ? 'COALESCE(c.discount,0)' : '0') . ' AS couponDiscount, ' .
        ($dates ? 'd.day' : 'NULL') . ' AS eventDay, ' .
        ($courier ? "s.state='booked'" : '0') . ' AS booked FROM orders o ' .
        ($manual ? 'LEFT JOIN manual_orders m ON m.orderId=o.id ' : '') .
        ($advances ? 'LEFT JOIN web_advances a ON a.orderId=o.id AND a.isCurrent=1 ' : '') .
        ($coupons ? 'LEFT JOIN coupon_redemptions c ON c.orderId=o.id ' : '') .
        ($dates ? 'LEFT JOIN business_dates d ON d.orderId=o.id AND d.status=o.status ' : '') .
        ($courier ? 'LEFT JOIN steadfast_shipments s ON s.orderId=o.id ' : '') .
        'ORDER BY o.rowid';
    foreach ($db->query($sql) as $row) {
        $row['manual'] = $row['manual'] ? json_decode($row['manual'],true,16,JSON_THROW_ON_ERROR) : null;
        if ($partial && $row['status']==='partial' && ($settled=partialSettlement($db,$row['id']))) {
            $row = projectPartial($row,$settled);
        }
        yield $row;
    }
}

// Cost only units already received by that Dhaka day. Within a day, receipts
// precede adjustments and sales. Future purchases never price an earlier sale.
function costMovements(array &$stock, array $movements, array &$summary, string $from, string $to, callable $record, ProductCosts|CampaignCosts|ReturnDamages|null $products = null): void
{
    foreach ($movements as $sku=>$events) {
        ksort($events);
        $lots = new \SplQueue();
        $issued = [];
        $missing = 0;
        $firstMissing = null;
        $item = &$stock[$sku];
        foreach ($events as $day=>$groups) {
            // A write-off can consume goods from a same-day return. Process
            // that sale and its receipt first, otherwise FIFO invents a shortage.
            if (isset($groups[1],$groups[2]) && in_array('return',array_column($groups[2],2),true)) {
                $groups[4] = $groups[1];
                unset($groups[1]);
            }
            ksort($groups);
            foreach ($groups as $lines) {
                foreach ($lines as $movement) {
                    [$quantity,$price,$bucket,$source,$damage] = $movement;
                    $orderId = $movement[5] ?? null;
                    $balance = $item['onHand'];
                    $inRange = $day >= $from && $day <= $to;
                    if ($bucket==='return') {
                        // Credit the sale's original FIFO lots only for goods
                        // fit for resale. Damaged units retain their original cost.
                        $skip = max(0,-$balance);
                        for ($i=0;$i<$quantity+$damage;$i++) {
                            $cost = $issued[$source]->dequeue();
                            if ($i >= $quantity) {
                                // A damaged return keeps the FIFO cost of the exact sale lot.
                                if ($products instanceof ReturnDamages) $products->damage($orderId,$item,$cost);
                                continue;
                            }
                            if ($inRange) $products?->add($item,'recovery',$cost ?? 0,$orderId);
                            if ($cost===null) $record($day,'returnIssues');
                            else $record($day,'recovery',$cost);
                            if ($i >= $skip) $lots->enqueue([1,$cost]);
                        }
                        $item['onHand'] += $quantity;
                        continue;
                    }
                    $item['onHand'] += $quantity;
                    if ($quantity > 0) {
                        // Replenish an earlier shortfall before creating a new lot.
                        $units = $quantity + min(0,$balance);
                        if ($units > 0) $lots->enqueue([$units,$price]);
                        continue;
                    }
                    $remaining = -$quantity;
                    $value = $unknown = 0;
                    if ($source!==null) $issued[$source] = new \SplQueue();
                    while ($remaining && !$lots->isEmpty()) {
                        [$units,$cost] = $lots->dequeue();
                        $taken = min($remaining,$units);
                        if ($cost===null) $unknown += $taken;
                        else $value += $taken * $cost;
                        if ($source!==null) {
                            for ($i=0;$i<$taken;$i++) $issued[$source]->enqueue($cost);
                        }
                        $remaining -= $taken;
                        if ($taken < $units) $lots->unshift([$units-$taken,$cost]);
                    }
                    if ($source!==null) {
                        for ($i=0;$i<$remaining;$i++) $issued[$source]->enqueue(null);
                    }
                    $remaining += $unknown;
                    $record($day,$bucket,$value);
                    if ($remaining) $record($day,'missing',$remaining);
                    if ($inRange) {
                        if ($bucket==='loss' && $products instanceof ReturnDamages) {
                            $products->damage($orderId,$item,$remaining ? null : $value);
                        }
                        $products?->add($item,$bucket,$value,$orderId);
                        if ($remaining) $products?->add($item,'missing',$remaining,$orderId);
                        $missing += $remaining;
                        if ($remaining) $firstMissing ??= $day;
                    }
                }
            }
        }
        // Remaining lots include reserved units. Separate unpriced returns
        // from the priced subtotal and never assign a value to a shortfall.
        foreach ($lots as [$units,$cost]) {
            if ($cost===null) $item['unknownCost'] += $units;
            else $item['fifoValue'] += $units*$cost;
        }
        $item['shortage'] = max(0,-$item['onHand']);
        if ($missing) {
            $summary['missingItems'][] = ['product'=>$item['product'],'variant'=>$item['variant'],
                'size'=>$item['size'],'quantity'=>$missing,'firstDay'=>$firstMissing];
        }
        unset($item);
    }
}

function businessProfit(array $summary): ?int
{
    if ($summary['missing'] || $summary['partial'] || $summary['unmatched'] || $summary['returnIssues']) return null;
    return $summary['revenue'] - $summary['cost'] - $summary['loss'] - $summary['expenses'] - $summary['fees']
        - $summary['refunds'] - $summary['returnExpenses'] - $summary['exchangeCost'] + $summary['recovery'];
}

// Optional dashboard dates share the ledger and FIFO scan even across the month boundary.
function businessReport(PDO $db, array $filters, bool $overview = false, ?array &$daily = null, ProductCosts|CampaignCosts|ReturnDamages|null $products = null): array
{
    if (array_diff(array_keys($filters),['from','to'])) fail(422,'হিসাবের ফিল্টার যাচাই করুন।');
    $today = businessToday();
    $to = businessDate($filters['to'] ?? $today,$today);
    $from = businessDate($filters['from'] ?? substr($to,0,7).'-01',$today);
    if ($from > $to) fail(422,'তারিখের ক্রম যাচাই করুন।');

    $stock = businessCatalog($db);
    $entries = $orders = $movements = $payments = [];
    $summary = array_fill_keys(['purchases','expenses','paid','fees','due','revenue','cost','loss',
        'refunds','returnExpenses','exchangeCost','recovery','restocked','damaged','returnIssues',
        'missing','partial','delivered','legacy','unmatched'],0);
    if ($daily !== null) $daily = array_fill_keys(array_keys($daily), $summary + ['adExpense'=>0]);
    $record = static function (string $date, string $field, int $amount = 1) use (&$summary, &$daily, $from, $to): void {
        if ($date >= $from && $date <= $to) $summary[$field] += $amount;
        if (isset($daily[$date])) $daily[$date][$field] += $amount;
    };
    $statusMismatches = 0;
    $summary['missingItems'] = [];
    foreach (businessEntries($db) as $entry) {
        $day = $entry['date'];
        $inRange = $day >= $from && $day <= $to;
        if (!$overview && $inRange) $entries[] = $entry;
        if ($entry['voided']) continue;
        $kind = $entry['kind'];
        if ($kind === 'expense') {
            $record($day,'expenses',$entry['amount']);
            if (isset($daily[$day]) && $entry['category']==='বিজ্ঞাপন') $daily[$day]['adExpense'] += $entry['amount'];
        } elseif ($kind === 'payment') {
            $id = $entry['orderId'];
            $payments[$id] ??= ['paid'=>0,'fees'=>0];
            $payments[$id]['paid'] += $entry['amount'];
            $payments[$id]['fees'] += $entry['fee'];
            if ($inRange) {
                $summary['paid'] += $entry['amount'];
                if ($products) $payments[$id]['periodFees'] = ($payments[$id]['periodFees'] ?? 0) + $entry['fee'];
            }
            $record($day,'fees',$entry['fee']);
        } else {
            $sku = $entry['sku'];
            $stock[$sku] ??= stockItem($entry);
            $stock[$sku]['tracked'] = true;
            if ($kind === 'threshold') {
                $stock[$sku]['threshold'] = $entry['threshold'];
                continue;
            }
            $stock[$sku]['managed'] = true;
            $quantity = $entry['quantity'];
            $movements[$sku][$day][$quantity > 0 ? 0 : 1][] = [$quantity,$entry['unitCost'] ?? 0,'loss',null,0,null];
            if ($inRange && $kind === 'purchase') $summary['purchases'] += $entry['amount'];
            // Entries arrive in ascending journal ID, so equal dates favor
            // the later entry. Back-dated purchases may belong in either slot.
            if (!$overview && $kind==='purchase') {
                $price = ['date'=>$day,'unitCost'=>$entry['unitCost']];
                if ($day >= ($stock[$sku]['latestPurchase']['date'] ?? '')) {
                    $stock[$sku]['previousPurchase'] = $stock[$sku]['latestPurchase'];
                    $stock[$sku]['latestPurchase'] = $price;
                } elseif ($day >= ($stock[$sku]['previousPurchase']['date'] ?? '')) {
                    $stock[$sku]['previousPurchase'] = $price;
                }
            }
        }
    }

    $returns = postedReturns($db);
    foreach (businessOrders($db) as $row) {
        $id = $row['id'];
        $status = $row['status'];
        $day = $row['eventDay'] ?? $row['placed'];
        $delivered = $status === 'delivered';
        $reserved = in_array($status, RESERVED_STATES, true);
        $cases = $returns[$id] ?? [];
        if (!$cases && !$reserved && !$delivered && $status !== 'lost' && !isset($payments[$id])) continue;
        $products?->order($row,$cases,$payments[$id]['periodFees'] ?? 0,$from,$to);
        foreach ($cases as $case) {
            if ($case['orderStatus']!==(isset($row['partialLosses']) ? 'partial' : $status)) $statusMismatches++;
            // A shop refund reduces a recognized sale only. It never changes
            // the amount collected by the courier on the original delivery.
            if ($delivered) $record($case['day'],'refunds',$case['refund']);
            $record($case['day'],'returnExpenses',$case['expense']);
            if ($case['day']<$from || $case['day']>$to) continue;
            $good = array_sum($case['resalable']);
            $summary['restocked'] += $good;
            $summary['damaged'] += array_sum(array_column($case['items'],'quantity'))-$good;
        }
        if ($delivered || isset($payments[$id])) {
            $cod = $delivered ? $row['total'] - ($row['manual']['advance'] ?? $row['webAmount']) : 0;
            $paid = $payments[$id]['paid'] ?? 0;
            $fees = $payments[$id]['fees'] ?? 0;
            $due = $cod - $paid - $fees;
            $summary['due'] += max(0,$due);
            if ($due < 0) $summary['unmatched']++;
            if (!$overview) $orders[] = compact('id','status','cod','paid','fees','due') + [
                // A legacy placement date is not evidence of a delivery date.
                'deliveryDay'=>$delivered ? $row['eventDay'] : null,
                'date'=>$day, 'product'=>$row['product'], 'carrier'=>$row['booked'] ? 'Steadfast' : ''
            ];
        }
        if ($delivered) {
            $record($day,'delivered');
            $record($day,'revenue',$row['total']);
        }
        if ($status === 'partial') $record($day,'partial');
        if (!$row['eventDay'] && in_array($status,['delivered','partial','lost'],true)) $record($day,'legacy');
        foreach (orderMovements($row,$cases) as [$line,$date,$group,$units,$bucket,$source,$damage]) {
            $sku = businessSku($line);
            $stock[$sku] ??= stockItem($line);
            $stock[$sku]['tracked'] = true;
            if ($bucket==='reserve') $stock[$sku]['reserved'] += $units;
            else $movements[$sku][$date][$group][] = [$units,0,$bucket,$source,$damage,$id];
        }
    }
    costMovements($stock,$movements,$summary,$from,$to,$record,$products);
    if (stockControlEnabled($db)) reserveNewStock($db,$stock);
    foreach ($stock as &$item) {
        $item['available'] = $item['onHand'] - $item['reserved'];
        $item['low'] = $item['tracked'] && $item['available'] <= $item['threshold'];
    }
    unset($item);
    // As in the single-date report, unmatched collections and return status
    // conflicts invalidate every period, but missing unit costs are date-specific.
    $summary['returnIssues'] += $statusMismatches;
    $summary['profit'] = businessProfit($summary);
    if ($daily !== null) {
        $fields = array_flip(['revenue','delivered','profit','adExpense','legacy','missing','partial','unmatched','returnIssues']);
        foreach ($daily as $date=>$counts) {
            $counts['unmatched'] = $summary['unmatched'];
            $counts['returnIssues'] += $statusMismatches;
            $counts['profit'] = businessProfit($counts);
            $daily[$date] = array_intersect_key($counts,$fields);
        }
    }
    if ($overview) {
        return [
            'low'=>count(array_filter($stock,fn($item)=>$item['low'])),
            'tracked'=>count(array_filter($stock,fn($item)=>$item['tracked'])),
            'purchases'=>$summary['purchases'], 'expenses'=>$summary['expenses'],
            'profit'=>$summary['profit'], 'due'=>$summary['due']
        ];
    }
    usort($entries,fn($a,$b)=>[$b['date'],$b['id']] <=> [$a['date'],$a['id']]);
    usort($orders,fn($a,$b)=>$b['date'] <=> $a['date']);
    return compact('from','to','today','summary','entries','orders') +
        ['stock'=>array_values($stock),'categories'=>EXPENSE_CATEGORIES];
}

function readBusiness(PDO $db, array $filters): array
{
    $db->beginTransaction();
    try {
        $report = businessReport($db,$filters);
        $db->commit();
        return $report;
    } catch (\Throwable $e) {
        $db->rollBack();
        throw $e;
    }
}

function ledgerNumber(array $body, string $key, int $min, int $max): int
{
    $n = $body[$key] ?? null;
    if (!is_int($n) || $n < $min || $n > $max) fail(422,'পরিমাণ ও টাকার অঙ্ক সঠিক পূর্ণসংখ্যায় দিন।');
    return $n;
}

function ledgerPayment(PDO $db, array $body, string $day): array
{
    $orderId = field($body,'orderId',1,100);
    $reference = field($body,'reference',1,100);
    $amount = ledgerNumber($body,'amount',0,1000000000);
    $fee = ledgerNumber($body,'fee',0,1000000000);
    if (!$amount && !$fee) fail(422,'প্রাপ্ত টাকা বা কুরিয়ার চার্জ লিখুন।');
    $find = $db->prepare("SELECT status,total,date(createdAt,'+6 hours') AS placed FROM orders WHERE id=?");
    $find->execute([$orderId]);
    $row = $find->fetch();
    if (!$row) fail(422,'অর্ডার পাওয়া যায়নি।');
    $settled = $row['status']==='partial' ? partialSettlement($db,$orderId) : null;
    if ($settled) $row['total'] = $settled['total'];
    if (!$settled && $row['status'] !== 'delivered') fail(409,'শুধু ডেলিভারি হওয়া অর্ডারের টাকা জমা করা যাবে।');
    $delivery = $row['placed'];
    if (orderTableExists($db,'business_dates')) {
        $find = $db->prepare("SELECT day FROM business_dates WHERE orderId=? AND status=?");
        $find->execute([$orderId,$row['status']]);
        $delivery = $find->fetchColumn() ?: $delivery;
    }
    if ($day < $delivery) fail(422,'পেমেন্টের তারিখ ডেলিভারির আগে হতে পারে না।');
    $due = $row['total'] - advanceAmount($db,$orderId,manualDetails($db,$orderId));
    $previous = $db->prepare('SELECT e.payload FROM business_entries e
        WHERE e.paymentOrder=? AND NOT EXISTS(SELECT 1 FROM business_entries v WHERE v.reverses=e.id)');
    $previous->execute([$orderId]);
    foreach ($previous as $payment) {
        $data = json_decode($payment['payload'],true,16,JSON_THROW_ON_ERROR);
        if ($data['reference'] === $reference) fail(409,'এই অর্ডারে একই রেফারেন্স আগে ব্যবহার হয়েছে।');
        $due -= $data['amount'] + $data['fee'];
    }
    if ($amount + $fee > $due) fail(409,'প্রাপ্ত টাকা ও চার্জের যোগফল পাওনার চেয়ে বেশি।');
    return compact('orderId','reference','amount','fee');
}

// A backdated write-off cannot consume goods already sold or rely on a later receipt.
function checkStockReduction(PDO $db, string $sku, string $date, int $units): void
{
    $changes = [$date=>-$units];
    $reserved = 0;
    foreach (businessEntries($db) as $entry) {
        if ($entry['voided'] || ($entry['sku'] ?? '') !== $sku || !isset($entry['quantity'])) continue;
        $day = $entry['date'];
        $changes[$day] = ($changes[$day] ?? 0) + $entry['quantity'];
    }
    $returns = postedReturns($db);
    foreach (businessOrders($db) as $row) {
        foreach (orderMovements($row,$returns[$row['id']] ?? []) as [$line,$day,,$quantity,$bucket]) {
            if (businessSku($line) !== $sku) continue;
            if ($bucket==='reserve') $reserved += $quantity;
            else $changes[$day] = ($changes[$day] ?? 0) + $quantity;
        }
    }
    if (stockControlEnabled($db)) {
        $held = [$sku=>['managed'=>true,'reserved'=>0]];
        reserveNewStock($db,$held);
        $reserved += $held[$sku]['reserved'];
    }
    ksort($changes);
    $balance = 0;
    foreach ($changes as $day=>$change) {
        $balance += $change;
        if ($day >= $date && $balance < 0) fail(409,'এই সমন্বয়ে স্টক ঋণাত্মক হয়ে যাবে।');
    }
    if ($balance < $reserved) fail(409,'অর্ডারের জন্য সংরক্ষিত স্টক বাদ দিয়ে পরিমাণ দিন।');
}

function ledgerStock(PDO $db, array $body, string $kind, string $date): array
{
    $sku = field($body,'sku',64,64);
    $item = businessCatalog($db)[$sku] ?? null;
    if (!$item) {
        $item = array_column(businessReport($db,[])['stock'],null,'sku')[$sku] ?? null;
        if (!$item) fail(422,'পণ্য, প্যাকেজ ও সাইজ আবার বাছাই করুন।');
    }
    $entry = array_intersect_key($item,array_flip(['sku','slug','product','variant','size']));
    if ($kind === 'threshold') {
        return $entry + ['threshold'=>ledgerNumber($body,'threshold',0,10000)];
    }
    $quantity = ledgerNumber($body,'quantity',$kind === 'purchase' ? 1 : -10000,10000);
    if (!$quantity) fail(422,'পণ্যের পরিমাণ শূন্য হতে পারে না।');
    $entry['quantity'] = $quantity;
    if ($quantity > 0) {
        $entry['unitCost'] = ledgerNumber($body,'unitCost',1,1000000);
        $entry['amount'] = $quantity * $entry['unitCost'];
    } else {
        checkStockReduction($db,$sku,$date,-$quantity);
    }
    if ($kind === 'purchase') {
        $entry['supplier'] = field($body,'supplier',1,120);
        $entry['reference'] = field($body+['reference'=>''],'reference',0,100);
    }
    return $entry;
}

// Append-only journal. Voiding preserves the source, reason and retry key.
// Validation and the write share a lock, including the first schema creation.
function writeBusiness(PDO $db, array $body): array
{
    return writeTransaction($db,fn()=>appendBusinessEntry($db,$body));
}

// Also used by a reconciliation batch, which owns its outer write lock.
function appendBusinessEntry(PDO $db, array $body): array
{
    $request = $body['requestId'] ?? null;
    $kind = $body['kind'] ?? null;
    $keys = [
        'purchase'=>['sku','quantity','unitCost','supplier','reference'],
        'adjustment'=>['sku','quantity','unitCost'], 'threshold'=>['sku','threshold'],
        'expense'=>['category','amount'], 'payment'=>['orderId','reference','amount','fee'],
        'void'=>['entryId']
    ];
    if (!is_string($request) || !preg_match('/^[a-f0-9]{32}$/D',$request) || !is_string($kind)
        || !isset($keys[$kind]) || array_diff(array_keys($body),['requestId','kind','date','note'],$keys[$kind])) {
        fail(422,'হিসাবের তথ্য যাচাই করুন।');
    }
    ksort($body);
    $fingerprint = hash('sha256',json_encode($body,JSON_FLAGS));
    $db->exec('CREATE TABLE IF NOT EXISTS business_entries (
        id INTEGER PRIMARY KEY, requestId TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL,
        createdAt TEXT NOT NULL, payload TEXT NOT NULL,
        paymentOrder TEXT REFERENCES orders(id), reverses INTEGER UNIQUE REFERENCES business_entries(id)
    );
    CREATE INDEX IF NOT EXISTS businessPayment ON business_entries(paymentOrder)');
    $check = $db->prepare('SELECT id,fingerprint FROM business_entries WHERE requestId=?');
    $check->execute([$request]);
    if ($old = $check->fetch()) {
        if ($fingerprint !== $old['fingerprint']) fail(409,'এই অনুরোধে অন্য হিসাব সেভ হয়েছে।');
        return ['id'=>$old['id']];
    }
    $today = businessToday();
    $date = businessDate($body['date'] ?? null,$today);
    if (in_array($kind,['void','threshold'],true) && $date !== $today) fail(422,'আজকের তারিখ দিন।');
    $note = field($body+['note'=>''],'note',in_array($kind,['adjustment','void'],true) ? 1 : 0,240);
    $entry = compact('kind','date','note');
    if ($kind === 'void') {
        $id = ledgerNumber($body,'entryId',1,PHP_INT_MAX);
        $find = $db->prepare('SELECT e.reverses, e.payload, v.id AS cancelled FROM business_entries e
            LEFT JOIN business_entries v ON v.reverses=e.id WHERE e.id=?');
        $find->execute([$id]);
        $source = $find->fetch();
        if (!$source || $source['reverses'] !== null) fail(422,'বাতিল করার এন্ট্রি সঠিক নয়।');
        if ($source['cancelled'] !== null) fail(409,'এই এন্ট্রি আগেই বাতিল হয়েছে।');
        // A reversal removes stock on the source date, even if it was the
        // last record marking this SKU as managed. Protect existing holds.
        if (stockControlEnabled($db)) {
            $posted = json_decode($source['payload'],true,16,JSON_THROW_ON_ERROR);
            if (($posted['quantity'] ?? 0) > 0) {
                checkStockReduction($db,$posted['sku'],$posted['date'],$posted['quantity']);
            }
        }
        $entry['entryId'] = $id;
    } elseif ($kind === 'expense') {
        if (!in_array($body['category'] ?? null,EXPENSE_CATEGORIES,true)) fail(422,'খরচের খাত বাছাই করুন।');
        $entry['category'] = $body['category'];
        $entry['amount'] = ledgerNumber($body,'amount',1,100000000);
    } elseif ($kind === 'payment') {
        $entry += ledgerPayment($db,$body,$date);
    } else {
        $entry += ledgerStock($db,$body,$kind,$date);
    }
    $db->prepare('INSERT INTO business_entries(requestId,fingerprint,createdAt,payload,paymentOrder,reverses)
        VALUES(?,?,?,?,?,?)')->execute([$request,$fingerprint,gmdate('c'),json_encode($entry,JSON_FLAGS),
            $entry['orderId'] ?? null,$entry['entryId'] ?? null]);
    return ['id'=>(int)$db->lastInsertId()];
}
