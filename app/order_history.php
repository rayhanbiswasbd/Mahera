<?php
declare(strict_types=1);

namespace Mahera;

use PDO;
use Throwable;

// Match the web order list, where a missing stage on a new order means processing.
function historyReviewStage(string $status, ?string $stage): string
{
    return match ($status) {
        'new' => $stage ?? 'processing',
        'cancelled' => 'cancelled',
        default => 'approved',
    };
}

// Called inside the order writer's transaction. A single review may change both fields.
function recordOrderHistory(PDO $db, string $id, string $source, ?string $fromStatus, string $toStatus,
    ?string $fromStage = null, ?string $toStage = null): void
{
    if ($source === 'review') {
        $fromStage = historyReviewStage($fromStatus, $fromStage);
        $toStage = historyReviewStage($toStatus, $toStage);
    }
    if ($fromStatus === $toStatus && $fromStage === $toStage) return;

    $db->exec('CREATE TABLE IF NOT EXISTS order_history (
        id INTEGER PRIMARY KEY, orderId TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        at TEXT NOT NULL, source TEXT NOT NULL, fromStatus TEXT, toStatus TEXT NOT NULL,
        fromStage TEXT, toStage TEXT
    );
    CREATE INDEX IF NOT EXISTS order_history_by_order ON order_history(orderId,id)');
    // Reuse the exact receipt time for creation. Later events date the local change.
    $db->prepare('INSERT INTO order_history (orderId,at,source,fromStatus,toStatus,fromStage,toStage)
        SELECT id,COALESCE(?,createdAt),?,?,?,?,? FROM orders WHERE id=?')
        ->execute([$fromStatus === null ? null : gmdate('c'), $source, $fromStatus, $toStatus, $fromStage, $toStage, $id]);
}

function orderHistory(PDO $db, array $body): array
{
    $id = field($body, 'id', 1, 100);
    if (count($body) !== 1) fail(422, 'শুধু অর্ডার নম্বর দিন।');

    // Read the status and its history from one snapshot, including on pre-history stores.
    $db->beginTransaction();
    try {
        $find = $db->prepare('SELECT id,createdAt,status FROM orders WHERE id=?');
        $find->execute([$id]);
        $order = $find->fetch();
        $find->closeCursor();
        if (!$order) fail(404, 'অর্ডারটি পাওয়া যায়নি।');
        $events = [];
        if (orderTableExists($db, 'order_history')) {
            $query = $db->prepare('SELECT at,source,fromStatus,toStatus,fromStage,toStage
                FROM order_history WHERE orderId=? ORDER BY id DESC');
            $query->execute([$id]);
            $events = $query->fetchAll();
        }
        $db->commit();
    } catch (Throwable $error) {
        $db->rollBack();
        throw $error;
    }
    // A legacy order remains partial when its first recorded event is a transition.
    $legacy = !$events || end($events)['fromStatus'] !== null;
    return $order + compact('legacy', 'events');
}
