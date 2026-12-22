<?php
declare(strict_types=1);

namespace Mahera;

use DateTimeImmutable;
use PDO;

// Compare UTC receipt times with Dhaka midnights. These are ages of orders,
// not estimates of how long a specific courier or review stage has taken.
function watchRules(DateTimeImmutable $today): array
{
    $active = "('new','confirmed','rts','shipped','preorder')";
    return [
        'waitingReview' => ["o.status='new' AND o.createdAt < ?", [gmdate('c',$today->getTimestamp())]],
        'waitingDispatch' => ["o.status IN ('confirmed','rts') AND o.createdAt < ?",
            [gmdate('c',$today->modify('-1 day')->getTimestamp())]],
        'waitingDelivery' => ["o.status='shipped' AND o.createdAt < ?",
            [gmdate('c',$today->modify('-4 days')->getTimestamp())]],
        // Find peers across all open orders, then apply the list's other filters.
        'samePhone' => ["o.status IN $active AND o.phone IN (
            SELECT phone FROM orders WHERE status IN $active AND phone <> ''
            GROUP BY phone HAVING COUNT(*) > 1)", []],
    ];
}

function watchRulesForList(DateTimeImmutable $today, bool $scheduled, array $filters): array
{
    $rules = watchRules($today);
    $day = array_key_exists('workDate',$filters) ? $filters['workDate'] : '';
    if (($filters['work'] ?? '') === 'scheduledDay') {
        if (orderDay($day) === null || $day < '0001-01-01') fail(422, 'ফলোআপের তারিখ বেছে নিন।');
        $rules['scheduledDay'] = $scheduled ? ['f.dueDate = ?', [$day]] : ['0', []];
    } elseif ($day !== '') {
        fail(422, 'নির্দিষ্ট দিনের ফলোআপ বেছে নিন।');
    }
    return $rules;
}

// Called in the existing dashboard read transaction. Return only counts and dates.
function orderWatch(PDO $db, DateTimeImmutable $today, bool $scheduled): array
{
    $columns = $args = [];
    foreach (watchRules($today) as $key=>[$test,$params]) {
        $columns[] = "COUNT(*) FILTER (WHERE $test) AS $key";
        array_push($args,...$params);
    }
    $query = $db->prepare('SELECT '.implode(', ',$columns).' FROM orders o');
    $query->execute($args);
    $watch = $query->fetch(PDO::FETCH_ASSOC);
    $query->closeCursor();

    $days = [];
    for ($offset=0; $offset<7; ++$offset) {
        $date = $today->modify("+$offset days")->format('Y-m-d');
        $days[$date] = ['date'=>$date,'count'=>0];
    }
    if ($scheduled) {
        $counts = $db->prepare('SELECT f.dueDate, COUNT(*) AS n FROM order_followups f
            JOIN orders o ON o.id=f.orderId WHERE f.dueDate BETWEEN ? AND ? GROUP BY f.dueDate');
        $counts->execute([array_key_first($days),array_key_last($days)]);
        foreach ($counts as $row) {
            if (isset($days[$row['dueDate']])) $days[$row['dueDate']]['count'] = (int)$row['n'];
        }
    }
    return $watch + ['days'=>array_values($days)];
}
