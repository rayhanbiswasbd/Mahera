<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

const CLIENT_PAGE_SIZE = 20;

function salesReport(PDO $db, array $body): array
{
    $period = array_key_exists('period', $body) ? $body['period'] : 'month';
    $allowed = $period === 'custom' ? ['period','from','to'] : ['period'];
    if (array_diff(array_keys($body), $allowed)) fail(422, 'রিপোর্টের সময়সীমা যাচাই করুন।');
    $today = businessToday();
    $day = new \DateTimeImmutable($today, new \DateTimeZone('Asia/Dhaka'));
    $yesterday = $day->modify('-1 day')->format('Y-m-d');
    [$from,$to] = match ($period) {
        'today' => [$today,$today],
        'yesterday' => [$yesterday,$yesterday],
        'week' => [$day->modify('-6 days')->format('Y-m-d'),$today],
        'month' => [substr($today,0,7).'-01',$today],
        'custom' => [businessDate($body['from'] ?? null,$today),businessDate($body['to'] ?? null,$today)],
        default => fail(422, 'সময়সীমা বেছে নিন।')
    };
    if ($from > $to) fail(422, 'শেষ তারিখ শুরুর তারিখের আগে হতে পারে না।');

    // Compare adjacent inclusive calendar intervals. A range reaching beyond
    // the reporting boundary has no comparable full period.
    $start = new \DateTimeImmutable($from, $day->getTimezone());
    $length = $start->diff(new \DateTimeImmutable($to, $day->getTimezone()))->days + 1;
    $prior = $start->modify("-$length days")->format('Y-m-d');
    $previous = $prior < '1900-01-01' ? null : ['from'=>$prior,'to'=>$start->modify('-1 day')->format('Y-m-d')];

    $db->beginTransaction();
    try {
        $report = aggregateSales(businessOrders($db),$from,$to,$previous);
        $db->commit();
        return compact('today','period','from','to') + $report;
    } catch (\Throwable $error) {
        $db->rollBack();
        throw $error;
    }
}

function aggregateSales(iterable $orders, string $from, string $to, ?array $previous): array
{
    $empty = ['delivered'=>0,'quantity'=>0,'revenue'=>0];
    $blank = $empty + ['subtotal'=>0,'discount'=>0,'fee'=>0,'partial'=>0,'legacy'=>0];
    $totals = ['current'=>$blank,'previous'=>$blank];
    $first = $previous['from'] ?? $from;
    $channels = ['web'=>$empty,'manual'=>$empty];
    $zones = array_fill_keys(['inside','outside'],$empty + ['fee'=>0]);
    $days = $products = $variants = [];
    // Use the same current status and Dhaka delivery dates as the profit report.
    // Only aggregate named fields. Manual snapshots can also contain private notes.
    foreach ($orders as $row) {
        $date = $row['eventDay'] ?? $row['placed'];
        if ($date < $first || $date > $to || !in_array($row['status'], ['partial','delivered'], true)) continue;
        $which = $date < $from ? 'previous' : 'current';
        if (!$row['eventDay']) $totals[$which]['legacy']++;
        if ($row['status'] === 'partial') {
            $totals[$which]['partial']++;
            continue;
        }
        $totals[$which]['discount'] += $row['manual']['discount'] ?? $row['couponDiscount'];
        $totals[$which]['fee'] += $row['fee'];
        $units = 0;
        foreach ($row['manual']['items'] ?? [$row] as $line) {
            $slug = $line['slug'];
            $units += $line['quantity'];
            $value = $line['quantity'] * $line['unitPrice'];
            $totals[$which]['subtotal'] += $value;
            if ($which==='previous') continue;
            // Discounts are order-level. Product values use the price before discounts.
            $products[$slug] ??= ['slug'=>$slug,'product'=>$line['product'],'quantity'=>0,'subtotal'=>0];
            $products[$slug]['quantity'] += $line['quantity'];
            $products[$slug]['subtotal'] += $value;
            // Use the receipt's exact labels, including an empty size for unsized items.
            $variant = $line['variant'] ?? '';
            $size = $line['size'] ?? '';
            $key = json_encode([$slug,$variant,$size], JSON_THROW_ON_ERROR);
            $variants[$key] ??= ['slug'=>$slug,'product'=>$line['product'],'variant'=>$variant,
                'size'=>$size,'quantity'=>0,'subtotal'=>0];
            $variants[$key]['quantity'] += $line['quantity'];
            $variants[$key]['subtotal'] += $value;
        }
        $totals[$which]['delivered']++;
        $totals[$which]['quantity'] += $units;
        $totals[$which]['revenue'] += $row['total'];
        if ($which==='previous') continue;

        // Delivery fees and discounts belong to the whole receipt, not each product line.
        $zone = $row['zone'];
        $zones[$zone]['delivered']++;
        $zones[$zone]['quantity'] += $units;
        $zones[$zone]['revenue'] += $row['total'];
        $zones[$zone]['fee'] += $row['fee'];
        $src = $row['manual'] ? 'manual' : 'web';
        $days[$date] ??= ['date'=>$date] + $empty;
        $channels[$src]['delivered']++;
        $channels[$src]['quantity'] += $units;
        $channels[$src]['revenue'] += $row['total'];
        $days[$date]['delivered']++;
        $days[$date]['quantity'] += $units;
        $days[$date]['revenue'] += $row['total'];
    }
    krsort($days);
    usort($products, fn($a,$b)=>[$b['quantity'],$b['subtotal']] <=> [$a['quantity'],$a['subtotal']]);
    usort($variants, fn($a,$b)=>($b['quantity'] <=> $a['quantity']) ?: ($b['subtotal'] <=> $a['subtotal'])
        ?: strcmp($a['slug'],$b['slug']) ?: strcmp($a['variant'],$b['variant']) ?: strcmp($a['size'],$b['size']));
    $summary = $totals['current'];
    if ($previous !== null) $previous['summary'] = $totals['previous'];
    return compact('summary','products','previous','variants','zones') + $channels + ['days'=>array_values($days)];
}

