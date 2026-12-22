<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// CSV statements are UTF-8, one record per line. Never round an amount to make it match.
function statementAmount(string $value): ?int
{
    $value = digits($value);
    if (!preg_match('/^[0-9]{1,10}(?:\.0{1,2})?$/D', $value) || (int)$value > 1000000000) return null;
    return (int)$value;
}

function statementRows(mixed $csv): array
{
    if (!is_string($csv) || strlen($csv) > 131072 || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $csv)) {
        fail(422,'সর্বোচ্চ ১২৮ কেবির UTF-8 CSV দিন।');
    }
    $csv = preg_replace('/^\xEF\xBB\xBF/', '', $csv);
    $header = null;
    $rows = [];
    foreach (preg_split('/\r\n?|\n/', $csv) as $index => $text) {
        if (trim($text) === '') continue;
        $line = $index + 1;
        // Reject malformed quoting instead of silently merging a broken record with the next.
        if (strlen($text) > 1024 || !preg_match('/^(?:"(?:[^"]++|"")*"|[^",]*)(?:,(?:"(?:[^"]++|"")*"|[^",]*))*$/D', $text)) {
            fail(422,"CSV-এর $line নম্বর লাইনের ফরম্যাট যাচাই করুন।");
        }
        $cells = array_map(static fn($s) => preg_replace('/^\s+|\s+$/u', '', $s), str_getcsv($text, ',', '"', ''));
        if ($header === null) {
            $header = array_map('strtolower',$cells);
            if ($header !== ['invoice','amount','fee'] && $header !== ['invoice','amount','fee','reference']) {
                fail(422,'প্রথম লাইনে invoice,amount,fee বা invoice,amount,fee,reference লিখুন।');
            }
            continue;
        }
        if (count($rows) >= 250) fail(422,'একবারে সর্বোচ্চ ২৫০টি পেমেন্ট দিন।');
        if (count($cells) < 3 || count($cells) > count($header)) {
            fail(422,"CSV-এর $line নম্বর লাইনের কলামগুলো যাচাই করুন।");
        }
        [$invoice,$net,$charge] = $cells;
        $reference = ($cells[3] ?? '') !== '' ? $cells[3] : 'CSV-'.$invoice;
        $amount = statementAmount($net);
        $fee = statementAmount($charge);
        $rows[] = compact('line','invoice','amount','fee','reference');
    }
    if (!$rows) fail(422,'শিরোনামের নিচে অন্তত একটি পেমেন্ট দিন।');
    return $rows;
}

// Read and confirm use the same receivables as the payment screen, including
// advances, prior receipts, fees and reversals, independent of the visible month.
function statementPreview(PDO $db, string $date, array $rows): array
{
    $orders = array_column(businessReport($db,[])['orders'], null, 'id');
    $counts = array_count_values(array_column($rows,'invoice'));
    $exists = $db->prepare('SELECT 1 FROM orders WHERE id=?');
    $references = orderTableExists($db,'business_entries') ? $db->prepare(
        'SELECT e.payload FROM business_entries e WHERE e.paymentOrder=?
         AND NOT EXISTS (SELECT 1 FROM business_entries v WHERE v.reverses=e.id)'
    ) : null;
    $ready = $amount = $fee = 0;
    foreach ($rows as &$row) {
        $id = $row['invoice'];
        $order = $orders[$id] ?? null;
        $row['due'] = $order['due'] ?? null;
        $total = $row['amount'] + $row['fee'];
        $row['difference'] = $row['amount'] !== null && $row['fee'] !== null && $order
            ? $total - $order['due'] : null;
        if (!$id || mb_strlen($id)>100 || mb_strlen($row['reference'])>100 ||
            $row['amount']===null || $row['fee']===null || !$total) {
            $state = 'invalid';
        } elseif ($counts[$id]>1) {
            $state = 'duplicate';
        } elseif (!$order) {
            $exists->execute([$id]);
            $state = $exists->fetchColumn() ? 'undelivered' : 'unknown';
        } elseif ($order['status']!=='delivered') {
            $state = 'undelivered';
        } elseif ($order['date']>$date) {
            $state = 'early';
        } elseif ($order['due']<=0) {
            $state = 'settled';
        } else {
            $state = $row['difference']===0 ? 'ready' : 'mismatch';
            if ($references && ($order['paid'] || $order['fees'])) {
                $references->execute([$id]);
                foreach ($references as $entry) {
                    if (json_decode($entry['payload'],true,16,JSON_THROW_ON_ERROR)['reference']===$row['reference']) {
                        $state = 'reference';
                        break;
                    }
                }
            }
        }
        $row['state'] = $state;
        if ($state==='ready') {
            $ready++;
            $amount += $row['amount'];
            $fee += $row['fee'];
        }
    }
    unset($row);
    $token = hash('sha256',json_encode([$date,$rows],JSON_FLAGS));
    return compact('date','rows','ready','amount','fee','token');
}

