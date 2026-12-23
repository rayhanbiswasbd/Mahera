<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// A settlement is an accounting overlay. Never rewrite the original invoice,
// customer receipt, booking, or the courier's partial delivery status.
function partialSettlement(PDO $db, string $id): ?array
{
    if (!orderTableExists($db,'partial_deliveries')) return null;
    $stmt = $db->prepare('SELECT kept,damaged,total,fee,updatedAt,version FROM partial_deliveries WHERE orderId=?');
    $stmt->execute([$id]);
    $entry = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$entry) return null;
    foreach (['kept','damaged'] as $key) $entry[$key] = json_decode($entry[$key],true,8,JSON_THROW_ON_ERROR);
    return $entry;
}

function partialSales(PDO $db): int
{
    if (!orderTableExists($db,'partial_deliveries')) return 0;
    return (int)$db->query("SELECT COALESCE(SUM(p.total),0) FROM partial_deliveries p
        JOIN orders o ON o.id=p.orderId WHERE o.status='partial'")->fetchColumn();
}

// Use the same projection for FIFO, reservations, payments, sales and product profit.
// Keep the original indexes so a later return still points to its own sale lot.
function projectPartial(array $row, array $settled): array
{
    $lines = $row['manual']['items'] ?? [$row];
    $kept = $losses = [];
    $gross = 0;
    foreach ($lines as $i=>$line) {
        $units = $settled['kept'][$i];
        $damage = $settled['damaged'][$i];
        if ($damage) $losses[] = ['quantity'=>$damage] + $line;
        if (!$units) continue;
        $kept[$i] = ['quantity'=>$units] + $line;
        $gross += $units*$line['unitPrice'];
    }
    $row['status'] = 'delivered';
    $row['partialLosses'] = $losses;
    $row['total'] = $settled['total'];
    $row['fee'] = $settled['fee'];
    $row['quantity'] = array_sum($settled['kept']);
    $discount = $gross + $row['fee'] - $row['total'];
    if ($row['manual']) {
        $row['manual']['items'] = $kept;
        $row['manual']['discount'] = $discount;
    } else {
        $row['couponDiscount'] = $discount;
    }
    return $row;
}

function partialBlock(PDO $db, string $id): string
{
    if (orderTableExists($db,'return_cases')) {
        $claims = $db->prepare("SELECT 1 FROM return_cases WHERE orderId=? AND status<>'cancelled' LIMIT 1");
        $claims->execute([$id]);
        if ($claims->fetchColumn()) return 'রিটার্ন বা এক্সচেঞ্জের আবেদন আছে। একই পণ্যে দুবার সমন্বয় করা যাবে না।';
    }
    if (orderTableExists($db,'business_entries')) {
        $paid = $db->prepare('SELECT 1 FROM business_entries e WHERE e.paymentOrder=?
            AND NOT EXISTS (SELECT 1 FROM business_entries v WHERE v.reverses=e.id) LIMIT 1');
        $paid->execute([$id]);
        if ($paid->fetchColumn()) return 'কুরিয়ার পেমেন্ট জমা আছে। সংশোধনের আগে পেমেন্ট মিলিয়ে নিন।';
    }
    return '';
}

function partialOrder(PDO $db, string $id): array
{
    $query = $db->prepare("SELECT id,createdAt,slug,product,variant,size,quantity,unitPrice,total,fee
        FROM orders WHERE id=? AND status='partial'");
    $query->execute([$id]);
    $order = $query->fetch(PDO::FETCH_ASSOC);
    if (!$order) fail(409,'অর্ডারটি এখন আংশিক ডেলিভারিতে নেই। তালিকা রিফ্রেশ করুন।');
    $manual = manualDetails($db,$id);
    $advance = advanceAmount($db,$id,$manual);
    $items = [];
    foreach ($manual['items'] ?? [$order] as $item) {
        $items[] = array_intersect_key($item,array_flip(['slug','product','variant','size','quantity','unitPrice']));
    }
    $version = 0;
    if (orderTableExists($db,'order_reviews')) {
        $versionQuery = $db->prepare('SELECT version FROM order_reviews WHERE orderId=?');
        $versionQuery->execute([$id]);
        $version = (int)$versionQuery->fetchColumn();
    }
    return compact('id','items','version','advance') + [
        'createdAt'=>$order['createdAt'],'fee'=>$order['fee'],'total'=>$order['total'],
        'settled'=>partialSettlement($db,$id),'blocked'=>partialBlock($db,$id),
    ];
}

function listPartial(PDO $db, array $body): array
{
    $page = $body['page'] ?? 1;
    $state = $body['state'] ?? '';
    $q = field($body+['q'=>''],'q',0,100);
    if (!is_int($page) || $page<1 || $page>10000000 || !in_array($state,['','open','done'],true)) {
        fail(422,'তালিকার ফিল্টার যাচাই করুন।');
    }
    $exists = orderTableExists($db,'partial_deliveries');
    $sql = ' FROM orders o '.($exists ? 'LEFT JOIN partial_deliveries p ON p.orderId=o.id ' : '').
        "WHERE o.status='partial' AND instr(lower(o.id),lower(?))";
    $done = $exists ? 'p.orderId IS NOT NULL' : '0=1';
    $count = $db->prepare("SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE $done) AS done$sql");
    $count->execute([$q]);
    $counts = $count->fetch(PDO::FETCH_ASSOC);
    $open = $counts['n']-$counts['done'];
    $total = match ($state) { 'open'=>$open, 'done'=>$counts['done'], default=>$counts['n'] };
    $pageSize = 10;
    $page = min($page,max(1,(int)ceil($total/$pageSize)));
    if ($state!=='') $sql .= ($state==='open' ? " AND NOT ($done)" : " AND ($done)");
    $rows = $db->prepare("SELECT o.id$sql ORDER BY ($done),o.rowid DESC LIMIT ? OFFSET ?");
    $rows->execute([$q,$pageSize,($page-1)*$pageSize]);
    $orders = [];
    foreach ($rows->fetchAll(PDO::FETCH_COLUMN) as $id) $orders[] = partialOrder($db,$id);
    return compact('page','pageSize','total','open','orders') + ['done'=>$counts['done']];
}

function savePartial(PDO $db, array $body): array
{
    $id = field($body,'orderId',1,100);
    $current = partialOrder($db,$id);
    $prior = $current['settled'];
    $version = ledgerNumber($body,'version',0,PHP_INT_MAX);
    if (($body['confirm'] ?? null)!==true) fail(422,'পণ্য ও টাকা মিলিয়ে নিশ্চিত করুন।');
    $reopen = $body['action']==='reopen';
    if (!$reopen) {
        $kept = $body['kept'] ?? null;
        $damaged = $body['damaged'] ?? null;
        $items = $current['items'];
        foreach ([$kept,$damaged] as $list) {
            if (!is_array($list) || !array_is_list($list) || count($list)!==count($items)) {
                fail(422,'প্রতিটি পণ্যের পরিমাণ দিন।');
            }
        }
        $gross = 0;
        foreach ($items as $i=>$item) {
            $units = $kept[$i];
            $loss = $damaged[$i];
            if (!is_int($units) || !is_int($loss) || $units<0 || $loss<0 || $units+$loss>$item['quantity']) {
                fail(422,'ক্রেতার রাখা ও ক্ষতিগ্রস্ত পিসের পরিমাণ যাচাই করুন।');
            }
            $gross += $units*$item['unitPrice'];
        }
        $fee = ledgerNumber($body,'fee',0,$current['fee']);
        $collected = ledgerNumber($body,'collected',0,$current['total']);
        $total = $current['advance'] + $collected;
        if (!array_sum($kept) || $total<$fee || $total>min($current['total'],$gross+$fee)
            || (array_sum($kept)===array_sum(array_column($items,'quantity')) && $total===$current['total'])) {
            fail(422,'অন্তত এক পিস রাখতে হবে। মোট আদায় ও চার্জ রাখা পণ্যের দামের সঙ্গে মিলিয়ে নিন। পূর্ণ ডেলিভারিতে মূল অর্ডারের অবস্থা বদলান।');
        }
        if ($prior && $prior['version']===$version+1 && $prior['kept']===$kept && $prior['damaged']===$damaged
            && $prior['total']===$total && $prior['fee']===$fee) return $current;
    }
    if ($version!==$current['version'] || $reopen!==($prior!==null)) {
        fail(409,'হিসাবটি বদলেছে। তালিকা রিফ্রেশ করুন।');
    }
    if ($current['blocked']!=='') fail(409,$current['blocked']);
    $now = gmdate('c');
    if ($reopen) {
        // Reopening removes the kept sale and damage movements before reserving
        // the entire invoice. Only units returned in good condition need a new hold.
        $hold = [];
        foreach ($current['items'] as $index=>$item) {
            $quantity = $item['quantity'] - $prior['kept'][$index] - $prior['damaged'][$index];
            if ($quantity) $hold[] = ['quantity'=>$quantity] + $item;
        }
        if ($hold) requireAvailableStock($db,$hold);
        $db->prepare('DELETE FROM partial_deliveries WHERE orderId=?')->execute([$id]);
    } else {
        $db->exec('CREATE TABLE IF NOT EXISTS partial_deliveries (
            orderId TEXT PRIMARY KEY REFERENCES orders(id), kept TEXT NOT NULL, damaged TEXT NOT NULL,
            total INTEGER NOT NULL, fee INTEGER NOT NULL, updatedAt TEXT NOT NULL, version INTEGER NOT NULL
        )');
        $db->prepare('INSERT INTO partial_deliveries (orderId,kept,damaged,total,fee,updatedAt,version) VALUES(?,?,?,?,?,?,?)')
            ->execute([$id,json_encode($kept,JSON_FLAGS),json_encode($damaged,JSON_FLAGS),$total,$fee,$now,$version+1]);
    }
    ensureOrderReviews($db);
    $db->prepare('INSERT INTO order_reviews (orderId,version,updatedAt) VALUES (?,1,?)
        ON CONFLICT(orderId) DO UPDATE SET version=version+1,updatedAt=excluded.updatedAt')->execute([$id,$now]);
    return partialOrder($db,$id);
}

function partialDelivery(PDO $db, ?array $body): array
{
    $body ??= [];
    $action = $body['action'] ?? 'list';
    $fields = match ($action) {
        'list'=>['action','page','state','q'],
        'settle'=>['action','orderId','version','kept','damaged','collected','fee','confirm'],
        'reopen'=>['action','orderId','version','confirm'],
        default=>fail(422,'আংশিক ডেলিভারির কাজ বেছে নিন।'),
    };
    if (array_diff(array_keys($body),$fields)) fail(422,'অতিরিক্ত তথ্য বাদ দিন।');
    if ($action!=='list') return writeTransaction($db,fn()=>savePartial($db,$body));
    $db->beginTransaction();
    try {
        $result = listPartial($db,$body);
        $db->commit();
        return $result;
    } catch (\Throwable $error) {
        $db->rollBack();
        throw $error;
    }
}
