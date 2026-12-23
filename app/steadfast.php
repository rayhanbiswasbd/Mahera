<?php
declare(strict_types=1);

namespace Mahera;

use PDO;
use RuntimeException;
use Throwable;

// Only this transport contacts the courier. Never follow redirects with merchant headers.
function steadfastHttp(string $path, array $keys, ?array $payload = null, bool $background = false): array
{
    if (!extension_loaded('curl')) {
        fail(503, 'সার্ভারে PHP cURL চালু করুন।');
    }
    $ch = curl_init('https://portal.packzy.com/api/v1/' . $path);
    $options = [
        CURLOPT_HTTPHEADER => [
            'Accept: application/json', 'Content-Type: application/json',
            'Api-Key: ' . $keys['apiKey'], 'Secret-Key: ' . $keys['secretKey'],
        ],
        CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => $background ? 2 : 7, CURLOPT_TIMEOUT => $background ? 3 : 20,
        CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2,
    ];
    if (PHP_OS_FAMILY === 'Windows' && defined('CURLSSLOPT_NATIVE_CA')) {
        $options[CURLOPT_SSL_OPTIONS] = CURLSSLOPT_NATIVE_CA;
    }
    if ($payload !== null) {
        $options[CURLOPT_POSTFIELDS] = json_encode($payload, JSON_FLAGS);
    }
    if (!curl_setopt_array($ch, $options)) {
        fail(503, 'Steadfast সংযোগ প্রস্তুত করা যায়নি।');
    }
    $raw = curl_exec($ch);
    if ($raw === false) {
        // DNS, connection and certificate failures happen before delivery of the request.
        if (in_array(curl_errno($ch), [CURLE_COULDNT_RESOLVE_HOST, CURLE_COULDNT_CONNECT,
            CURLE_SSL_CONNECT_ERROR, CURLE_SSL_CACERT], true)) {
            fail(503, 'Steadfast সার্ভারের সঙ্গে নিরাপদ সংযোগ হয়নি। নেটওয়ার্ক ও সার্টিফিকেট পরীক্ষা করুন।');
        }
        throw new RuntimeException('Courier result unavailable');
    }
    $http = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    // A proxy can return HTML or no body on a temporary failure. Preserve the
    // status only for read-only fraud lookups, never for shipment bookings.
    if (str_starts_with($path, 'fraud_check/score/') &&
        ($http === 408 || $http === 429 || ($http >= 500 && $http < 600))) {
        return ['http'=>$http, 'body'=>[]];
    }
    $body = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
    if (!is_array($body)) {
        throw new RuntimeException('Invalid courier response');
    }
    return ['http'=>$http, 'body'=>$body];
}

// No migration or write on storefront requests. Existing databases gain two private
// tables only on the first verified account save, without changing the CMS revision.
function steadfastInstalled(PDO $db): bool
{
    return (bool)$db->query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='steadfast_account'")->fetchColumn();
}

function steadfastAccount(PDO $db): ?string
{
    if (!steadfastInstalled($db)) {
        return null;
    }
    return $db->query('SELECT credentials FROM steadfast_account WHERE id=1')->fetchColumn() ?: null;
}

function steadfastKey(string $storage, bool $create): string
{
    return credentialKey($storage.'/steadfast.key', $create);
}

function credentialKey(string $file, bool $create): string
{
    if (!extension_loaded('openssl')) {
        fail(503, 'সার্ভারে PHP OpenSSL চালু করুন।');
    }
    if ($create && !is_file($file)) {
        $handle = @fopen($file, 'xb');
        if (!$handle) {
            fail(503, 'ব্যক্তিগত স্টোরেজে লেখার অনুমতি পরীক্ষা করুন।');
        }
        try {
            if (fwrite($handle, random_bytes(32)) !== 32) {
                throw new RuntimeException('Private storage unavailable');
            }
        } finally {
            fclose($handle);
        }
    }
    $key = @file_get_contents($file);
    if ($key === false || strlen($key) !== 32) {
        fail(503, 'ব্যক্তিগত কী ফাইল পাওয়া যায়নি। ব্যাকআপ পরীক্ষা করুন।');
    }
    return $key;
}

