<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Campaign tags are public, untrusted labels, never a source of order or pricing information.
function utmLabel(mixed $value): string
{
    if (!is_string($value) || strlen($value)>480) return '';
    $value = trim($value);
    if (!preg_match('/^[\p{L}\p{M}\p{N}_.&+() -]{1,120}$/uD',$value)) return '';
    if (preg_match('/^(?:\+?88)?01[3-9]\d{8}$/D',str_replace([' ','-'],'',digits($value)))) return '';
    return $value;
}

function recordUtm(PDO $db, string $id, mixed $input): void
{
    if (!is_array($input)) return;
    $tags = [];
    foreach (['source','medium','campaign','id','term','content'] as $key) {
        $tags[$key] = utmLabel($input[$key] ?? null);
    }
    if ($tags['source']==='' && $tags['campaign']==='' && $tags['id']==='') return;
    // The caller already owns the order transaction and only records a new checkout.
    $db->exec('CREATE TABLE IF NOT EXISTS order_utm (
        orderId TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
        source TEXT NOT NULL, medium TEXT NOT NULL, campaign TEXT NOT NULL, campaignId TEXT NOT NULL,
        term TEXT NOT NULL, content TEXT NOT NULL
    )');
    $db->prepare('INSERT INTO order_utm (orderId,source,medium,campaign,campaignId,term,content)
        VALUES (?,?,?,?,?,?,?)')->execute([$id,...array_values($tags)]);
}

// Group by order placement date in Dhaka, then use each order's current status.
// Delivered value includes shipping and discounts, before any later refunds.
function utmGroups(PDO $db, string $from, string $to, bool $idsOnly): array
{
    if (!orderTableExists($db,'order_utm')) return [];
    $group = $idsOnly ? 'u.campaignId' : 'u.source, u.medium, u.campaign, u.campaignId, u.term, u.content';
    $settled = orderTableExists($db,'partial_deliveries');
    $join = $settled ? "LEFT JOIN partial_deliveries p ON p.orderId=o.id AND o.status='partial'" : '';
    $delivered = $settled ? "(o.status='delivered' OR p.orderId IS NOT NULL)" : "o.status='delivered'";
    $amount = $settled ? 'COALESCE(p.total,o.total)' : 'o.total';
    $query = $db->prepare("SELECT $group, COUNT(*) AS orders,
        SUM($delivered) AS delivered, SUM(o.status='cancelled') AS cancelled,
        SUM(CASE WHEN $delivered THEN $amount ELSE 0 END) AS revenue
        FROM order_utm u JOIN orders o ON o.id=u.orderId $join
        WHERE o.createdAt>=? AND o.createdAt<? ".($idsOnly?"AND u.campaignId<>'' ":"")."
        GROUP BY $group ORDER BY revenue DESC, orders DESC, $group");
    $query->execute([orderDay($from),orderDay($to,true)]);
    return $query->fetchAll(PDO::FETCH_ASSOC);
}

function utmCampaigns(PDO $db, string $from, string $to): array
{
    $campaigns = [];
    foreach (utmGroups($db,$from,$to,true) as $row) {
        $id = $row['campaignId'];
        unset($row['campaignId']);
        $campaigns[$id] = $row;
    }
    return $campaigns;
}

function utmReport(PDO $db, array $body): array
{
    if (array_diff(array_keys($body),['from','to'])) fail(422,'রিপোর্টের সময়সীমা যাচাই করুন।');
    $today = businessToday();
    $from = businessDate($body['from'] ?? (new \DateTimeImmutable($today))->modify('-6 days')->format('Y-m-d'),$today);
    $to = businessDate($body['to'] ?? $today,$today);
    if ($to<$from) fail(422,'শেষ তারিখ শুরুর আগে হতে পারে না।');
    $rows = utmGroups($db,$from,$to,false);
    return compact('today','from','to','rows');
}
