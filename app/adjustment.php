<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Private, append-only revisions. Corrections replace the original posting on
// its original day, while retaining both the old values and the change date.
function returnAudit(PDO $db, int $id): array
{
    if (!orderTableExists($db,'return_adjustments')) return [];
    $q = $db->prepare('SELECT revision,day,createdAt,payload FROM return_adjustments WHERE caseId=? ORDER BY revision DESC');
    $q->execute([$id]);
    $history = [];
    foreach ($q as $row) {
        $values = json_decode($row['payload'],true,16,JSON_THROW_ON_ERROR);
        unset($row['payload']);
        $history[] = $row + $values;
    }
    return $history;
}

function replacementOptions(PDO $db): array
{
    $options = [];
    foreach (businessCatalog($db) as $sku=>$product) {
        $options[$sku] = array_intersect_key($product,array_flip(['sku','slug','product','variant','size']));
    }
    return $options;
}

// Run under the return write lock. Only the saved claim supplies quantities,
// refund, order and line identities. No shipping or payment request is made.
function adjustReturn(PDO $db, array $body): array
{
    $id = ledgerNumber($body,'id',1,PHP_INT_MAX);
    $revision = ledgerNumber($body,'revision',0,PHP_INT_MAX);
    if (!orderTableExists($db,'return_cases')) fail(404,'আবেদন পাওয়া যায়নি।');
    $query = $db->prepare('SELECT r.*, o.status AS orderStatus,o.slug,o.variant,o.size FROM return_cases r JOIN orders o ON o.id=r.orderId WHERE r.id=?');
    $query->execute([$id]);
    $row = $query->fetch();
    if (!$row) fail(404,'আবেদন পাওয়া যায়নি।');
    if ($row['status']!=='completed' || !$row['receivedAt'] || !$row['closedAt']) {
        fail(409,'পণ্য বুঝে নিয়ে আগে আবেদনটি সম্পন্ন করুন।');
    }
    $old = returnAudit($db,$id)[0] ?? null;
    if ($revision!==($old['revision'] ?? 0) || ($body['orderStatus'] ?? null)!==$row['orderStatus']) {
        fail(409,'হিসাব বা অর্ডারের অবস্থা বদলেছে। তালিকা রিফ্রেশ করুন।');
    }
    $note = field($body+['note'=>''],'note',$revision ? 1 : 0,240);
    $void = ($body['void'] ?? false)===true;
    $values = ['orderStatus'=>$row['orderStatus'],'void'=>$void,'note'=>$note];
    if ($void) {
        if (!$old || $old['void']) fail(409,'বাতিল করার মতো সমন্বয় নেই।');
    } else {
        if (!in_array($row['orderStatus'],['delivered','partial','returned'],true)) {
            fail(409,'আগে অর্ডারের বর্তমান অবস্থা যাচাই করুন।');
        }
        $items = json_decode($row['items'],true,16,JSON_THROW_ON_ERROR);
        $resalable = $body['resalable'] ?? null;
        $replacements = $body['replacements'] ?? [];
        $exchange = $row['type']==='exchange';
        if (!is_array($resalable) || !array_is_list($resalable) || count($resalable)!==count($items)
            || !is_array($replacements) || !array_is_list($replacements) || count($replacements)!==($exchange ? count($items) : 0)) {
            fail(422,'প্রতিটি পণ্যের পরিমাণ ও প্রযোজ্য ক্ষেত্রে বদলি পণ্য দিন।');
        }
        $options = $exchange ? replacementOptions($db) : [];
        $values['expense'] = ledgerNumber($body,'expense',0,100000000);
        $values['resalable'] = $resalable;
        $values['replacements'] = [];
        foreach ($items as $i=>$line) {
            if (!is_int($resalable[$i]) || $resalable[$i]<0 || $resalable[$i]>$line['quantity']) {
                fail(422,'বিক্রিযোগ্য পরিমাণ ফেরত আসা পণ্যের মধ্যে দিন।');
            }
            if (!$exchange) continue;
            $sku = $replacements[$i];
            $prior = $old['replacements'][$i] ?? null;
            if (!is_string($sku) || (!isset($options[$sku]) && ($prior['sku'] ?? null)!==$sku)) {
                fail(422,'বদলি পণ্য আবার বেছে নিন।');
            }
            $values['replacements'][] = $options[$sku] ?? $prior;
        }
    }
    $day = $old && !$old['void'] ? $old['day'] : businessToday();
    $db->exec('CREATE TABLE IF NOT EXISTS return_adjustments (
        caseId INTEGER NOT NULL REFERENCES return_cases(id), revision INTEGER NOT NULL,
        day TEXT NOT NULL, createdAt TEXT NOT NULL, voided INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(caseId,revision)
    )');
    $db->prepare('INSERT INTO return_adjustments(caseId,revision,day,createdAt,voided,payload) VALUES(?,?,?,?,?,?)')
        ->execute([$id,++$revision,$day,gmdate('c'),(int)$void,json_encode($values,JSON_FLAGS)]);
    // Re-read projected balances after this write under the same lock.
    // A replacement or correction cannot consume another order's stock.
    $lines = manualDetails($db,$row['orderId'])['items'] ?? [$row];
    $delta = [];
    foreach (json_decode($row['items'],true,16,JSON_THROW_ON_ERROR) as $i=>$item) {
        $sku = businessSku($lines[$item['index']]);
        foreach ([-1=>$old,1=>$values] as $factor=>$entry) {
            if (!$entry || $entry['void']) continue;
            $change = match ($row['orderStatus']) {
                'partial','delivered' => $entry['resalable'][$i],
                'returned' => $entry['resalable'][$i]-$item['quantity'],
                default => 0
            };
            $delta[$sku] = ($delta[$sku] ?? 0)+$factor*$change;
            if (isset($entry['replacements'][$i])) {
                $replacement = $entry['replacements'][$i]['sku'];
                $delta[$replacement] = ($delta[$replacement] ?? 0)-$factor*$item['quantity'];
            }
        }
    }
    foreach ($delta as $sku=>$change) {
        if ($change<0) checkStockReduction($db,$sku,$day,0);
    }
    return ['id'=>$id,'status'=>'completed','revision'=>$revision];
}

