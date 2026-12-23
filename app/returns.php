<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

require_once __DIR__.'/adjustment.php';

const RETURN_STEPS = [
    'requested' => ['approved','cancelled'],
    'approved' => ['received','cancelled'],
    'received' => ['completed','cancelled'],
    'completed' => [],
    'cancelled' => [],
];

// Public tracking gets no item, reason, settlement, or internal reference.
function trackedReturn(PDO $db, string $orderId): ?array
{
    if (!orderTableExists($db,'return_cases')) return null;
    $query = $db->prepare('SELECT type,status FROM return_cases WHERE orderId=? ORDER BY id DESC LIMIT 1');
    $query->execute([$orderId]);
    return $query->fetch() ?: null;
}

function returnOrder(PDO $db, string $orderId): array
{
    $query = $db->prepare('SELECT id,status,createdAt,product,variant,size,quantity,unitPrice,fee,total
        FROM orders WHERE id=? COLLATE NOCASE');
    $query->execute([$orderId]);
    $row = $query->fetch();
    if (!$row) fail(404,'অর্ডার নম্বরটি পাওয়া যায়নি।');
    $manual = manualDetails($db,$row['id']);
    $order = array_intersect_key($row,array_flip(['id','status','createdAt','fee','total']));
    $order['eligible'] = in_array($row['status'], ['delivered','partial','returned'], true);
    $settled = $row['status']==='partial' ? partialSettlement($db,$row['id']) : null;
    if ($settled) {
        $order['total'] = $settled['total'];
        $order['fee'] = $settled['fee'];
    }
    $order['items'] = [];
    foreach ($manual['items'] ?? [$row] as $index=>$item) {
        $order['items'][] = array_intersect_key($item,array_flip(['product','variant','size','quantity','unitPrice']))
            + ['remaining'=>$settled['kept'][$index] ?? $item['quantity']];
    }

    $order += ['revision'=>0,'active'=>false,'refunded'=>0];
    if (!orderTableExists($db,'return_cases')) return $order;
    $history = $db->prepare('SELECT id,status,items,refund FROM return_cases WHERE orderId=?');
    $history->execute([$row['id']]);
    foreach ($history as $previous) {
        $order['revision'] = max($order['revision'],$previous['id']);
        if ($previous['status']==='cancelled') continue;
        if ($previous['status']!=='completed') {
            $order['active'] = true;
            continue;
        }
        $order['refunded'] += $previous['refund'];
        foreach (json_decode($previous['items'],true,16,JSON_THROW_ON_ERROR) as $line) {
            $order['items'][$line['index']]['remaining'] -= $line['quantity'];
        }
    }
    return $order;
}

// Re-read prices and outstanding quantities under the same write lock as the insert.
function createReturnCase(PDO $db, array $body): array
{
    $order = returnOrder($db,field($body,'orderId',1,100));
    if (!$order['eligible']) fail(409,'শুধু ডেলিভারি হওয়া, আংশিক ডেলিভারি বা ফেরত আসা অর্ডার বেছে নিন।');
    if ($order['active']) fail(409,'এই অর্ডারে একটি আবেদন চলছে। আগে সেটি শেষ করুন।');
    if (($body['revision'] ?? null)!==$order['revision'] || ($body['orderStatus'] ?? null)!==$order['status']) {
        fail(409,'অর্ডারের তথ্য বদলেছে। আবার খুঁজে দেখুন।');
    }
    $type = $body['type'] ?? null;
    $quantities = $body['quantities'] ?? null;
    if (!in_array($type,['return','exchange'],true) || !is_array($quantities)
        || !array_is_list($quantities) || count($quantities)!==count($order['items'])) {
        fail(422,'আবেদনের ধরন ও পণ্যের পরিমাণ বেছে নিন।');
    }
    $reason = field($body,'reason',1,500);
    $replacement = field($body+['replacement'=>''],'replacement',0,300);
    if (($type==='exchange') !== ($replacement!=='')) fail(422,'শুধু এক্সচেঞ্জের জন্য বদলি পণ্যের বিবরণ দিন।');

    $items = [];
    $value = 0;
    $full = true;
    foreach ($order['items'] as $i=>$item) {
        $quantity = $quantities[$i];
        if (!is_int($quantity) || $quantity<0 || $quantity>$item['remaining']) {
            fail(422,'ফেরতযোগ্য পরিমাণের মধ্যে পূর্ণ সংখ্যা দিন।');
        }
        if ($quantity<$item['remaining']) $full = false;
        if (!$quantity) continue;
        $value += $quantity*$item['unitPrice'];
        unset($item['remaining']);
        $items[] = ['index'=>$i,'quantity'=>$quantity] + $item;
    }
    if (!$items) fail(422,'অন্তত একটি পণ্য বেছে নিন।');
    // Total already reflects order-level discounts. Include the delivery charge only on the last units.
    $ceiling = min($value+($full ? $order['fee'] : 0), $order['total']-$order['refunded']);
    $db->exec("CREATE TABLE IF NOT EXISTS return_cases (
        id INTEGER PRIMARY KEY, orderId TEXT NOT NULL REFERENCES orders(id), type TEXT NOT NULL,
        status TEXT NOT NULL, reason TEXT NOT NULL, replacement TEXT NOT NULL, items TEXT NOT NULL,
        ceiling INTEGER NOT NULL, refund INTEGER NOT NULL DEFAULT 0, reference TEXT NOT NULL DEFAULT '',
        createdAt TEXT NOT NULL, approvedAt TEXT, receivedAt TEXT, closedAt TEXT
    );
    CREATE INDEX IF NOT EXISTS returnOrders ON return_cases(orderId);
    CREATE UNIQUE INDEX IF NOT EXISTS returnOpen ON return_cases(orderId) WHERE closedAt IS NULL");
    $db->prepare("INSERT INTO return_cases(orderId,type,status,reason,replacement,items,ceiling,createdAt)
        VALUES (?,?,'requested',?,?,?,?,?)")->execute([
            $order['id'],$type,$reason,$replacement,json_encode($items,JSON_FLAGS),$ceiling,gmdate('c')
        ]);
    return ['id'=>(int)$db->lastInsertId(),'status'=>'requested'];
}

