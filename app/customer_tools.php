<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Only private, authenticated order and customer views need these two flags.
// Query one page at a time and never return reasons or call notes with lists.
function withCustomerFlags(PDO $db, array $rows): array
{
    if (!$rows) return [];
    $phones = array_values(array_unique(array_column($rows,'phone')));
    $marks = implode(',',array_fill(0,count($phones),'?'));
    $blocks = $counts = [];
    if (orderTableExists($db,'customer_blocks')) {
        $query = $db->prepare("SELECT phone FROM customer_blocks WHERE blocked=1 AND phone IN ($marks)");
        $query->execute($phones);
        $blocks = array_flip($query->fetchAll(PDO::FETCH_COLUMN));
    }
    if (orderTableExists($db,'customer_calls')) {
        $query = $db->prepare("SELECT phone,COUNT(*) FROM customer_calls WHERE phone IN ($marks) GROUP BY phone");
        $query->execute($phones);
        $counts = $query->fetchAll(PDO::FETCH_KEY_PAIR);
    }
    foreach ($rows as &$row) {
        $row['blacklisted'] = isset($blocks[$row['phone']]);
        $row['callCount'] = (int)($counts[$row['phone']] ?? 0);
    }
    return $rows;
}

function customerBlock(PDO $db, string $phone): array
{
    if (orderTableExists($db,'customer_blocks')) {
        $get = $db->prepare('SELECT blocked,reason,version,updatedAt FROM customer_blocks WHERE phone=?');
        $get->execute([$phone]);
        if ($state = $get->fetch()) {
            $state['blocked'] = (bool)$state['blocked'];
            return $state;
        }
    }
    return ['blocked'=>false,'reason'=>'','version'=>0,'updatedAt'=>null];
}

