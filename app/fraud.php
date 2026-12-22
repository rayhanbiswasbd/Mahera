<?php
declare(strict_types=1);

namespace Mahera;

use PDO;
use Throwable;

// Private credentials never enter the CMS, public settings or order snapshots.
function fraudAccount(PDO $db): ?string
{
    if (!orderTableExists($db, 'fraud_account')) return null;
    $value = $db->query('SELECT credentials FROM fraud_account WHERE id=1')->fetchColumn();
    return $value === false ? null : $value;
}

function fraudSettings(PDO $db, string $storage, ?array $body): array
{
    if ($body !== null) {
        if ((empty($_SERVER['HTTPS']) || $_SERVER['HTTPS'] === 'off') &&
            !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)) {
            fail(403, 'কী সেভ বা সরাতে HTTPS ব্যবহার করুন।');
        }
        if ($body === ['action'=>'disconnect']) {
            if (orderTableExists($db, 'fraud_account')) {
                writeTransaction($db, function () use ($db) {
                    if ($db->exec('DELETE FROM fraud_account WHERE id=1') && orderTableExists($db,'web_fraud_retries')) {
                        $db->exec('DELETE FROM web_fraud_retries');
                    }
                });
            }
        } else {
            $token = $body['apiKey'] ?? null;
            if (count($body) !== 1 || !is_string($token) || !preg_match('/^[!-~]{1,2048}$/D', $token)) {
                fail(422, 'সঠিক API কী দিন।');
            }
            writeTransaction($db, function () use ($storage, $db, $token) {
                $db->exec('CREATE TABLE IF NOT EXISTS fraud_account (
                    id INTEGER PRIMARY KEY CHECK (id=1), credentials TEXT NOT NULL
                )');
                $key = credentialKey($storage.'/fraud.key', true);
                $iv = random_bytes(12);
                $cipher = openssl_encrypt($token, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
                if ($cipher === false || strlen($tag) !== 16) fail(503, 'কী সেভ করা যায়নি।');
                $db->prepare('INSERT INTO fraud_account(id,credentials) VALUES(1,?)
                    ON CONFLICT(id) DO UPDATE SET credentials=excluded.credentials')
                    ->execute([base64_encode($iv.$tag.$cipher)]);
                if (orderTableExists($db,'web_fraud_retries')) $db->exec('DELETE FROM web_fraud_retries');
            });
        }
        unset($_SESSION['fraud']);
    }
    $configured = fraudAccount($db) !== null;
    return ['configured'=>$configured, 'available'=>$configured || steadfastAccount($db) !== null];
}

function fraudToken(string $storage, string $sealed): string
{
    $data = base64_decode($sealed, true);
    $key = credentialKey($storage.'/fraud.key', false);
    if ($data === false || strlen($data) <= 28) fail(503, 'ফ্রড চেকের কী আবার সেভ করুন।');
    $token = openssl_decrypt(substr($data,28), 'aes-256-gcm', $key, OPENSSL_RAW_DATA,
        substr($data,0,12), substr($data,12,16));
    if ($token === false) fail(503, 'ফ্রড চেকের কী আবার সেভ করুন।');
    return $token;
}

// Fixed destination. Do not forward a token on redirects or put phone numbers in URLs.
function fraudHttp(#[\SensitiveParameter] string $token, string $phone, bool $automatic = false): array
{
    if (!extension_loaded('curl')) fail(503, 'সার্ভারে PHP cURL চালু করুন।');
    $ch = curl_init('https://api.bdcourier.com/courier-check');
    $raw = '';
    $options = [
        CURLOPT_POST => true, CURLOPT_POSTFIELDS => json_encode(['phone'=>$phone], JSON_FLAGS),
        CURLOPT_HTTPHEADER => ['Accept: application/json', 'Content-Type: application/json',
            'Authorization: Bearer '.$token],
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT => $automatic ? 2 : 5,
        CURLOPT_TIMEOUT => $automatic ? 3 : 15,
        CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use (&$raw): int {
            if (strlen($raw) + strlen($chunk) > 1048576) return 0;
            $raw .= $chunk;
            return strlen($chunk);
        },
    ];
    if (PHP_OS_FAMILY === 'Windows' && defined('CURLSSLOPT_NATIVE_CA')) {
        $options[CURLOPT_SSL_OPTIONS] = CURLSSLOPT_NATIVE_CA;
    }
    if (!curl_setopt_array($ch, $options) || curl_exec($ch) === false) {
        fail(502, 'রিপোর্ট আনা যায়নি। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।');
    }
    $http = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    return ['http'=>$http,'body'=>$http === 200 ? json_decode($raw, true, 32, JSON_THROW_ON_ERROR) : []];
}

function fraudParcelStats(mixed $row): array
{
    if (!is_array($row)) fail(502, 'অসম্পূর্ণ ডেলিভারি রিপোর্ট পাওয়া গেছে।');
    $result = [];
    foreach (['total_parcel','success_parcel','cancelled_parcel'] as $field) {
        $n = $row[$field] ?? null;
        if ((!is_int($n) && !(is_string($n) && ctype_digit($n))) || $n < 0 || $n > 2147483647) {
            fail(502, 'পার্সেলের সঠিক হিসাব পাওয়া যায়নি।');
        }
        $result[$field] = (int)$n;
    }
    $ratio = $row['success_ratio'] ?? null;
    if ($result['success_parcel'] + $result['cancelled_parcel'] > $result['total_parcel']
        || !is_numeric($ratio) || !is_finite((float)$ratio) || $ratio < 0 || $ratio > 100) {
        fail(502, 'পার্সেলের সঠিক অনুপাত পাওয়া যায়নি।');
    }
    $result['success_ratio'] = $result['total_parcel'] ? round((float)$ratio, 2) : null;
    return $result;
}

function normalizeFraudReport(array $reply, string $phone): array
{
    $http = $reply['http'] ?? 0;
    $body = $reply['body'] ?? null;
    if ($http === 429) fail(429, 'ফ্রড চেকের সীমা শেষ। পরে আবার চেষ্টা করুন।');
    if (in_array($http, [401,403], true)) fail(422, 'API কী বা অনুমতি সঠিক নয়। কী পরীক্ষা করুন।');
    if ($http !== 200 || !is_array($body) || ($body['status'] ?? null) !== 'success'
        || (array_key_exists('phone', $body) && $body['phone'] !== $phone)
        || !is_array($body['data'] ?? null)) {
        fail(502, 'সঠিক রিপোর্ট পাওয়া যায়নি। API কী পরীক্ষা করে আবার চেষ্টা করুন।');
    }
    $summary = fraudParcelStats($body['data']['summary'] ?? null);
    // Use known courier names, never remote logos, reporter identities, messages or HTML.
    $names = ['pathao'=>'Pathao','steadfast'=>'SteadFast','parceldex'=>'ParcelDex',
        'courrierfast'=>'CourrierFast','courierfast'=>'CourierFast','redx'=>'RedX',
        'paperfly'=>'PaperFly','carrybee'=>'CarryBee','ecourier'=>'eCourier'];
    $carriers = [];
    foreach ($body['data'] as $id=>$row) {
        if ($id === 'summary') continue;
        if (!is_array($row) || !array_key_exists('total_parcel', $row)) continue;
        if (count($carriers) >= 40) fail(502, 'অপ্রত্যাশিত রিপোর্ট পাওয়া গেছে।');
        $name = $names[strtolower((string)$id)] ?? 'অন্যান্য কুরিয়ার';
        $carriers[] = ['name'=>$name] + fraudParcelStats($row);
    }
    $level = $body['risk_verdict']['level'] ?? $body['risk_level'] ?? null;
    return [
        'checkedAt'=>time(), 'total_parcel'=>$summary['total_parcel'],
        'delivered_count'=>$summary['success_parcel'], 'cancelled_count'=>$summary['cancelled_parcel'],
        'delivery_ratio'=>$summary['success_ratio'], 'carriers'=>$carriers,
        'total_reports'=>is_array($body['reports'] ?? null) ? count($body['reports']) : null,
        'level'=>in_array($level, ['safe','low','medium','high','danger'], true) ? $level : null,
    ];
}

function fraudPhone(array $body): string
{
    if (count($body) !== 1 || !is_string($body['phone'] ?? null) || strlen($body['phone']) > 80) {
        fail(422, 'একটি মোবাইল নম্বর দিন।');
    }
    $phone = preg_replace('/[\s()-]/', '', digits($body['phone']));
    $phone = preg_replace('/^\+?880/', '0', $phone);
    if (!preg_match('/^01[3-9][0-9]{8}$/D', $phone)) fail(422, 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।');
    return $phone;
}

function checkCustomer(PDO $db, string $storage, string $phone, callable $legacy, callable $lookup,
    bool $automatic = false): array
{
    $account = fraudAccount($db);
    if ($account === null) {
        if (steadfastAccount($db) === null) fail(409, 'প্রথমে ফ্রড চেক মেনুতে API কী সেভ করুন।');
        try {
            return fraudCheck($db, $storage, ['phone'=>$phone], $legacy, $automatic);
        } catch (RequestError $error) {
            if ($error->getCode() === 429) fail(429, 'ফ্রড চেকের সীমা শেষ। পরে আবার চেষ্টা করুন।');
            fail(502, 'রিপোর্ট পাওয়া যায়নি। ফ্রড চেক সেটিংস পরীক্ষা করুন।');
        }
    }
    $id = hash('sha256', 'check:'.$account.':'.$phone);
    $cache = array_filter($_SESSION['fraud'] ?? [], fn($r) => $r['checkedAt'] > time() - 600);
    if (!$automatic && isset($cache[$id])) return ['report'=>$cache[$id], 'cached'=>true];
    throttle($db, $automatic ? 'web-fraud' : 'fraud', 20, 60);
    $token = fraudToken($storage, $account);
    try {
        $reply = $lookup($token, $phone, $automatic);
    } catch (Throwable) {
        fail(502, 'রিপোর্ট আনা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।');
    }
    $report = normalizeFraudReport($reply, $phone);
    if ($account !== fraudAccount($db)) fail(409, 'কী পরিবর্তন হয়েছে। আবার চেক করুন।');
    if ($automatic) return ['report'=>$report,'cached'=>false];
    $cache[$id] = $report;
    $_SESSION['fraud'] = array_slice($cache, -24, null, true);
    return ['report'=>$report,'cached'=>false];
}

// Use the same per-credential, per-number key as the private session cache.
function deliveryScope(PDO $db): ?string
{
    $account = fraudAccount($db);
    return $account === null ? steadfastAccount($db) : 'check:'.$account;
}

function deliveryState(array $report): string
{
    if ($report['delivery_ratio'] !== null) return 'ready';
    return ($report['total_parcel'] ?? null) === 0 ? 'empty' : 'unknown';
}

// Only web checkout creates entries. A successful owner retry can repair a failed result.
function ownerFraudCheck(PDO $db, string $storage, array $body, callable $send, callable $lookup): array
{
    $phone = fraudPhone($body);
    $scope = deliveryScope($db);
    $key = $scope === null ? null : hash('sha256', $scope.':'.$phone);
    $hasRates = $key !== null && orderTableExists($db, 'web_fraud_rates');
    $cached = $_SESSION['fraud'][$key] ?? null;
    if ($hasRates && $cached) {
        // A later checkout can supersede a session report, even in the same second.
        $read = $db->prepare('SELECT state, ratio, checkedAt FROM web_fraud_rates WHERE lookupKey=?');
        $read->execute([$key]);
        $row = $read->fetch();
        $read->closeCursor();
        if ($row && ($row['checkedAt'] > $cached['checkedAt'] ||
            ($row['checkedAt'] === $cached['checkedAt'] && ($row['state'] !== deliveryState($cached)
                || $row['ratio'] != $cached['delivery_ratio'])))) unset($_SESSION['fraud'][$key]);
    }
    $result = checkCustomer($db, $storage, $phone, $send, $lookup);
    $report = $result['report'];
    if ($hasRates && !$result['cached'] && deliveryScope($db) === $scope) {
        writeTransaction($db, function () use ($db, $report, $key) {
            $repair = $db->prepare('UPDATE web_fraud_rates SET checkedAt=?, state=?, ratio=?
                WHERE lookupKey=? AND checkedAt<=?');
            $repair->execute([$report['checkedAt'],deliveryState($report),$report['delivery_ratio'],$key,$report['checkedAt']]);
            if ($repair->rowCount() && orderTableExists($db,'web_fraud_retries')) {
                $db->prepare('DELETE FROM web_fraud_retries WHERE lookupKey=?')->execute([$key]);
            }
        });
    }
    return $result;
}

// No new copies of credentials, phone numbers or raw reports. Jobs only point to
// orders that actually triggered a checkout lookup. A key change invalidates the digest.
const FRAUD_RETRY_DELAYS = [60, 300];

function checkWebOrder(PDO $db, string $storage, string $phone, callable $send, callable $lookup, string $orderId): void
{
    $scope = deliveryScope($db);
    if ($scope === null) return;
    $key = hash('sha256', $scope.':'.$phone);
    $now = time();
    $claimed = writeTransaction($db, function () use ($db, $key, $now, $orderId, $phone) {
        if (openFraudOrder($db,$orderId) !== $phone) return false;
        $db->exec('CREATE TABLE IF NOT EXISTS web_fraud_rates (
            lookupKey TEXT PRIMARY KEY, checkedAt INTEGER NOT NULL, state TEXT NOT NULL,
            ratio REAL CHECK (ratio BETWEEN 0 AND 100)
        );
        CREATE TABLE IF NOT EXISTS web_fraud_retries (
            lookupKey TEXT PRIMARY KEY, orderId TEXT NOT NULL, attempts INTEGER NOT NULL, retryAt INTEGER
        );
        CREATE INDEX IF NOT EXISTS fraudRetryDue ON web_fraud_retries(retryAt)');
        // A later checkout shares this number's waiting job, even after the ordinary
        // 30-second failure cooldown. Keep its original deadline and attempt count.
        $waiting = $db->prepare("UPDATE web_fraud_retries SET orderId=?
            WHERE lookupKey=? AND retryAt IS NOT NULL AND EXISTS (
                SELECT 1 FROM web_fraud_rates r WHERE r.lookupKey=web_fraud_retries.lookupKey AND r.state='failed'
            )");
        $waiting->execute([$orderId,$key]);
        if ($waiting->rowCount()) return false;
        $claim = $db->prepare("INSERT INTO web_fraud_rates (lookupKey,checkedAt,state) VALUES (?,?,'pending')
            ON CONFLICT(lookupKey) DO UPDATE SET checkedAt=excluded.checkedAt, state='pending', ratio=NULL
            WHERE checkedAt<=excluded.checkedAt-CASE WHEN state IN ('pending','failed') THEN 30 ELSE 600 END");
        $claim->execute([$key,$now]);
        if (!$claim->rowCount()) return false;
        $db->prepare('DELETE FROM web_fraud_retries WHERE lookupKey=?')->execute([$key]);
        return true;
    });
    if ($claimed) runWebFraud($db,$storage,$send,$lookup,$orderId,$phone,$key,$now,0);
}

function openFraudOrder(PDO $db, string $id): ?string
{
    $read = $db->prepare("SELECT phone FROM orders WHERE id=? AND status IN ('new','confirmed','preorder','rts')");
    $read->execute([$id]);
    return $read->fetchColumn() ?: null;
}

// Only the server chooses a due order. Claim under a short write lock and release
// it before any network I/O. A second dashboard cannot run the same job.
function retryWebFraud(PDO $db, string $storage, array $body, callable $send, callable $lookup): array
{
    if ($body !== []) fail(422, 'স্বয়ংক্রিয় চেকের জন্য আলাদা তথ্য প্রয়োজন নেই।');
    $idle = ['checked'=>0,'changed'=>0,'failed'=>0];
    if (!orderTableExists($db,'web_fraud_retries')) return $idle;
    $now = time();
    $job = writeTransaction($db, function () use ($db, $now) {
        $query = $db->prepare('SELECT q.*, r.state FROM web_fraud_retries q
            LEFT JOIN web_fraud_rates r USING (lookupKey)
            WHERE q.retryAt<=? ORDER BY q.retryAt, q.rowid LIMIT 1');
        $query->execute([$now]);
        $row = $query->fetch();
        $query->closeCursor();
        if (!$row) return null;
        $key = $row['lookupKey'];
        $phone = openFraudOrder($db,$row['orderId']);
        $scope = deliveryScope($db);
        if (!$phone || !$scope || $key !== hash('sha256', $scope.':'.$phone)
            || !in_array($row['state'],['failed','pending'],true) || $row['attempts'] >= count(FRAUD_RETRY_DELAYS)) {
            $db->prepare('DELETE FROM web_fraud_retries WHERE lookupKey=?')->execute([$key]);
            return null;
        }
        $db->prepare("UPDATE web_fraud_rates SET state='pending', checkedAt=? WHERE lookupKey=?")->execute([$now,$key]);
        $db->prepare('UPDATE web_fraud_retries SET attempts=attempts+1,retryAt=? WHERE lookupKey=?')
            ->execute([$now+30,$key]);
        return [$row['orderId'],$phone,$key,$now,$row['attempts']+1];
    });
    if (!$job) return $idle;
    $ok = runWebFraud($db,$storage,$send,$lookup,...$job);
    return ['checked'=>1,'changed'=>1,'failed'=>(int)!$ok];
}

function runWebFraud(PDO $db, string $storage, callable $send, callable $lookup, string $orderId,
    string $phone, string $key, int $started, int $attempt): bool
{
    $state = 'failed';
    $ratio = null;
    $transient = false;
    $current = static function () use ($db, $orderId, $phone, $key) {
        $scope = deliveryScope($db);
        return $scope && hash('sha256', $scope.':'.$phone) === $key && openFraudOrder($db,$orderId) === $phone;
    };
    // Classify transport failures before the shared normalizer masks provider errors.
    // An invalid report, mismatched phone or rejected credential must not spend retries.
    $transport = static function (bool $legacy, callable $request, #[\SensitiveParameter] mixed ...$args) use ($current,&$transient) {
        if (!$current()) fail(409, 'অর্ডার বা সংযোগ বদলেছে।');
        try {
            $reply = $request(...$args);
        } catch (\RuntimeException $e) {
            $transient = !($e instanceof RequestError) || in_array($e->getCode(), [429,502,503,504],true);
            throw $e;
        }
        $http = $legacy ? steadfastCode($reply) : ($reply['http'] ?? 0);
        $transient = $http===408 || $http===429 || ($http>=500 && $http<600);
        return $reply;
    };
    try {
        // Retry workers can use the regular timeout without holding up checkout.
        $report = checkCustomer($db,$storage,$phone,
            fn($path,$keys,$payload)=>$transport(true,$send,$path,$keys,$payload,$attempt===0),
            fn($token,$number)=>$transport(false,$lookup,$token,$number,$attempt===0),true)['report'];
        $state = deliveryState($report);
        $ratio = $report['delivery_ratio'];
    } catch (Throwable $error) {
        $transient = $transient || ($error instanceof RequestError && $error->getCode()===429);
    }
    return writeTransaction($db, function () use ($db,$key,$orderId,$started,$current,$attempt,$transient,$state,$ratio) {
        $now = time();
        if (!$current()) {
            $state = 'failed';
            $ratio = null;
            $transient = false;
        }
        $save = $db->prepare("UPDATE web_fraud_rates SET checkedAt=?, state=?, ratio=?
            WHERE lookupKey=? AND checkedAt=? AND state='pending'");
        $save->execute([$now,$state,$ratio,$key,$started]);
        if (!$save->rowCount()) return false;
        if ($state==='failed' && $transient) {
            $next = isset(FRAUD_RETRY_DELAYS[$attempt]) ? $now+FRAUD_RETRY_DELAYS[$attempt] : null;
            $db->prepare('INSERT OR REPLACE INTO web_fraud_retries(lookupKey,orderId,attempts,retryAt) VALUES(?,?,?,?)')
                ->execute([$key,$orderId,$attempt,$next]);
        } else {
            $db->prepare('DELETE FROM web_fraud_retries WHERE lookupKey=?')->execute([$key]);
        }
        return $state !== 'failed';
    });
}

// The pre-pagination risk filter and the visible percentage must use the same result.
function currentDeliveryRate(string $key, ?array $row, int $now): ?array
{
    $session = $_SESSION['fraud'][$key] ?? null;
    if ($session && $session['checkedAt'] > $now-600 && $session['checkedAt'] > ($row['checkedAt'] ?? 0)) {
        $row = ['ratio'=>$session['delivery_ratio'],'state'=>deliveryState($session),'checkedAt'=>$session['checkedAt']];
    }
    if (($row['state'] ?? null) === 'pending' && $row['checkedAt'] <= $now-30) $row['state'] = 'failed';
    return $row;
}

// One page-sized query. Listing or refreshing an order never contacts a courier.
function withDeliveryRates(PDO $db, array $orders, ?string $shipping): array
{
    $account = fraudAccount($db);
    $scope = $account === null ? $shipping : 'check:'.$account;
    $keys = [];
    $saved = [];
    if ($scope !== null && $orders) {
        foreach ($orders as $order) $keys[$order['phone']] = hash('sha256', $scope.':'.$order['phone']);
        if (orderTableExists($db, 'web_fraud_rates')) {
            $marks = implode(',', array_fill(0, count($keys), '?'));
            $jobs = orderTableExists($db,'web_fraud_retries');
            $extra = $jobs ? ', q.attempts, q.retryAt, q.orderId' : '';
            $join = $jobs ? ' LEFT JOIN web_fraud_retries q USING (lookupKey)' : '';
            $query = $db->prepare("SELECT r.lookupKey, r.checkedAt, r.state, r.ratio $extra
                FROM web_fraud_rates r $join WHERE r.lookupKey IN ($marks)");
            $query->execute(array_values($keys));
            foreach ($query as $row) $saved[$row['lookupKey']] = $row;
        }
    }
    $now = time();
    foreach ($orders as &$order) {
        $key = $keys[$order['phone']] ?? '';
        $row = currentDeliveryRate($key,$saved[$key] ?? null,$now);
        $order['deliveryRatio'] = $row['ratio'] ?? null;
        $order['fraudState'] = $row['state'] ?? null;
        $order['fraudCheckedAt'] = $row['checkedAt'] ?? null;
        $retry = ($row['orderId'] ?? null) === $order['id'] && in_array($order['status'],['new','confirmed','preorder','rts'],true);
        $order['fraudRetryAt'] = $retry && $order['fraudState']==='failed' ? ($row['retryAt'] ?? null) : null;
        $order['fraudRetries'] = $retry ? ($row['attempts'] ?? 0) : 0;
    }
    unset($order);
    return $orders;
}