function steadfastCredentials(PDO $db, string $storage): array
{
    $encoded = steadfastAccount($db);
    if ($encoded === null) {
        fail(409, 'প্রথমে Steadfast সেটিংসে অ্যাকাউন্ট যুক্ত করুন।');
    }
    $sealed = base64_decode($encoded, true);
    $key = steadfastKey($storage, false);
    if ($sealed === false || strlen($sealed) <= 28) {
        fail(503, 'Steadfast কী আবার সেভ করুন।');
    }
    $plain = openssl_decrypt(substr($sealed, 28), 'aes-256-gcm', $key, OPENSSL_RAW_DATA,
        substr($sealed, 0, 12), substr($sealed, 12, 16));
    if ($plain === false) {
        fail(503, 'Steadfast কী আবার সেভ করুন।');
    }
    return json_decode($plain, true, 4, JSON_THROW_ON_ERROR);
}

function steadfastCode(array $reply): int
{
    return $reply['http'] === 200 ? (int)($reply['body']['status'] ?? 0) : $reply['http'];
}

function steadfastRefusal(int $code): never
{
    match ($code) {
        401 => fail(422, 'Steadfast API Key বা Secret Key সঠিক নয়।'),
        403 => fail(422, 'Steadfast অ্যাকাউন্টের অনুমতি ও সক্রিয়তা পরীক্ষা করুন।'),
        429 => fail(429, 'Steadfast-এর অনুরোধসীমা শেষ। কিছুক্ষণ পর আবার চেষ্টা করুন।'),
        400, 422 => fail(422, 'Steadfast অনুরোধ গ্রহণ করেনি। নাম, ফোন, ঠিকানা ও টাকার পরিমাণ পরীক্ষা করুন।'),
        default => fail(502, 'Steadfast থেকে সঠিক উত্তর পাওয়া যায়নি। পরে আবার যাচাই করুন।'),
    };
}