function recordCustomerCall(PDO $db, string $phone, array $body): void
{
    $orderId = field($body+['orderId'=>''],'orderId',0,100);
    $outcome = field($body,'outcome',1,24);
    $note = field($body+['note'=>''],'note',0,500);
    $request = field($body,'requestId',32,32);
    $followUp = array_key_exists('followUp',$body) ? $body['followUp'] : '';
    orderDay($followUp);
    if (!in_array($outcome,['confirmed','answered','missed','busy','callback','declined','wrong'],true)
        || !preg_match('/^[0-9a-f]{32}$/D',$request)) fail(422,'কলের তথ্য সঠিক নয়।');
    if ($orderId !== '') {
        $find = $db->prepare('SELECT 1 FROM orders WHERE id=? AND phone=?');
        $find->execute([$orderId,$phone]);
        if (!$find->fetchColumn()) fail(404,'এই ক্রেতার অর্ডারটি পাওয়া যায়নি।');
        $find->closeCursor();
    }
    $db->exec("CREATE TABLE IF NOT EXISTS customer_calls (
        id INTEGER PRIMARY KEY, requestId TEXT UNIQUE NOT NULL, phone TEXT NOT NULL, orderId TEXT NOT NULL,
        outcome TEXT NOT NULL, note TEXT NOT NULL, followUp TEXT NOT NULL, calledAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS customer_calls_by_phone ON customer_calls(phone,id)");
    $data = compact('phone','orderId','outcome','note','followUp');
    $prior = $db->prepare('SELECT phone,orderId,outcome,note,followUp FROM customer_calls WHERE requestId=?');
    $prior->execute([$request]);
    if ($saved = $prior->fetch()) {
        if ($saved !== $data) fail(409,'এই কলটি আগেই সেভ হয়েছে। ইতিহাস আবার দেখুন।');
        return;
    }
    $now = gmdate('c');
    // A callback shares the order editor's version and schedule. Logging alone never clears it.
    if ($followUp !== '') {
        $version = $body['orderVersion'] ?? null;
        if ($orderId === '' || !is_int($version) || $version < 0 ||
            $followUp < (new \DateTimeImmutable('today',new \DateTimeZone('Asia/Dhaka')))->format('Y-m-d')) {
            fail(422,'ফলোআপের জন্য অর্ডার এবং আজ বা পরের কোনো তারিখ বেছে নিন।');
        }
        ensureOrderReviews($db);
        $db->prepare('INSERT OR IGNORE INTO order_reviews(orderId,updatedAt) VALUES(?,?)')->execute([$orderId,$now]);
        $update = $db->prepare('UPDATE order_reviews SET version=version+1,updatedAt=? WHERE orderId=? AND version=?');
        $update->execute([$now,$orderId,$version]);
        if (!$update->rowCount()) fail(409,'অর্ডার বদলেছে। রিফ্রেশ করে আবার চেষ্টা করুন।');
        $db->exec('CREATE TABLE IF NOT EXISTS order_followups (
            orderId TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE, dueDate TEXT NOT NULL
        )');
        $db->prepare('INSERT INTO order_followups(orderId,dueDate) VALUES(?,?)
            ON CONFLICT(orderId) DO UPDATE SET dueDate=excluded.dueDate')->execute([$orderId,$followUp]);
    }
    $db->prepare('INSERT INTO customer_calls(requestId,phone,orderId,outcome,note,followUp,calledAt)
        VALUES(?,?,?,?,?,?,?)')->execute([$request,...array_values($data),$now]);
}

function customerTools(PDO $db, array $body): array
{
    $phone = manualPhone($body);
    $action = $body['action'] ?? '';
    $fields = match ($action) {
        'read' => ['before'],
        'block' => ['version','reason'],
        'unblock' => ['version'],
        'call' => ['requestId','orderId','outcome','note','followUp','orderVersion'],
        default => fail(422,'ক্রেতার অনুরোধ সঠিক নয়।')
    };
    if (array_diff(array_keys($body),['action','phone',...$fields])) fail(422,'ক্রেতার তথ্য সঠিক নয়।');
    $known = $db->prepare('SELECT 1 FROM orders WHERE phone=? LIMIT 1');
    $known->execute([$phone]);
    if (!$known->fetchColumn()) fail(404,'ক্রেতাকে পাওয়া যায়নি।');
    $known->closeCursor();
    if ($action === 'read') {
        $before = array_key_exists('before',$body) ? $body['before'] : PHP_INT_MAX;
        if (!is_int($before) || $before < 1) fail(422,'কলের নম্বর সঠিক নয়।');
        $calls = [];
        if (orderTableExists($db,'customer_calls')) {
            $list = $db->prepare('SELECT id,orderId,outcome,note,followUp,calledAt FROM customer_calls
                WHERE phone=? AND id<? ORDER BY id DESC LIMIT 11');
            $list->execute([$phone,$before]);
            $calls = $list->fetchAll();
        }
        return customerBlock($db,$phone) + ['calls'=>array_slice($calls,0,10),'more'=>count($calls)>10];
    }
    return writeTransaction($db,function () use ($db,$phone,$action,$body) {
        if ($action === 'call') {
            recordCustomerCall($db,$phone,$body);
        } else {
            $current = customerBlock($db,$phone);
            $block = $action === 'block';
            $reason = $block ? field($body,'reason',1,300) : '';
            if (!is_int($body['version'] ?? null) || $body['version'] < 0) fail(422,'তথ্য সঠিক নয়।');
            if ($body['version'] !== $current['version'] || $current['blocked'] === $block) {
                fail(409,'ব্ল্যাকলিস্ট বদলেছে। ক্রেতার তথ্য আবার খুলুন।');
            }
            // Keep the version after removal so an old tab cannot reapply a stale restriction.
            $db->exec('CREATE TABLE IF NOT EXISTS customer_blocks (
                phone TEXT PRIMARY KEY, blocked INTEGER NOT NULL, reason TEXT NOT NULL,
                version INTEGER NOT NULL, updatedAt TEXT NOT NULL
            )');
            $db->prepare('INSERT INTO customer_blocks(phone,blocked,reason,version,updatedAt) VALUES(?,?,?,1,?)
                ON CONFLICT(phone) DO UPDATE SET blocked=excluded.blocked,reason=excluded.reason,
                version=version+1,updatedAt=excluded.updatedAt')->execute([$phone,(int)$block,$reason,gmdate('c')]);
        }
        return withCustomerFlags($db,[compact('phone')])[0];
    });
}