function reconcileCourier(PDO $db, array $body): array
{
    $action = $body['action'] ?? null;
    if (!in_array($action,['preview','confirm'],true) ||
        array_diff(array_keys($body), $action==='preview' ? ['action','date','csv'] : ['action','date','csv','token','requestId'])) {
        fail(422,'হিসাব মেলানোর অনুরোধটি যাচাই করুন।');
    }
    $date = businessDate($body['date'] ?? null,businessToday());
    $rows = statementRows($body['csv'] ?? null);
    if ($action==='preview') {
        $db->beginTransaction();
        try {
            return statementPreview($db,$date,$rows);
        } finally {
            $db->rollBack();
        }
    }

    $request = $body['requestId'] ?? null;
    $token = $body['token'] ?? null;
    if (!is_string($request) || !preg_match('/^[a-f0-9]{32}$/D',$request) ||
        !is_string($token) || !preg_match('/^[a-f0-9]{64}$/D',$token)) {
        fail(422,'জমা দেওয়ার আগে হিসাব মিলিয়ে নিন।');
    }
    $fingerprint = hash('sha256',json_encode([$date,$body['csv'],$token],JSON_FLAGS));
    return writeTransaction($db, function () use ($db,$date,$rows,$request,$token,$fingerprint) {
        // Retain only the receipt for a retry. The original statement and skipped rows stay out of storage.
        $db->exec('CREATE TABLE IF NOT EXISTS courier_reconciliations (
            requestId TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, posted INTEGER NOT NULL
        )');
        $find = $db->prepare('SELECT fingerprint,posted FROM courier_reconciliations WHERE requestId=?');
        $find->execute([$request]);
        if ($old = $find->fetch()) {
            if ($fingerprint !== $old['fingerprint']) fail(409,'এই অনুরোধে অন্য হিসাব জমা হয়েছে।');
            return ['posted'=>$old['posted']];
        }
        $preview = statementPreview($db,$date,$rows);
        if ($preview['token'] !== $token) fail(409,'হিসাব বদলেছে। আবার মিলিয়ে নিন।');
        if (!$preview['ready']) fail(409,'জমা দেওয়ার মতো কোনো পেমেন্ট মেলেনি।');
        foreach ($preview['rows'] as $row) {
            if ($row['state']!=='ready') continue;
            appendBusinessEntry($db,[
                'kind'=>'payment', 'requestId'=>bin2hex(random_bytes(16)), 'date'=>$date,
                'orderId'=>$row['invoice'], 'amount'=>$row['amount'], 'fee'=>$row['fee'],
                'reference'=>$row['reference'], 'note'=>'কুরিয়ার CSV · '.substr($request,0,10).' · লাইন '.$row['line']
            ]);
        }
        $db->prepare('INSERT INTO courier_reconciliations(requestId,fingerprint,posted) VALUES(?,?,?)')
            ->execute([$request,$fingerprint,$preview['ready']]);
        return ['posted'=>$preview['ready']];
    });
}