function updateReturnCase(PDO $db, array $body): array
{
    $id = $body['id'] ?? null;
    $from = $body['from'] ?? null;
    $status = $body['status'] ?? null;
    if (!is_int($id) || $id<1 || !is_string($from) || !in_array($status, RETURN_STEPS[$from] ?? [], true)) {
        fail(422,'এই ধাপে কাজটি করা যাবে না।');
    }
    if (!orderTableExists($db,'return_cases')) fail(404,'আবেদনটি পাওয়া যায়নি।');
    $query = $db->prepare('SELECT r.status,r.type,r.ceiling,o.status AS orderStatus FROM return_cases r
        JOIN orders o ON r.orderId=o.id WHERE r.id=?');
    $query->execute([$id]);
    $case = $query->fetch();
    if (!$case) fail(404,'আবেদনটি পাওয়া যায়নি।');
    if ($case['status']!==$from) fail(409,'আবেদনটি বদলেছে। তালিকা রিফ্রেশ করুন।');
    if ($status!=='cancelled' && !in_array($case['orderStatus'],['delivered','partial','returned'],true)) {
        fail(409,'অর্ডারের বর্তমান অবস্থা যাচাই করুন।');
    }
    $refund = 0;
    $reference = '';
    if ($status==='completed') {
        $refund = $body['refund'] ?? null;
        if (!is_int($refund) || $refund<0 || $refund>$case['ceiling']) fail(422,'ফেরতের টাকার পরিমাণ যাচাই করুন।');
        $reference = field($body+['reference'=>''],'reference',0,160);
        if (($refund || $case['type']==='exchange') && $reference==='') {
            fail(422,'টাকা ফেরত বা বদলি পাঠানোর রেফারেন্স দিন।');
        }
    }
    $stamp = match ($status) {
        'approved'=>'approvedAt', 'received'=>'receivedAt', default=>'closedAt'
    };
    // A stage has no backwards edge. Retrying an old request cannot settle it twice.
    $db->prepare("UPDATE return_cases SET status=?, $stamp=?, refund=?, reference=? WHERE id=?")
        ->execute([$status,gmdate('c'),$refund,$reference,$id]);
    return compact('id','status');
}

function returnCases(PDO $db, array $body): array
{
    $filters = $body + ['q'=>'','page'=>1,'status'=>'','type'=>''];
    $q = field($filters,'q',0,100);
    $page = $filters['page'];
    $status = $filters['status'];
    $type = $filters['type'];
    if (!is_int($page) || $page<1 || $page>10000000 || !in_array($type,['','return','exchange'],true)
        || !in_array($status,['','open','pending',...array_keys(RETURN_STEPS)],true)) fail(422,'তালিকার ফিল্টার যাচাই করুন।');

    $counts = array_fill_keys(array_keys(RETURN_STEPS),0);
    $cases = $options = [];
    $total = $refunded = 0;
    $pageSize = 10;
    if (orderTableExists($db,'return_cases')) {
        foreach ($db->query('SELECT status,COUNT(*) AS n,SUM(refund) AS amount FROM return_cases GROUP BY status') as $row) {
            $counts[$row['status']] = $row['n'];
            $refunded += $row['amount'];
        }
        $args = [];
        $where = ' FROM return_cases WHERE 1=1';
        if ($status==='open') $where .= ' AND closedAt IS NULL';
        elseif ($status==='pending') {
            $where .= " AND status='completed'";
            if (orderTableExists($db,'return_adjustments')) {
                $where .= " AND COALESCE((SELECT a.voided FROM return_adjustments a
                    WHERE a.caseId=return_cases.id ORDER BY revision DESC LIMIT 1),1)=1";
            }
        } elseif ($status!=='') {
            $where .= ' AND status=?';
            $args[] = $status;
        }
        if ($type!=='') {
            $where .= ' AND type=?';
            $args[] = $type;
        }
        if ($q!=='') {
            $where .= ' AND instr(lower(orderId),lower(?))';
            $args[] = $q;
        }
        $count = $db->prepare('SELECT COUNT(*)'.$where);
        $count->execute($args);
        $total = $count->fetchColumn();
        $page = min($page,max(1,(int)ceil($total/$pageSize)));
        $select = $db->prepare('SELECT id,orderId,type,status,items,reason,replacement,ceiling,refund,reference,
            createdAt,approvedAt,receivedAt,closedAt'.$where.' ORDER BY id DESC LIMIT '.$pageSize.' OFFSET '.(($page-1)*$pageSize));
        $select->execute($args);
        foreach ($select as $row) {
            $row['items'] = json_decode($row['items'],true,16,JSON_THROW_ON_ERROR);
            if ($row['status']==='completed') {
                $order = $db->prepare('SELECT status FROM orders WHERE id=?');
                $order->execute([$row['orderId']]);
                $row['orderStatus'] = $order->fetchColumn();
                if ($row['orderStatus']==='partial' && partialSettlement($db,$row['orderId'])) $row['partialSettled'] = true;
                $row['audit'] = returnAudit($db,$row['id']);
                if ($row['type']==='exchange' && !$options) $options = array_values(replacementOptions($db));
            }
            $cases[] = $row;
        }
    } else $page = 1;
    return compact('counts','refunded','cases','total','page','pageSize','options');
}