// Share one projection between stock validation and reporting. A partial
// delivery reserves all lines. A courier return already released them all.
function postedReturns(PDO $db): array
{
    $byOrder = [];
    if (!orderTableExists($db,'return_adjustments')) return [];
    $rows = $db->query("SELECT r.orderId,r.items,r.refund,a.payload,a.day
        FROM return_adjustments a JOIN return_cases r ON r.id=a.caseId
        WHERE r.status='completed' AND a.revision=(SELECT MAX(v.revision) FROM return_adjustments v WHERE v.caseId=a.caseId)
        ORDER BY a.day,a.caseId");
    foreach ($rows as $row) {
        $values = json_decode($row['payload'],true,16,JSON_THROW_ON_ERROR);
        if ($values['void']) continue;
        $items = json_decode($row['items'],true,16,JSON_THROW_ON_ERROR);
        $byOrder[$row['orderId']][] = $values + ['items'=>$items,'day'=>$row['day'],'refund'=>$row['refund']];
    }
    return $byOrder;
}

// Movement tuples are [product, day, priority, units, account, sale key, damaged].
// A return credits only lots from its own delivered line, never today's purchase price.
function orderMovements(array $order, array $returns): \Generator
{
    $status = $order['status'];
    $day = $order['eventDay'] ?? $order['placed'];
    $lines = $order['manual']['items'] ?? [$order];
    $delivered = $status==='delivered';
    $reserved = in_array($status,RESERVED_STATES,true);
    foreach ($lines as $index=>$line) {
        if ($reserved) yield [$line,$day,2,$line['quantity'],'reserve',null,0];
        elseif ($delivered || $status==='lost') {
            $key = $delivered && $returns ? $order['id'].':'.$index : null;
            yield [$line,$day,2,-$line['quantity'],$delivered?'cost':'loss',$key,0];
        }
    }
    // Rejected units that reached the shop damaged leave stock as a loss.
    foreach ($order['partialLosses'] ?? [] as $line) {
        yield [$line,$day,2,-$line['quantity'],'loss',null,0];
    }
    foreach ($returns as $case) {
        foreach ($case['items'] as $i=>$item) {
            $index = $item['index'];
            $line = $lines[$index];
            $good = $case['resalable'][$i];
            $damage = $item['quantity'] - $good;
            $date = $case['day'];
            if ($delivered) {
                // Same-day returns follow their source sale. Older sales can
                // replenish stock before the next day's sales and write-offs.
                yield [$line,max($date,$day),$date>$day?0:2,$good,'return',$order['id'].':'.$index,$damage];
            } elseif ($status==='partial' || $status==='returned') {
                if ($reserved) yield [$line,$date,2,-$item['quantity'],'reserve',null,0];
                if ($damage) yield [$line,$date,2,-$damage,'loss',null,0];
            }
            if (isset($case['replacements'][$i])) {
                yield [$case['replacements'][$i],$date,3,-$item['quantity'],'exchangeCost',null,0];
            }
        }
    }
}