function steadfastSettings(PDO $db, string $storage, ?array $body, callable $send): array
{
    if ($body === null) {
        return ['configured'=>steadfastAccount($db) !== null, 'webhookEnabled'=>steadfastTokenSet($db)];
    }
    steadfastRequireHttps();
    if ($body === ['action'=>'disconnect']) {
        if (steadfastInstalled($db)) {
            writeTransaction($db, function () use ($db) {
                steadfastRevokeToken($db);
                $db->exec('DELETE FROM steadfast_account WHERE id=1');
            });
        }
        return ['configured'=>false, 'webhookEnabled'=>false];
    }
    $verify = $body === ['action'=>'verify'];
    $keys = $verify ? steadfastCredentials($db, $storage) : $body;
    foreach (['apiKey','secretKey'] as $name) {
        if (count($keys) !== 2 || !is_string($keys[$name] ?? null) || !preg_match('/^[!-~]{1,512}$/D', $keys[$name])) {
            fail(422, 'API Key ও Secret Key দুটোই সঠিকভাবে দিন।');
        }
    }
    throttle($db, 'steadfast-check', 8, 300);
    try {
        $reply = $send('get_balance', $keys);
    } catch (RequestError $e) {
        throw $e;
    } catch (Throwable) {
        fail(502, 'Steadfast সংযোগ যাচাই করা যায়নি। সেভ করা কী বদলায়নি।');
    }
    $code = steadfastCode($reply);
    if ($code !== 200 || !is_numeric($reply['body']['current_balance'] ?? null)) {
        steadfastRefusal($code);
    }
    if (!$verify) {
        writeTransaction($db, function () use ($db, $storage, $keys) {
            // A newly saved set of credentials can belong to another merchant.
            steadfastRevokeToken($db);
            $key = steadfastKey($storage, true);
            $iv = random_bytes(12);
            $encrypted = openssl_encrypt(json_encode($keys, JSON_FLAGS), 'aes-256-gcm', $key,
                OPENSSL_RAW_DATA, $iv, $tag);
            if ($encrypted === false || strlen($tag) !== 16) {
                throw new RuntimeException('Encryption unavailable');
            }
            $db->exec("CREATE TABLE IF NOT EXISTS steadfast_account (
                id INTEGER PRIMARY KEY CHECK(id=1), credentials TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS steadfast_shipments (
                orderId TEXT PRIMARY KEY REFERENCES orders(id),
                state TEXT NOT NULL CHECK(state IN ('pending','unknown','booked')),
                startedAt INTEGER NOT NULL, consignmentId TEXT, trackingCode TEXT, deliveryStatus TEXT
            )");
            $db->prepare('INSERT INTO steadfast_account(id, credentials) VALUES(1, ?)
                ON CONFLICT(id) DO UPDATE SET credentials=excluded.credentials')
                ->execute([base64_encode($iv . $tag . $encrypted)]);
        });
    }
    return ['configured'=>true, 'webhookEnabled'=>steadfastTokenSet($db)];
}

function shipmentInfo(array $row): array
{
    // A process may have stopped after sending a request and before saving its result.
    $stale = $row['state'] === 'pending' && (int)$row['startedAt'] < time() - 60;
    return ['state'=>$stale ? 'unknown' : $row['state'], 'consignmentId'=>$row['consignmentId'],
        'trackingCode'=>$row['trackingCode'], 'deliveryStatus'=>$row['deliveryStatus']];
}

function steadfastOrders(PDO $db, array $orders): array
{
    $map = [];
    if ($orders && steadfastInstalled($db)) {
        $ids = array_column($orders, 'id');
        $query = $db->prepare('SELECT * FROM steadfast_shipments WHERE orderId IN (' .
            implode(',', array_fill(0, count($ids), '?')) . ')');
        $query->execute($ids);
        foreach ($query as $row) {
            $map[$row['orderId']] = shipmentInfo($row);
        }
    }
    foreach ($orders as $i=>$order) {
        $orders[$i]['shipment'] = $map[$order['id']] ?? null;
    }
    return $orders;
}

function steadfastShipment(PDO $db, string $id): ?array
{
    $find = $db->prepare('SELECT * FROM steadfast_shipments WHERE orderId=?');
    $find->execute([$id]);
    $row = $find->fetch();
    return $row ? shipmentInfo($row) : null;
}

function steadfastOrderId(array $body): string
{
    if (count($body) !== 1 || !is_string($body['id'] ?? null) || !preg_match('/^[a-zA-Z0-9_-]{1,100}$/D', $body['id'])) {
        fail(422, 'শুধু একটি বৈধ অর্ডার নম্বর দিন।');
    }
    return $body['id'];
}

function steadfastDeliveryStatus(mixed $value): ?string
{
    return is_string($value) && preg_match('/^[a-z_]{2,60}$/D', $value) ? $value : null;
}

function steadfastBook(PDO $db, string $storage, array $body, callable $send): array
{
    // The original row button sends only an ID. Selection previews also bind
    // approval to the status and review version (including advance changes).
    $preview = null;
    if (array_key_exists('version', $body) || array_key_exists('status', $body)) {
        if (!is_int($body['version'] ?? null) || $body['version'] < 0
            || !in_array($body['status'] ?? null, ['new','confirmed','rts'], true)) {
            fail(422, 'বুকিংয়ের আগে অর্ডারটি আবার বাছুন।');
        }
        $preview = $body;
        unset($body['version'], $body['status']);
    }
    $id = steadfastOrderId($body);
    // Commit a durable claim before doing I/O. No database lock during an HTTP request.
    $claim = writeTransaction($db, function () use ($db, $storage, $id, $preview) {
        $keys = steadfastCredentials($db, $storage);
        $existing = steadfastShipment($db, $id);
        if ($existing) {
            if ($existing['state'] === 'booked') {
                return ['shipment'=>$existing];
            }
            fail(409, 'এই ইনভয়েসের বুকিং চলছে বা ফল অনিশ্চিত। স্ট্যাটাস যাচাই করুন।');
        }
        $query = $db->prepare('SELECT name, phone, address, total, status FROM orders WHERE id=?');
        $query->execute([$id]);
        $order = $query->fetch();
        if (!$order) {
            fail(404, 'অর্ডারটি পাওয়া যায়নি।');
        }
        if (!in_array($order['status'], ['new','confirmed','rts'], true)) {
            fail(409, 'শুধু নতুন, নিশ্চিত বা পাঠানোর জন্য প্রস্তুত অর্ডার Steadfast-এ পাঠানো যাবে।');
        }
        $review = null;
        if (($preview || $order['status'] === 'new') && orderTableExists($db, 'order_reviews')) {
            $read = $db->prepare('SELECT version, stage FROM order_reviews WHERE orderId=?');
            $read->execute([$id]);
            $review = $read->fetch();
        }
        if ($preview && ($order['status'] !== $preview['status'] || ($review['version'] ?? 0) !== $preview['version'])) {
            fail(409, 'অর্ডারের তথ্য বদলেছে। রিফ্রেশ করে আবার মিলিয়ে নিন।');
        }
        // A held web order also has status=new. Keep both entry points consistent.
        if ($order['status'] === 'new' && ($review['stage'] ?? 'processing') !== 'processing') {
            fail(409, 'বুকিংয়ের আগে এই অর্ডারটি প্রসেসিংয়ে নিন বা অনুমোদন করুন।');
        }
        if (customerBlock($db,$order['phone'])['blocked']) {
            fail(409, 'ক্রেতার নম্বর ব্ল্যাকলিস্টে আছে। বুকিংয়ের আগে ব্ল্যাকলিস্ট থেকে সরান।');
        }
        if (mb_strlen($order['address']) > 490 || mb_strlen($order['name']) > 100
            || !preg_match('/^01[3-9][0-9]{8}$/D', $order['phone']) || $order['total'] < 0) {
            fail(422, 'প্রাপকের নাম, ফোন, ঠিকানা (সর্বোচ্চ ৪৯০ অক্ষর) ও COD পরীক্ষা করুন।');
        }
        $db->prepare("INSERT INTO steadfast_shipments(orderId,state,startedAt) VALUES(?,'pending',?)")
            ->execute([$id, time()]);
        $manual = manualDetails($db, $id);
        $payload = [
            'invoice'=>$id, 'recipient_name'=>$order['name'], 'recipient_phone'=>$order['phone'],
            'recipient_address'=>$order['address'], 'cod_amount'=>$order['total'] - advanceAmount($db,$id,$manual),
        ];
        if (($manual['note'] ?? '') !== '') {
            $payload['note'] = $manual['note'];
        }
        return ['keys'=>$keys, 'payload'=>$payload];
    });
    if (isset($claim['shipment'])) {
        return $claim;
    }

    $release = $db->prepare("DELETE FROM steadfast_shipments WHERE orderId=? AND state='pending'");
    try {
        $reply = $send('create_order', $claim['keys'], $claim['payload']);
    } catch (RequestError $error) {
        // Only pre-send failures use RequestError in the transport.
        $release->execute([$id]);
        throw $error;
    } catch (Throwable) {
        $reply = ['http'=>0, 'body'=>[]];
    }
    $code = steadfastCode($reply);
    $data = $reply['body'];
    $errors = $data['errors'] ?? [];
    $invalidFields = $code === 422 && is_array($errors) && !empty($errors)
        && !array_diff(array_keys($errors), ['recipient_phone','recipient_name','recipient_address','cod_amount']);
    if (in_array($code, [401,403,429], true) || $invalidFields) {
        $release->execute([$id]);
        steadfastRefusal($code);
    }
    $parcel = $data['consignment'] ?? null;
    $cid = $parcel['consignment_id'] ?? null;
    $tracking = $parcel['tracking_code'] ?? null;
    if ($code !== 200 || ($parcel['invoice'] ?? null) !== $id
        || !(is_int($cid) || is_string($cid)) || !preg_match('/^[1-9][0-9]{0,29}$/D', (string)$cid)
        || !is_string($tracking) || !preg_match('/^[a-zA-Z0-9_-]{1,100}$/D', $tracking)) {
        // Timeouts, gateways, mismatched receipts and duplicate invoices are not safe to resubmit.
        $db->prepare("UPDATE steadfast_shipments SET state='unknown' WHERE orderId=? AND state='pending'")
            ->execute([$id]);
        fail(502, 'বুকিংয়ের ফল নিশ্চিত হয়নি। আবার না পাঠিয়ে ইনভয়েস দিয়ে স্ট্যাটাস যাচাই করুন।');
    }
    writeTransaction($db, function () use ($db, $id, $cid, $tracking, $parcel) {
        $db->prepare("UPDATE steadfast_shipments SET state='booked', consignmentId=?, trackingCode=?
            WHERE orderId=?")->execute([(string)$cid, $tracking, $id]);
        $status = steadfastDeliveryStatus($parcel['status'] ?? null);
        if ($status && array_key_exists($status, STEADFAST_ORDER_STATES)) {
            steadfastApplyState($db, $id, $status);
        }
    });
    return ['shipment'=>steadfastShipment($db, $id)];
}

function steadfastStatus(PDO $db, string $storage, array $body, callable $send, bool $background = false): array
{
    $id = steadfastOrderId($body);
    $keys = steadfastCredentials($db, $storage);
    $shipment = steadfastShipment($db, $id);
    if (!$shipment) {
        fail(404, 'এই অর্ডারের কোনো বুকিং নেই।');
    }
    if ($shipment['state'] === 'pending') {
        fail(409, 'বুকিং চলছে। এক মিনিট পর অবস্থা যাচাই করুন।');
    }
    // A legacy installation can have the final receipt but no matching local update.
    if ($background && in_array($shipment['deliveryStatus'], STEADFAST_FINAL, true)) {
        return writeTransaction($db, function () use ($db, $id, $shipment) {
            $changed = steadfastApplyState($db, $id, $shipment['deliveryStatus']);
            return ['shipment'=>steadfastShipment($db, $id), 'changed'=>$changed];
        });
    }
    $path = $shipment['consignmentId'] ? 'status_by_cid/'.$shipment['consignmentId'] : 'status_by_invoice/'.$id;
    try {
        $reply = $send($path, $keys, null, $background);
    } catch (RequestError $e) {
        throw $e;
    } catch (Throwable) {
        fail(502, 'স্ট্যাটাস পাওয়া যায়নি। পরে আবার যাচাই করুন।');
    }
    $code = steadfastCode($reply);
    if ($code === 404) {
        fail(409, 'পার্সেল পাওয়া যায়নি। Steadfast মার্চেন্ট প্যানেলে ইনভয়েসটি যাচাই করুন।');
    }
    $status = steadfastDeliveryStatus($reply['body']['delivery_status'] ?? null);
    if ($code !== 200 || !$status) {
        steadfastRefusal($code);
    }
    // A lookup can recover an uncertain submission only on a recognized parcel state.
    $known = ['in_review','pending','hold','delivered','partial_delivered','cancelled','exceptional',
        'delivered_approval_pending','partial_delivered_approval_pending','cancelled_approval_pending'];
    if ($shipment['state'] !== 'booked' && !in_array($status, $known, true)) {
        fail(409, 'ফল অনিশ্চিত। Steadfast মার্চেন্ট প্যানেলে ইনভয়েস নম্বর মিলিয়ে দেখুন।');
    }
    if ((isset($reply['body']['invoice']) && $reply['body']['invoice'] !== $id)
        || (isset($reply['body']['consignment_id']) && $shipment['consignmentId'] !== null
            && (string)$reply['body']['consignment_id'] !== $shipment['consignmentId'])) {
        fail(409, 'কুরিয়ারের উত্তরে পার্সেলের তথ্য মিলছে না।');
    }
    return writeTransaction($db, function () use ($db, $id, $shipment, $status) {
        // Don't overwrite a newer webhook that arrived during this request.
        $changed = steadfastShipment($db, $id) === $shipment && steadfastApplyState($db, $id, $status);
        return ['shipment'=>steadfastShipment($db, $id), 'changed'=>$changed];
    });
}