function manageReturns(PDO $db, array $body): array
{
    $action = array_key_exists('action',$body) ? $body['action'] : 'list';
    $allowed = match ($action) {
        'list' => ['action','page','status','type','q'],
        'lookup' => ['action','orderId'],
        'create' => ['action','orderId','orderStatus','revision','type','quantities','reason','replacement'],
        'adjust' => ($body['void'] ?? null)===true
            ? ['action','id','revision','orderStatus','note','void']
            : ['action','id','revision','orderStatus','resalable','replacements','expense','note'],
        'update' => ($body['status'] ?? null)==='completed'
            ? ['action','id','from','status','refund','reference'] : ['action','id','from','status'],
        default => fail(422,'রিটার্ন বা এক্সচেঞ্জের কাজ বেছে নিন।')
    };
    if (array_diff(array_keys($body),$allowed)) fail(422,'অপ্রয়োজনীয় তথ্য বাদ দিন।');
    if ($action==='adjust') return writeTransaction($db,fn()=>adjustReturn($db,$body));
    if ($action==='create') return writeTransaction($db,fn()=>createReturnCase($db,$body));
    if ($action==='update') return writeTransaction($db,fn()=>updateReturnCase($db,$body));

    $db->beginTransaction();
    try {
        $result = $action==='lookup' ? returnOrder($db,field($body,'orderId',1,100)) : returnCases($db,$body);
        $db->commit();
        return $result;
    } catch (\Throwable $error) {
        $db->rollBack();
        throw $error;
    }
}