function saveCustomerNote(PDO $db, string $phone, array $body): array
{
    $note = field($body,'note',0,500);
    $version = $body['version'] ?? null;
    if (!is_int($version) || $version < 0) fail(422,'নোটের সংস্করণ সঠিক নয়।');
    return writeTransaction($db, function () use ($db,$phone,$version,$note) {
        $exists = $db->prepare('SELECT 1 FROM orders WHERE phone=? LIMIT 1');
        $exists->execute([$phone]);
        if (!$exists->fetchColumn()) fail(404,'ক্রেতাকে পাওয়া যায়নি।');
        $db->exec('CREATE TABLE IF NOT EXISTS customer_notes (
            phone TEXT PRIMARY KEY, note TEXT NOT NULL, version INTEGER NOT NULL
        )');
        $read = $db->prepare('SELECT version FROM customer_notes WHERE phone=?');
        $read->execute([$phone]);
        if ((int)$read->fetchColumn() !== $version) fail(409,'অন্য কেউ নোটটি বদলেছেন। প্রোফাইল আবার খুলে নতুন নোট দেখুন।');
        // An empty note still gets a new version so an old tab cannot restore cleared text.
        $db->prepare('INSERT INTO customer_notes(phone,note,version) VALUES(?,?,1)
            ON CONFLICT(phone) DO UPDATE SET note=excluded.note, version=version+1')->execute([$phone,$note]);
        return ['note'=>$note,'version'=>$version+1];
    });
}

function customerDirectory(PDO $db, array $body): array
{
    $action = array_key_exists('action',$body) ? $body['action'] : 'list';
    $allowed = match ($action) {
        'list' => ['action','q','page','blacklisted','segment','sort'],
        'profile' => ['action','phone','page'],
        'note' => ['action','phone','note','version'],
        default => fail(422,'ক্রেতার অনুরোধ সঠিক নয়।')
    };
    if (array_diff(array_keys($body),$allowed)) fail(422,'ক্রেতার অনুরোধ সঠিক নয়।');
    $page = array_key_exists('page',$body) ? $body['page'] : 1;
    if (!is_int($page) || $page < 1 || $page > 10000000) fail(422,'পৃষ্ঠা নম্বর সঠিক নয়।');
    $pageSize = CLIENT_PAGE_SIZE;
    $offset = ($page-1)*$pageSize;
    $orderBy = 'c.latest DESC';

    if ($action === 'list') {
        $term = field($body+['q'=>''],'q',0,100);
        $number = digits($term);
        $compact = preg_replace('/[\s()-]+/u','',$number);
        if (preg_match('/^(?:\+?88)?(01[3-9]\d{8})$/D',$compact,$matches)) {
            $number = $matches[1];
        }
        $params = [mb_strtolower($term),$number];
        $match = 'HAVING MAX(instr(lower(name),?)>0 OR instr(phone,?)>0)';
        // Filter grouped phone histories before counting, ordering and paging.
        $segment = array_key_exists('segment',$body) ? $body['segment'] : '';
        $match .= match ($segment) {
            '' => '',
            'single' => ' AND COUNT(*)=1',
            'repeat' => " AND SUM(status='delivered')>=2",
            'returns' => " AND SUM(status='returned')>=1",
            'inactive' => " AND SUM(status='delivered')>=1 AND MAX(createdAt)<?",
            default => fail(422,'ক্রেতার ধরন বেছে নিন।')
        };
        if ($segment==='inactive') {
            // The first excluded day is 29 days ago, midnight in Dhaka.
            $today = new \DateTimeImmutable('today',new \DateTimeZone('Asia/Dhaka'));
            $params[] = gmdate('c',$today->modify('-29 days')->getTimestamp());
        }
        $sort = array_key_exists('sort',$body) ? $body['sort'] : 'recent';
        $orderBy = match ($sort) {
            'recent' => $orderBy,
            'spend' => 'c.purchased DESC, c.latest DESC',
            'delivered' => 'c.delivered DESC, c.latest DESC',
            'oldest' => 'o.createdAt, c.latest',
            default => fail(422,'ক্রেতার তালিকা সাজানোর নিয়ম বেছে নিন।')
        };
        $where = '';
        if (array_key_exists('blacklisted',$body)) {
            if (!is_bool($body['blacklisted'])) fail(422,'ব্ল্যাকলিস্ট ফিল্টার সঠিক নয়।');
            if ($body['blacklisted']) {
                $where = orderTableExists($db,'customer_blocks')
                    ? 'WHERE phone IN (SELECT phone FROM customer_blocks WHERE blocked=1)' : 'WHERE 0';
            }
        }
    } else {
        $phone = manualPhone($body);
        if ($action === 'note') return saveCustomerNote($db,$phone,$body);
        $params = [$phone];
        $where = 'WHERE phone=?';
        $match = '';
    }
    // Match any historical name but aggregate every order of the matched phone.
    $grouped = "WITH clients AS (
        SELECT phone, MAX(rowid) AS latest, COUNT(*) AS orders,
          SUM(status='delivered') AS delivered, SUM(status='returned') AS returned,
          SUM(CASE WHEN status='delivered' THEN total ELSE 0 END) AS purchased
        FROM orders $where GROUP BY phone $match
    ) ";
    $sql = "SELECT c.phone,o.name,o.createdAt AS lastOrder,c.orders,c.delivered,c.returned,c.purchased,
        ROUND(100.0*c.returned / NULLIF(c.delivered+c.returned,0),1) AS returnRate
        FROM clients c JOIN orders o ON o.rowid=c.latest ORDER BY $orderBy";
    $db->beginTransaction();
    try {
        if ($action === 'list') {
            $count = $db->prepare($grouped."SELECT COUNT(*) AS total, COALESCE(SUM(orders>1),0) AS repeatCount,
                COALESCE(SUM(purchased),0) AS purchased FROM clients");
            $count->execute($params);
            $summary = $count->fetch();
            $list = $db->prepare($grouped.$sql." LIMIT $pageSize OFFSET $offset");
            $list->execute($params);
            $clients = withCustomerFlags($db,$list->fetchAll());
            $result = compact('page','pageSize','clients') + $summary;
        } else {
            $list = $db->prepare($grouped.$sql);
            $list->execute($params);
            $client = $list->fetch();
            if (!$client) fail(404,'ক্রেতাকে পাওয়া যায়নি।');
            $client = withCustomerFlags($db,[$client])[0];
            $note = ['note'=>'','version'=>0];
            if (orderTableExists($db,'customer_notes')) {
                $read = $db->prepare('SELECT note,version FROM customer_notes WHERE phone=?');
                $read->execute($params);
                $note = $read->fetch() ?: $note;
            }
            $history = $db->prepare("SELECT id,createdAt,product,variant,size,quantity,status,total
                FROM orders WHERE phone=? ORDER BY rowid DESC LIMIT $pageSize OFFSET $offset");
            $history->execute($params);
            $orders = $history->fetchAll();
            $snapshots = manualSnapshots($db,array_column($orders,'id'));
            foreach ($orders as &$order) {
                $items = $snapshots[$order['id']]['items'] ?? null;
                $order['source'] = $items?'manual':'web';
                $order['items'] = $items ?: [array_intersect_key($order,array_flip(['product','variant','size','quantity']))];
                unset($order['product'],$order['variant'],$order['size'],$order['quantity']);
            }
            unset($order);
            $result = compact('page','pageSize','client','orders') + $note;
        }
        $db->commit();
        return $result;
    } catch (\Throwable $e) {
        $db->rollBack();
        throw $e;
    }
}
