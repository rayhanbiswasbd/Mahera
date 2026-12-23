<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

function manualPhone(array $body): string
{
    $phone = digits(field($body, 'phone', 11, 11));
    if (!preg_match('/^01[3-9][0-9]{8}$/D', $phone)) {
        fail(422, 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।');
    }
    return $phone;
}

// Exact matches only. Local purchase history is separate from Steadfast's report.
function customerHistory(PDO $db, array $body): array
{
    if (count($body) !== 1) {
        fail(422, 'শুধু একটি মোবাইল নম্বর দিন।');
    }
    $query = $db->prepare("SELECT name, address, COUNT(*) OVER () AS total,
        SUM(status='delivered') OVER () AS delivered, SUM(status='cancelled') OVER () AS cancelled
        FROM orders WHERE phone=? ORDER BY rowid DESC LIMIT 1");
    $phone = manualPhone($body);
    $query->execute([$phone]);
    $row = $query->fetch();
    if (!$row) {
        return ['total'=>0, 'delivered'=>0, 'cancelled'=>0, 'latest'=>null];
    }
    $warning = customerBlock($db,$phone)['blocked'] ? ['blacklisted'=>true] : [];
    return $warning + ['total'=>$row['total'], 'delivered'=>$row['delivered'], 'cancelled'=>$row['cancelled'],
        'latest'=>['name'=>$row['name'], 'address'=>$row['address']]];
}

// Older stores have no manual_orders table. Fetch a page's snapshots in one query.
function manualSnapshots(PDO $db, array $ids): array
{
    if (!$ids || !$db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='manual_orders'")->fetchColumn()) {
        return [];
    }
    $query = $db->prepare('SELECT orderId, details FROM manual_orders WHERE orderId IN (' .
        implode(',', array_fill(0, count($ids), '?')) . ')');
    $query->execute($ids);
    $snapshots = [];
    foreach ($query as $row) {
        $snapshots[$row['orderId']] = json_decode($row['details'], true, 16, JSON_THROW_ON_ERROR);
    }
    return $snapshots;
}

// A void is a new, zero-amount revision, so a stale tab cannot reapply an old payment.
function webAdvanceSnapshots(PDO $db, array $ids): array
{
    if (!$ids || !orderTableExists($db,'web_advances')) return [];
    $marks = implode(',',array_fill(0,count($ids),'?'));
    $rows = $db->prepare("SELECT orderId,version,amount,method,transactionId,recordedAt
        FROM web_advances WHERE isCurrent=1 AND orderId IN ($marks)");
    $rows->execute($ids);
    $result = [];
    foreach ($rows as $row) {
        $id = $row['orderId'];
        unset($row['orderId']);
        $result[$id] = $row;
    }
    return $result;
}

function orderAdvanceFields(array $order, ?array $manual, ?array $entry): array
{
    $editable = !$manual && empty($order['shipment']) && in_array($order['status'],['new','confirmed','rts'],true);
    return [
        'advanceEditable'=>$editable, 'advanceVersion'=>$entry['version'] ?? 0,
        'webAdvance'=>!empty($entry['amount']) ? $entry : null,
        'due'=>$order['total'] - ($manual['advance'] ?? $entry['amount'] ?? 0),
    ];
}

function withManualOrders(PDO $db, array $orders): array
{
    $ids = array_column($orders,'id');
    $snapshots = manualSnapshots($db,$ids);
    $advances = webAdvanceSnapshots($db,$ids);
    foreach ($orders as $index=>$order) {
        $id = $order['id'];
        $manual = $snapshots[$id] ?? null;
        $orders[$index] += ['manual'=>$manual] + orderAdvanceFields($order,$manual,$advances[$id] ?? null);
    }
    return $orders;
}

function manualDetails(PDO $db, string $id): ?array
{
    return manualSnapshots($db, [$id])[$id] ?? null;
}

function advanceAmount(PDO $db, string $id, ?array $manual): int
{
    return $manual['advance'] ?? webAdvanceSnapshots($db,[$id])[$id]['amount'] ?? 0;
}

function checkAdvanceReference(PDO $db, string $reference, ?string $webOrder = null): void
{
    if (orderTableExists($db,'web_advances')) {
        $find = $db->prepare('SELECT orderId FROM web_advances WHERE isCurrent=1 AND transactionId=?');
        $find->execute([$reference]);
        $other = $find->fetchColumn();
        if ($other !== false && $other !== $webOrder) fail(409,'এই লেনদেনের আইডি অন্য অর্ডারে ব্যবহার হয়েছে।');
    }
    // Existing manual receipts are immutable JSON. Do not depend on SQLite's optional JSON extension.
    if (orderTableExists($db,'manual_orders')) {
        foreach ($db->query('SELECT details FROM manual_orders') as $row) {
            $details = json_decode($row['details'],true,16,JSON_THROW_ON_ERROR);
            if (!empty($details['advance']) && strtoupper(digits($details['transactionId'] ?? '')) === $reference) {
                fail(409,'এই লেনদেনের আইডি ম্যানুয়াল অর্ডারে ব্যবহার হয়েছে।');
            }
        }
    }
}

// The owner confirms receipt in their own wallet. This records an amount, never a transfer.
function saveWebAdvance(PDO $db, array $body): array
{
    $id = field($body,'id',1,100);
    $version = $body['version'] ?? null;
    $void = ($body['action'] ?? null) === 'void';
    if (!is_int($version) || $version < 0 || count($body) !== ($void ? 3 : 6)) {
        fail(422,'অগ্রিমের তথ্য যাচাই করুন।');
    }
    $amount = 0;
    $method = $transactionId = null;
    if (!$void) {
        $amount = $body['amount'] ?? null;
        $method = $body['method'] ?? null;
        $transactionId = strtoupper(digits(field($body,'transactionId',4,64)));
        if (!is_int($amount) || $amount < 1 || !in_array($method,['bkash','nagad'],true)
            || !preg_match('/^[A-Z0-9][A-Z0-9-]{3,63}$/D',$transactionId) || ($body['verified'] ?? null) !== true) {
            fail(422,'টাকা পাওয়া নিশ্চিত করে সঠিক পরিমাণ, পদ্ধতি ও লেনদেনের আইডি দিন।');
        }
    }
    return writeTransaction($db,function () use ($db,$id,$version,$void,$amount,$method,$transactionId) {
        $find = $db->prepare('SELECT id,status,total FROM orders WHERE id=?');
        $find->execute([$id]);
        $order = $find->fetch();
        $find->closeCursor();
        if (!$order) fail(404,'অর্ডার পাওয়া যায়নি।');
        $order['shipment'] = steadfastInstalled($db) ? steadfastShipment($db,$id) : null;
        $old = webAdvanceSnapshots($db,[$id])[$id] ?? null;
        $current = orderAdvanceFields($order,manualDetails($db,$id),$old);
        $same = $old && $old['amount'] === $amount && $old['method'] === $method && $old['transactionId'] === $transactionId;
        // The same POST can be retried after a lost response. It must not add the amount twice.
        if ($same && $old['version'] === $version+1) return ['id'=>$id] + $current;
        if (!$current['advanceEditable']) fail(409,'শুধু কুরিয়ারে বুকিংয়ের আগে সক্রিয় ওয়েব অর্ডারের অগ্রিম বদলানো যায়।');
        if ($current['advanceVersion'] !== $version) fail(409,'অগ্রিমের তথ্য বদলেছে। রিফ্রেশ করে আবার দেখুন।');
        if ($void && !$current['webAdvance']) fail(409,'বাতিল করার মতো অগ্রিম নেই।');
        if ($amount > $order['total']) fail(422,'অগ্রিম মোট বিলের বেশি হতে পারবে না।');
        if ($same) return ['id'=>$id] + $current;
        if (!$void) checkAdvanceReference($db,$transactionId,$id);

        $db->exec('CREATE TABLE IF NOT EXISTS web_advances (
            orderId TEXT NOT NULL REFERENCES orders(id), version INTEGER NOT NULL,
            amount INTEGER NOT NULL CHECK(amount>=0), method TEXT, transactionId TEXT,
            recordedAt TEXT NOT NULL, isCurrent INTEGER NOT NULL DEFAULT 1,
            PRIMARY KEY (orderId,version)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS webAdvanceCurrent ON web_advances(orderId) WHERE isCurrent=1;
        CREATE UNIQUE INDEX IF NOT EXISTS webAdvanceTransaction ON web_advances(transactionId) WHERE isCurrent=1');
        $db->prepare('UPDATE web_advances SET isCurrent=0 WHERE orderId=? AND isCurrent=1')->execute([$id]);
        $recordedAt = gmdate('c');
        ++$version;
        $db->prepare('INSERT INTO web_advances(orderId,version,amount,method,transactionId,recordedAt)
            VALUES(?,?,?,?,?,?)')->execute([$id,$version,$amount,$method,$transactionId,$recordedAt]);
        // Invalidate stale labels even if no review row existed before this first payment.
        ensureOrderReviews($db);
        $db->prepare('INSERT INTO order_reviews(orderId,version,updatedAt) VALUES(?,1,?)
            ON CONFLICT(orderId) DO UPDATE SET printed=0, version=version+1, updatedAt=excluded.updatedAt')
            ->execute([$id,$recordedAt]);
        $entry = compact('version','amount','method','transactionId','recordedAt');
        return ['id'=>$id] + orderAdvanceFields($order,null,$entry);
    });
}

function createManualOrder(PDO $db, array $body, bool &$created = false): array
{
    $request = $body['requestId'] ?? null;
    $revision = $body['revision'] ?? null;
    $mode = $body['mode'] ?? null;
    $statuses = ['manual'=>'new', 'approved'=>'confirmed', 'preorder'=>'preorder'];
    if (!is_string($request) || !preg_match('/^[0-9a-f]{32}$/D', $request) || !is_int($revision)
        || !is_string($mode) || !isset($statuses[$mode])) {
        fail(422, 'অর্ডারের ধরন ও তথ্য যাচাই করুন।');
    }
    $status = $statuses[$mode];
    $name = field($body, 'name', 2, 100);
    $address = field($body, 'address', 6, 490);
    $phone = manualPhone($body);
    $zone = $body['zone'] ?? null;
    $fee = $body['fee'] ?? null;
    $discount = $body['discount'] ?? null;
    $advance = $body['advance'] ?? null;
    if (!in_array($zone, ['inside','outside'], true) || !is_int($fee) || $fee < 0 || $fee > 10000
        || !is_int($discount) || $discount < 0 || !is_int($advance) || $advance < 0) {
        fail(422, 'ডেলিভারি এলাকা, চার্জ, ছাড় ও অগ্রিমের পরিমাণ যাচাই করুন।');
    }
    $details = compact('mode', 'discount', 'advance');
    $optional = ['email'=>254, 'note'=>480, 'source'=>100, 'payment'=>100, 'branch'=>120, 'transactionId'=>120];
    $allowed = ['requestId','revision','mode','name','phone','address','zone','fee','discount','advance','items'];
    if (array_diff(array_keys($body), $allowed, array_keys($optional))) {
        fail(422, 'অর্ডারের অপ্রয়োজনীয় তথ্য বাদ দিন।');
    }
    foreach ($optional as $key=>$max) {
        $details[$key] = array_key_exists($key, $body) ? field($body, $key, 0, $max) : '';
    }
    if ($details['email'] !== '' && !filter_var($details['email'], FILTER_VALIDATE_EMAIL)) {
        fail(422, 'ইমেইল ঠিকানা যাচাই করুন।');
    }
    $items = $body['items'] ?? null;
    if (!is_array($items) || !array_is_list($items) || !$items || count($items) > 30) {
        fail(422, '১ থেকে ৩০টি পণ্য বেছে নিন।');
    }
    $lines = [];
    $seen = [];
    foreach ($items as $line) {
        if (!is_array($line) || array_diff(array_keys($line), ['slug','variant','size','quantity','priceOverride'])
            || !is_string($line['slug'] ?? null)
            || !is_int($line['variant'] ?? null) || !is_string($line['size'] ?? null)
            || !is_int($line['quantity'] ?? null) || $line['quantity'] < 1 || $line['quantity'] > 20) {
            fail(422, 'প্রতিটি পণ্য, প্যাকেজ, সাইজ ও পরিমাণ (১–২০) যাচাই করুন।');
        }
        // Only a manual order can explicitly change its per-piece selling price.
        // Omitted overrides keep the original four-field request and retry fingerprint.
        if (array_key_exists('priceOverride', $line) && (!is_int($line['priceOverride'])
            || $line['priceOverride'] < 1 || $line['priceOverride'] > 1000000)) {
            fail(422, 'প্রতি পিসের দাম ১ থেকে ১০,০০,০০০ টাকার মধ্যে পূর্ণসংখ্যায় দিন।');
        }
        $key = json_encode([$line['slug'], $line['variant'], $line['size']], JSON_FLAGS);
        if (isset($seen[$key])) {
            fail(422, 'একই প্যাকেজ ও সাইজের পণ্য এক লাইনে রাখুন।');
        }
        $seen[$key] = true;
        ksort($line);
        $lines[] = $line;
    }

    // Keep the request ID distinct from storefront checkouts and deduplicate a lost response
    // even after another editor changes the catalogue.
    $request = 'manual-'.$request;
    $fingerprint = hash('sha256', json_encode([$revision, $name, $phone, $address, $zone, $fee, $details, $lines], JSON_FLAGS));
    return writeTransaction($db, function () use ($db, $request, $fingerprint, $revision, $status,
        $name, $phone, $address, $zone, $fee, $details, $lines, &$created) {
        if ($existing = existingOrder($db, $request, $fingerprint)) {
            return $existing + ['due'=>$existing['total'] - $details['advance']];
        }
        $catalog = siteData($db, true);
        if ($revision !== $catalog['revision']) {
            fail(409, 'ক্যাটালগ বদলেছে। পেজ রিলোড করে দাম যাচাই করুন।');
        }
        $products = array_column($catalog['site']['products'], null, 'slug');
        $subtotal = 0;
        foreach ($lines as $line) {
            $p = $products[$line['slug']] ?? null;
            $variant = $p['variants'][$line['variant']] ?? null;
            $size = $line['size'];
            if (!$variant || ($variant['needsSize'] ? !in_array($size, $p['sizes'], true) : $size !== '')) {
                fail(422, 'বাছাই করা পণ্য, প্যাকেজ বা সাইজ পাওয়া যাচ্ছে না।');
            }
            $unitPrice = $line['priceOverride'] ?? $variant['price'];
            $subtotal += $line['quantity'] * $unitPrice;
            $details['items'][] = ['slug'=>$p['slug'], 'product'=>$p['name'], 'variant'=>$variant['name'],
                'size'=>$size, 'quantity'=>$line['quantity'], 'unitPrice'=>$unitPrice];
        }
        $total = $subtotal - $details['discount'] + $fee;
        if ($details['discount'] > $subtotal || $details['advance'] > $total) {
            fail(422, 'ছাড় পণ্যের মূল্য এবং অগ্রিম মোট বিলের বেশি হতে পারবে না।');
        }
        if ($details['advance'] && $details['transactionId'] !== '') {
            checkAdvanceReference($db,strtoupper(digits($details['transactionId'])));
        }
        $due = $details['due'] = $total - $details['advance'];
        $id = 'MH-' . strtoupper(bin2hex(random_bytes(6)));
        if ($status!=='preorder') requireAvailableStock($db,$details['items']);
        $first = $details['items'][0];
        $title = $first['product'];
        if (count($lines) > 1) {
            $title .= ' + ' . (count($lines) - 1) . 'টি পণ্য';
        }
        $db->exec('CREATE TABLE IF NOT EXISTS manual_orders (
            orderId TEXT PRIMARY KEY REFERENCES orders(id), details TEXT NOT NULL
        )');
        $db->prepare('INSERT INTO orders
            (id, requestId, fingerprint, createdAt, status, slug, product, variant, size, quantity,
             unitPrice, zone, fee, total, name, phone, address)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$id, $request, $fingerprint, gmdate('c'), $status, $first['slug'], $title, $first['variant'],
                $first['size'], $first['quantity'], $first['unitPrice'], $zone, $fee, $total, $name, $phone, $address]);
        $db->prepare('INSERT INTO manual_orders(orderId, details) VALUES (?, ?)')
            ->execute([$id, json_encode($details, JSON_FLAGS)]);
        recordOrderHistory($db,$id,'manual',null,$status);
        $created = true;
        return compact('id', 'total', 'due');
    });
}
