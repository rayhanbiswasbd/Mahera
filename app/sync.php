<?php
declare(strict_types=1);

namespace Mahera;

use DateTimeImmutable;
use DateTimeZone;
use PDO;
use Throwable;

// Each webhook secret is shown just once. Disconnect also revokes callbacks.
function steadfastTokenHash(PDO $db): ?string
{
    if (!$db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='steadfast_webhook'")->fetchColumn()) {
        return null;
    }
    return $db->query('SELECT tokenHash FROM steadfast_webhook WHERE id=1')->fetchColumn() ?: null;
}

function steadfastTokenSet(PDO $db): bool
{
    return steadfastTokenHash($db) !== null;
}

function steadfastRevokeToken(PDO $db): void
{
    if (steadfastTokenSet($db)) {
        $db->exec('DELETE FROM steadfast_webhook WHERE id=1');
    }
}

function steadfastToken(PDO $db): array
{
    steadfastRequireHttps();
    return writeTransaction($db, function () use ($db) {
        if (!steadfastAccount($db)) {
            fail(409, 'প্রথমে Steadfast অ্যাকাউন্ট যুক্ত করুন।');
        }
        $token = bin2hex(random_bytes(32));
        $db->exec('CREATE TABLE IF NOT EXISTS steadfast_webhook (
            id INTEGER PRIMARY KEY CHECK(id=1), tokenHash TEXT NOT NULL
        )');
        $db->prepare('INSERT INTO steadfast_webhook(id, tokenHash) VALUES(1, ?)
            ON CONFLICT(id) DO UPDATE SET tokenHash=excluded.tokenHash')->execute([hash('sha256', $token)]);
        return ['token'=>$token];
    });
}

function steadfastRequireHttps(): void
{
    if ((empty($_SERVER['HTTPS']) || $_SERVER['HTTPS'] === 'off')
        && !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1','::1'], true)) {
        fail(403, 'Steadfast সেটআপের জন্য HTTPS ব্যবহার করুন।');
    }
}

// Keep parcel history separate from store settings and compatible with older installations.
function steadfastSyncTable(PDO $db): void
{
    $db->exec('CREATE TABLE IF NOT EXISTS steadfast_sync (
        orderId TEXT PRIMARY KEY REFERENCES orders(id),
        eventMicros INTEGER NOT NULL DEFAULT 0,
        nextPoll INTEGER NOT NULL DEFAULT 0
    )');
}

const STEADFAST_ORDER_STATES = [
    'in_review'=>'confirmed', 'pending'=>'shipped', 'hold'=>'shipped',
    'delivered'=>'delivered', 'partial_delivered'=>'partial', 'cancelled'=>'cancelled',
    'delivered_approval_pending'=>null, 'partial_delivered_approval_pending'=>null,
    'cancelled_approval_pending'=>null, 'unknown_approval_pending'=>null,
    'exceptional'=>null, 'unknown'=>null,
];
const STEADFAST_FINAL = ['delivered','partial_delivered','cancelled'];

// The caller holds a short BEGIN IMMEDIATE transaction. Never do network I/O here.
function steadfastApplyState(PDO $db, string $id, string $status, ?int $eventMicros = null): bool
{
    if (!array_key_exists($status, STEADFAST_ORDER_STATES)) {
        fail(409, 'অপরিচিত কুরিয়ার স্ট্যাটাস। মার্চেন্ট প্যানেলে যাচাই করুন।');
    }
    steadfastSyncTable($db);
    $read = $db->prepare('SELECT o.status, s.deliveryStatus, s.state, c.eventMicros FROM orders o
        JOIN steadfast_shipments s ON s.orderId=o.id LEFT JOIN steadfast_sync c ON c.orderId=o.id
        WHERE o.id=?');
    $read->execute([$id]);
    $row = $read->fetch();
    if (!$row) {
        fail(404, 'পার্সেল পাওয়া যায়নি।');
    }
    if ($eventMicros !== null && $eventMicros <= (int)$row['eventMicros']) {
        return false;
    }
    $before = $row['deliveryStatus'];
    // Never downgrade a final outcome or move a parcel back to initial review.
    if ((in_array($before, STEADFAST_FINAL, true) && $before !== $status)
        || ($status === 'in_review' && $before && $before !== 'in_review')) {
        return false;
    }
    $next = STEADFAST_ORDER_STATES[$status];
    $current = $row['status'];
    // A repeat transit scan must not undo a return or cancellation requested by staff.
    $move = $next && $next !== $current && !in_array($current, ['delivered','partial','cancelled','returned','lost'], true)
        && !($next === 'confirmed' && in_array($current, ['rts','shipped'], true))
        && !(in_array($current, ['pending_return','pending_cancel'], true) && !in_array($status, STEADFAST_FINAL, true));
    if ($move) {
        $db->prepare('UPDATE orders SET status=? WHERE id=?')->execute([$next, $id]);
        recordBusinessDate($db,$id,$next);
        recordOrderHistory($db,$id,'courier',$current,$next);
    }
    $db->prepare("UPDATE steadfast_shipments SET state='booked', deliveryStatus=? WHERE orderId=?")
        ->execute([$status, $id]);
    $db->prepare('INSERT INTO steadfast_sync(orderId,eventMicros,nextPoll) VALUES(?,?,?)
        ON CONFLICT(orderId) DO UPDATE SET nextPoll=excluded.nextPoll,
        eventMicros=MAX(steadfast_sync.eventMicros,excluded.eventMicros)')
        ->execute([$id, $eventMicros ?? 0, time()+60]);
    return $move || $before !== $status || $row['state'] !== 'booked';
}

function steadfastEventTime(mixed $value): int
{
    if (is_string($value) && preg_match('/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:?\d\d)?$/D', $value)) {
        try {
            $date = new DateTimeImmutable($value, new DateTimeZone('Asia/Dhaka'));
            if (!DateTimeImmutable::getLastErrors() && $date->getTimestamp() > 0 && $date->getTimestamp() <= time()+300) {
                return (int)$date->format('Uu');
            }
        } catch (Throwable) {
            // Invalid provider time. Do not allow a bad value to suppress future events.
        }
    }
    fail(422, 'স্ট্যাটাসের সময় সঠিক নয়।');
}

function steadfastWebhook(PDO $db, string $storage): array
{
    steadfastRequireHttps();
    $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    $hash = steadfastTokenHash($db);
    if (!$hash || !preg_match('/^Bearer ([0-9a-f]{64})$/iD', $auth, $match)
        || !hash_equals($hash, hash('sha256', $match[1]))) {
        fail(401, 'ওয়েবহুক অনুমোদিত নয়।');
    }
    $body = requestBody();
    $id = steadfastOrderId(['id'=>$body['invoice'] ?? null]);
    $cid = $body['consignment_id'] ?? null;
    $status = steadfastDeliveryStatus($body['status'] ?? null);
    if ((!is_int($cid) && !is_string($cid)) || !preg_match('/^[1-9][0-9]{0,29}$/D', (string)$cid)
        || !$status || !array_key_exists($status, STEADFAST_ORDER_STATES)
        || !is_numeric($body['cod_amount'] ?? null) || $body['cod_amount'] < 0) {
        fail(422, 'কুরিয়ারের তথ্য সঠিক নয়।');
    }
    $time = steadfastEventTime($body['updated_at'] ?? null);
    writeTransaction($db, function () use ($db, $id, $cid, $status, $time, $hash) {
        // Recheck the active token atomically with the update after a possible rotation.
        if (!hash_equals($hash, steadfastTokenHash($db) ?? '') || !steadfastAccount($db)) {
            fail(401, 'ওয়েবহুক অনুমোদিত নয়।');
        }
        $shipment = steadfastShipment($db, $id);
        if (!$shipment || $shipment['state'] !== 'booked') {
            fail(404, 'এই ইনভয়েসের বুকিং পাওয়া যায়নি।');
        }
        // Only a previously verified invoice lookup can produce a booked shipment
        // without a CID. Bind the first authenticated event once, under the same lock.
        if ($shipment['consignmentId'] === null) {
            $alreadyBound = $db->prepare('SELECT 1 FROM steadfast_shipments WHERE consignmentId=?');
            $alreadyBound->execute([(string)$cid]);
            if ($alreadyBound->fetchColumn()) {
                fail(409, 'কনসাইনমেন্ট আইডি অন্য অর্ডারের সঙ্গে যুক্ত।');
            }
            $db->prepare('UPDATE steadfast_shipments SET consignmentId=? WHERE orderId=?')
                ->execute([(string)$cid, $id]);
        } elseif ($shipment['consignmentId'] !== (string)$cid) {
            fail(409, 'ইনভয়েস ও কনসাইনমেন্ট আইডি মিলছে না।');
        }
        // Amounts in callbacks are not authoritative for the order's recorded price or COD.
        steadfastApplyState($db, $id, $status, $time);
    });
    return ['status'=>'success'];
}

// Claim due rows before releasing the lock so concurrent dashboards share the cooldown.
function steadfastNextPoll(PDO $db): ?string
{
    return writeTransaction($db, function () use ($db) {
        steadfastSyncTable($db);
        $query = $db->prepare("SELECT s.orderId FROM steadfast_shipments s
            LEFT JOIN steadfast_sync c ON c.orderId=s.orderId
            WHERE (s.state='booked' OR s.startedAt < ?)
              AND COALESCE(c.nextPoll,0) <= CAST(? AS INTEGER)
              AND (c.orderId IS NULL OR COALESCE(s.deliveryStatus,'') NOT IN ('delivered','partial_delivered','cancelled'))
            ORDER BY COALESCE(c.nextPoll,0), s.rowid LIMIT 1");
        $query->execute([time()-60, time()]);
        $id = $query->fetchColumn();
        if (!$id) {
            return null;
        }
        $db->prepare('INSERT INTO steadfast_sync(orderId,nextPoll) VALUES(?,?)
            ON CONFLICT(orderId) DO UPDATE SET nextPoll=excluded.nextPoll')->execute([$id, time()+60]);
        return $id;
    });
}

function steadfastPoll(PDO $db, string $storage, callable $send): array
{
    $checked = $changed = $failed = 0;
    if (steadfastAccount($db)) {
        $start = microtime(true);
        while ($checked < 3 && microtime(true)-$start < 3 && ($id = steadfastNextPoll($db))) {
            $checked++;
            try {
                $result = steadfastStatus($db, $storage, ['id'=>$id], $send, true);
                $changed += (int)$result['changed'];
            } catch (RequestError $e) {
                $failed++;
                if ($e->getCode() !== 409) {
                    break;
                }
            }
        }
    }
    return compact('checked','changed','failed');
}
