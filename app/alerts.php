<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// An order creates one notification, regardless of later workflow transitions.
// Only a deliberate acknowledgement needs storage on an existing installation.
function orderAlerts(PDO $db, string $actor, ?array $body): array
{
    if ($body !== null) {
        if ($_GET || count($body) !== 1 ||
            !(is_string($body['id'] ?? null) && preg_match('/^[A-Za-z0-9_-]{1,100}$/D', $body['id'])
            || is_int($body['through'] ?? null) && $body['through'] > 0)) {
            fail(422, 'অর্ডার বা বিজ্ঞপ্তির সীমা সঠিক নয়।');
        }
        return writeTransaction($db, function () use ($db, $actor, $body) {
            // Use the last row shown to this browser, not the newest row at write time.
            $single = isset($body['id']);
            $check = $db->prepare('SELECT 1 FROM orders WHERE '.($single ? 'id=?' : 'rowid=?'));
            $target = $body['id'] ?? $body['through'];
            $check->execute([$target]);
            if (!$check->fetchColumn()) fail(404, 'অর্ডারটি পাওয়া যায়নি।');
            $check->closeCursor();
            $db->exec('CREATE TABLE IF NOT EXISTS order_alert_reads (
                actor TEXT NOT NULL, orderId TEXT NOT NULL REFERENCES orders(id),
                PRIMARY KEY(actor,orderId)
            ) WITHOUT ROWID');
            $record = $db->prepare('INSERT OR IGNORE INTO order_alert_reads(actor,orderId)
                SELECT ?,id FROM orders WHERE '.($single ? 'id=?' : 'rowid<=?'));
            $record->execute([$actor,$target]);
            return alertSnapshot($db,$actor,null);
        });
    }

    $summary = $_GET === ['summary'=>'1'];
    $page = $_GET['page'] ?? '1';
    if (!$summary && (array_diff(array_keys($_GET),['page']) || !is_string($page)
        || !preg_match('/^[1-9][0-9]{0,7}$/D',$page))) {
        fail(422, 'সঠিক পৃষ্ঠা বেছে নিন।');
    }
    $db->beginTransaction();
    try {
        $data = alertSnapshot($db,$actor,$summary ? null : (int)$page);
        $db->commit();
        return $data;
    } catch (\Throwable $error) {
        $db->rollBack();
        throw $error;
    }
}

function alertSnapshot(PDO $db, string $actor, ?int $page): array
{
    $latest = (int)$db->query('SELECT MAX(rowid) FROM orders')->fetchColumn();
    $total = (int)$db->query('SELECT COUNT(*) FROM orders')->fetchColumn();
    $installed = orderTableExists($db,'order_alert_reads');
    $unread = $total;
    if ($installed) {
        $count = $db->prepare('SELECT COUNT(*) FROM order_alert_reads WHERE actor=?');
        $count->execute([$actor]);
        $unread = max(0, $total - (int)$count->fetchColumn());
    }
    $summary = compact('latest','total','unread');
    if ($page === null) return $summary;

    $pageSize = 10;
    $page = min($page, max(1, (int)ceil($total / $pageSize)));
    $seen = $installed ? 'EXISTS(SELECT 1 FROM order_alert_reads r WHERE r.actor=? AND r.orderId=o.id)' : '0';
    $query = $db->prepare("SELECT o.id,o.product,o.createdAt,o.status,$seen AS seen
        FROM orders o ORDER BY o.rowid DESC LIMIT ? OFFSET ?");
    $query->execute([ ...($installed ? [$actor] : []), $pageSize, ($page-1)*$pageSize ]);
    $orders = [];
    foreach ($query as $order) {
        $order['seen'] = (bool)$order['seen'];
        $orders[] = $order;
    }
    $adWarnings = campaignNotifications($db);
    return $summary + compact('page','pageSize','orders') + ($adWarnings ? ['adWarnings'=>$adWarnings] : []);
}
