<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

function stockControlEnabled(PDO $db): bool
{
    return orderTableExists($db,'stock_policy')
        && (bool)$db->query('SELECT enabled FROM stock_policy WHERE id=1')->fetchColumn();
}

function stockControl(PDO $db, ?array $body): array
{
    $read = static function () use ($db): array {
        $row = orderTableExists($db,'stock_policy')
            ? $db->query('SELECT enabled,version FROM stock_policy WHERE id=1')->fetch() : false;
        return ['enabled'=>(bool)($row['enabled'] ?? false),'version'=>$row['version'] ?? ''];
    };
    if ($body===null) return $read();
    if (array_diff(array_keys($body),['enabled','version']) || !is_bool($body['enabled'] ?? null)
        || !is_string($body['version'] ?? null)) fail(422,'স্টক নিয়ন্ত্রণের সেটিংস যাচাই করুন।');
    return writeTransaction($db,static function () use ($read,$db,$body) {
        if ($body['version']!==$read()['version']) fail(409,'সেটিংস বদলেছে। পেজটি রিফ্রেশ করুন।');
        $db->exec('CREATE TABLE IF NOT EXISTS stock_policy (
            id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL, version TEXT NOT NULL)');
        $db->prepare('INSERT INTO stock_policy(id,enabled,version) VALUES(1,?,?)
            ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled,version=excluded.version')
            ->execute([(int)$body['enabled'],bin2hex(random_bytes(16))]);
        return $read();
    });
}

// With auto control enabled, new orders hold quantities before confirmation.
// Confirmation replaces the hold with the existing reservation. Cancellation releases it.
function reserveNewStock(PDO $db, array &$stock): void
{
    $manual = orderTableExists($db,'manual_orders');
    $rows = $db->query("SELECT o.slug,o.variant,o.size,o.quantity,".($manual?'m.details':'NULL')." AS details
        FROM orders o ".($manual?'LEFT JOIN manual_orders m ON m.orderId=o.id':'')." WHERE o.status='new'");
    foreach ($rows as $row) {
        $lines = $row['details'] ? json_decode($row['details'],true,16,JSON_THROW_ON_ERROR)['items'] : [$row];
        foreach ($lines as $line) {
            $sku = businessSku($line);
            if (!empty($stock[$sku]['managed'])) {
                $stock[$sku]['reserved'] += $line['quantity'];
                $stock[$sku]['pending'] = ($stock[$sku]['pending'] ?? 0) + $line['quantity'];
            }
        }
    }
}

// Use the same FIFO and posted adjustments as the inventory ledger. An order
// alone is not evidence that this size has ever been inventoried.
function managedStock(PDO $db): array
{
    $qty = [];
    foreach (businessReport($db,[])['stock'] as $row) {
        if (!empty($row['managed'])) $qty[$row['sku']] = max(0,$row['available']);
    }
    return $qty;
}

// Called inside the existing immediate write transaction after receipt replay.
function requireAvailableStock(PDO $db, array $items): void
{
    if (!stockControlEnabled($db)) return;
    $qty = managedStock($db);
    foreach ($items as $item) {
        $sku = businessSku($item);
        if (!isset($qty[$sku])) continue;
        $qty[$sku] -= $item['quantity'];
        if ($qty[$sku]<0) fail(409,'বাছাই করা প্যাকেজ বা সাইজের পর্যাপ্ত স্টক নেই। পরিমাণ কমান বা পেজ রিফ্রেশ করে অন্যটি বাছুন।');
    }
}

function checkReopenedStock(PDO $db, string $id, string $before, string $after): void
{
    if (!in_array($before,['cancelled','returned','preorder'],true)
        || !in_array($after,['new','delivered','lost',...RESERVED_STATES],true)
        || !stockControlEnabled($db)) return;
    $q = $db->prepare('SELECT slug, variant, size, quantity FROM orders WHERE id=?');
    $q->execute([$id]);
    $items = [$q->fetch()];
    if (orderTableExists($db,'manual_orders')) {
        $q = $db->prepare('SELECT details FROM manual_orders WHERE orderId=?');
        $q->execute([$id]);
        if ($details=$q->fetchColumn()) $items = json_decode($details,true,16,JSON_THROW_ON_ERROR)['items'];
    }
    requireAvailableStock($db,$items);
}

// Public payload contains only selectable limits, indexed by current catalog position.
function storeStock(PDO $db, array $products): array
{
    if (!stockControlEnabled($db)) return [];
    $qty = managedStock($db);
    $limits = [];
    foreach ($products as $p) {
        foreach ($p['variants'] as $index=>$v) {
            $sizes = $v['needsSize'] ? $p['sizes'] : [''];
            $values = [];
            foreach ($sizes as $size) {
                $sku = businessSku(['slug'=>$p['slug'],'variant'=>$v['name'],'size'=>$size]);
                $values[] = isset($qty[$sku]) ? min(20,$qty[$sku]) : null;
            }
            if (array_filter($values,static fn($v)=>$v!==null)) $limits[$p['slug']][$index] = $values;
        }
    }
    return $limits;
}
