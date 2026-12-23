<?php
declare(strict_types=1);

namespace Mahera;

use InvalidArgumentException;
use JsonException;
use PDO;
use RuntimeException;
use Throwable;

ini_set('display_errors', '0');

umask(0077);

const STATUSES = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled', 'partial', 'preorder',
    'rts', 'pending_return', 'returned', 'pending_cancel', 'lost'];
const JSON_FLAGS = JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;

final class RequestError extends RuntimeException {}

function fail(int $status, string $message): never
{
    throw new RequestError($message, $status);
}

function directory(string $path): string
{
    if (!is_dir($path) && !@mkdir($path, 0700, true) && !is_dir($path)) {
        throw new RuntimeException('Cannot create storage directory');
    }
    return $path;
}

// Serialize read-modify-write operations, including the first simultaneous requests.
function writeTransaction(PDO $db, callable $action): mixed
{
    $db->exec('BEGIN IMMEDIATE');
    try {
        $result = $action();
        $db->exec('COMMIT');
        return $result;
    } catch (Throwable $error) {
        $db->exec('ROLLBACK');
        throw $error;
    }
}

function database(string $storage): PDO
{
    $db = new PDO('sqlite:' . $storage . '/mahera.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_TIMEOUT => 5,
    ]);
    if ((int)$db->query('PRAGMA user_version')->fetchColumn() === 0) {
        writeTransaction($db, function () use ($db) {
            if ((int)$db->query('PRAGMA user_version')->fetchColumn() !== 0) {
                return;
            }
            $seed = file_get_contents(__DIR__ . '/seed.json');
            validateSite(json_decode($seed, true, 32, JSON_THROW_ON_ERROR));
            $db->exec("
                CREATE TABLE settings (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    content TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
                    passwordHash TEXT, authVersion INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE orders (
                    id TEXT PRIMARY KEY, requestId TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL,
                    createdAt TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
                    slug TEXT NOT NULL, product TEXT NOT NULL, variant TEXT NOT NULL, size TEXT NOT NULL,
                    quantity INTEGER NOT NULL, unitPrice INTEGER NOT NULL, zone TEXT NOT NULL,
                    fee INTEGER NOT NULL, total INTEGER NOT NULL,
                    name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL
                );
                CREATE INDEX orderStatus ON orders(status);
                CREATE TABLE limits (
                    bucket TEXT PRIMARY KEY, expires INTEGER NOT NULL, hits INTEGER NOT NULL
                );
                PRAGMA user_version = 1;
            ");
            $db->prepare('INSERT INTO settings (id, content) VALUES (1, ?)')->execute([$seed]);
        });
    }
    return $db;
}

function requestBody(): array
{
    $type = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
    if ($type !== 'application/json') {
        fail(415, 'JSON ফরম্যাটে তথ্য পাঠান।');
    }
    $limit = 6 * 1024 * 1024;
    $raw = file_get_contents('php://input', false, null, 0, $limit + 1);
    if (strlen($raw) > $limit) {
        fail(413, 'অনুরোধটি অনেক বড়।');
    }
    try {
        $body = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        fail(400, 'তথ্যের ফরম্যাট সঠিক নয়।');
    }
    if (!is_array($body) || !str_starts_with(ltrim($raw), '{')) {
        fail(400, 'তথ্যের ফরম্যাট সঠিক নয়।');
    }
    return $body;
}

function throttle(PDO $db, string $type, int $max, int $seconds): string
{
    // Use the actual peer, never a client-supplied forwarding header.
    $bucket = $type . hash('sha256', $_SERVER['REMOTE_ADDR'] ?? '');
    $now = time();
    $db->prepare('DELETE FROM limits WHERE expires <= ?')->execute([$now]);
    $query = $db->prepare('INSERT INTO limits (bucket, expires, hits) VALUES (?, ?, 1)
        ON CONFLICT(bucket) DO UPDATE SET hits = hits + 1 RETURNING hits');
    $query->execute([$bucket, $now + $seconds]);
    if ((int)$query->fetchColumn() > $max) {
        fail(429, 'অনেকবার চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।');
    }
    return $bucket;
}

function siteData(PDO $db, bool $public = false): array
{
    $row = $db->query('SELECT content, revision FROM settings')->fetch();
    $site = json_decode($row['content'], true, 32, JSON_THROW_ON_ERROR);
    // Old stores inherit the same defaults without a write or a checkout revision change.
    if (!array_key_exists('slides', $site)) {
        $site['slides'] = json_decode(file_get_contents(__DIR__.'/seed.json'), true, 32, JSON_THROW_ON_ERROR)['slides'];
    }
    if ($public) {
        $site['products'] = array_values(array_filter($site['products'], fn($p) => $p['active']));
        // A disabled section must not publish its contents through page data.
        if (!$site['showReviews']) {
            $site['reviews'] = [];
        }
        if (!$site['showContact'] && !$site['showFloating']) {
            $site['phone'] = '';
            $site['contact']['message'] = '';
        }
        if (!$site['showHero']) {
            $site['hero'] = [];
        }
        if (!$site['showBenefits']) {
            $site['benefits'] = [];
        }
    }
    return ['site' => $site, 'revision' => $row['revision']];
}

function saveSite(PDO $db, array $body): array
{
    if (!is_int($body['revision'] ?? null) || !is_array($body['site'] ?? null)) {
        fail(422, 'সাইটের তথ্য অসম্পূর্ণ।');
    }
    try {
        validateSite($body['site']);
    } catch (InvalidArgumentException $e) {
        fail(422, $e->getMessage());
    }
    // A stock key uses the package name, not its position. Keep legacy catalogs
    // editable without accepting new ambiguities or rewriting historical SKUs.
    $stored = null;
    foreach ($body['site']['products'] as $product) {
        $names = array_map('trim', array_column($product['variants'], 'name'));
        if (count($names) === count(array_unique($names))) continue;
        $stored ??= array_column(siteData($db)['site']['products'], null, 'slug');
        $existing = $stored[$product['slug']]['variants'] ?? [];
        if ($product['variants'] !== $existing) {
            fail(422, '“'.$product['name'].'” পণ্যের প্রতিটি প্যাকেজের আলাদা নাম দিন।');
        }
    }
    $stmt = $db->prepare('UPDATE settings SET content = ?, revision = revision + 1 WHERE revision = ?');
    $stmt->execute([json_encode($body['site'], JSON_FLAGS), $body['revision']]);
    if ($stmt->rowCount() !== 1) {
        fail(409, 'অন্য পেজ থেকে পরিবর্তন করা হয়েছে। পেজ রিলোড করে আবার চেষ্টা করুন।');
    }
    return ['site' => $body['site'], 'revision' => $body['revision'] + 1];
}

function startSession(string $storage): void
{
    session_name('mahera_admin');
    session_save_path(directory($storage . '/sessions'));
    $secure = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    session_set_cookie_params(['path' => '/api', 'secure' => $secure, 'httponly' => true, 'samesite' => 'Strict']);
    if (!session_start(['use_only_cookies' => 1, 'use_strict_mode' => 1, 'gc_maxlifetime' => 3600])) {
        throw new RuntimeException('Session unavailable');
    }
    $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
}

function rotateSession(int $version): void
{
    if (!session_regenerate_id(true)) {
        throw new RuntimeException('Session unavailable');
    }
    $_SESSION = ['csrf' => bin2hex(random_bytes(32)), 'version' => $version, 'started' => time(), 'seen' => time()];
}

function sessionInfo(int $version, bool $touch = true): array
{
    $loggedIn = $version > 0 && ($_SESSION['version'] ?? 0) === $version
        && $_SESSION['seen'] > time() - 3600 && $_SESSION['started'] > time() - 43200;
    if ($loggedIn) {
        if ($touch) {
            $_SESSION['seen'] = time();
        }
    } elseif (!empty($_SESSION['version'])) {
        rotateSession(0);
    }
    return ['setupRequired' => $version === 0, 'authenticated' => $loggedIn, 'csrf' => $_SESSION['csrf']];
}

function setupKey(PDO $db, string $file): void
{
    writeTransaction($db, function () use ($db, $file) {
        if ((int)$db->query('SELECT authVersion FROM settings')->fetchColumn() === 0 && !is_file($file)) {
            $key = bin2hex(random_bytes(24));
            if (file_put_contents($file, $key, LOCK_EX) !== strlen($key)) {
                throw new RuntimeException('Setup unavailable');
            }
        }
    });
}

// Pre-identity shops keep their existing password and a known initial username.
// This private record is separate from public shop contacts and business backups.
function ownerIdentity(PDO $db, int $version): array
{
    $identity = orderTableExists($db, 'owner_identity')
        ? $db->query('SELECT username, email FROM owner_identity WHERE id=1')->fetch()
        : ['username'=>'admin', 'email'=>''];
    // Never pair an older session or password hash with a newly saved login.
    if ((int)$db->query('SELECT authVersion FROM settings WHERE id=1')->fetchColumn() !== $version) {
        fail(401, 'অ্যাকাউন্টের তথ্য বদলেছে। আবার লগইন করুন।');
    }
    if (!$identity) {
        throw new RuntimeException('Missing owner identity');
    }
    return $identity;
}

function validateOwnerIdentity(array $body): array
{
    $username = is_string($body['username'] ?? null) ? trim($body['username']) : '';
    $email = array_key_exists('email', $body) ? $body['email'] : '';
    if (!preg_match('/^[a-z0-9][a-z0-9._-]{2,63}$/iD', $username)) {
        fail(422, 'ইউজারনেমে ৩–৬৪টি ইংরেজি অক্ষর, সংখ্যা, ডট, হাইফেন বা আন্ডারস্কোর দিন। অক্ষর বা সংখ্যা দিয়ে শুরু করুন।');
    }
    if (!is_string($email) || strlen(trim($email)) > 254
        || (trim($email) !== '' && !filter_var(trim($email), FILTER_VALIDATE_EMAIL))) {
        fail(422, 'সঠিক ইমেইল দিন অথবা ঘরটি খালি রাখুন।');
    }
    return ['username'=>$username, 'email'=>trim($email)];
}

function authenticate(PDO $db, string $path, array $body, string $keyFile, array $account): array
{
    $version = $account['authVersion'];
    if ($path === '/api/logout') {
        if ($version>0 && ($_SESSION['version'] ?? 0)===$version) {
            // A browser may block localStorage or clear it while the session is open.
            $device = $body['pushDevice'] ?? '';
            forgetPushDevice($db,$device ?: ($_SESSION['pushDevice'] ?? null));
        }
        rotateSession(0);
        return sessionInfo($version);
    }
    $bucket = throttle($db, 'auth', 8, 900);
    $password = $body['password'] ?? '';
    $login = $path === '/api/login';
    $setup = $path === '/api/setup';
    if (!$setup) {
        $current = $login ? $password : ($body['current'] ?? null);
        $valid = $version > 0 && is_string($current) && strlen($current) <= 512
            && !str_contains($current, "\0") && password_verify($current, $account['passwordHash']);
        $owner = ownerIdentity($db, $version);
        if ($login) {
            $identifier = is_string($body['username'] ?? null) ? trim($body['username']) : '';
            $matches = $identifier !== '' && strlen($identifier) <= 254
                && (strcasecmp($identifier, $owner['username']) === 0
                    || ($owner['email'] !== '' && strcasecmp($identifier, $owner['email']) === 0));
            if (!$valid || !$matches) {
                fail(401, 'ইউজারনেম, ইমেইল বা পাসওয়ার্ড সঠিক নয়।');
            }
        } elseif (!$valid) {
            fail(401, 'বর্তমান পাসওয়ার্ড সঠিক নয়।');
        }
    } else {
        if ($version !== 0) {
            fail(409, 'অ্যাডমিন অ্যাকাউন্ট ইতিমধ্যে তৈরি হয়েছে।');
        }
        $key = is_file($keyFile) ? file_get_contents($keyFile) : '';
        if (!is_string($key) || strlen($key) !== 48 || !is_string($body['key'] ?? null)
            || !hash_equals($key, trim($body['key']))) {
            fail(403, 'সেটআপ কী সঠিক নয়।');
        }
    }
    if (!$login) {
        $identity = $setup ? validateOwnerIdentity($body) : validateOwnerIdentity($body + $owner);
        $replacePassword = $setup || $password !== '';
        if ($replacePassword && (!is_string($password) || mb_strlen($password) < 10
            || mb_strlen($password) > 128 || str_contains($password, "\0"))) {
            fail(422, 'পাসওয়ার্ড ১০ থেকে ১২৮ অক্ষরের হতে হবে।');
        }
        if (!$replacePassword && $identity === $owner) {
            fail(422, 'ইউজারনেম, ইমেইল বা পাসওয়ার্ডে পরিবর্তন করুন।');
        }
        $hash = $replacePassword ? password_hash($password, PASSWORD_ARGON2ID) : $account['passwordHash'];
        // A login identifier and its credential version must always change together.
        writeTransaction($db, function () use ($db, $hash, $version, $identity) {
            $change = $db->prepare('UPDATE settings SET passwordHash=?, authVersion=authVersion+1 WHERE authVersion=?');
            $change->execute([$hash, $version]);
            if ($change->rowCount() !== 1) {
                fail(409, 'অ্যাকাউন্ট পরিবর্তন করা হয়েছে। আবার লগইন করুন।');
            }
            $db->exec('CREATE TABLE IF NOT EXISTS owner_identity (
                id INTEGER PRIMARY KEY CHECK(id=1), username TEXT NOT NULL, email TEXT NOT NULL
            )');
            $db->prepare('INSERT INTO owner_identity (id, username, email) VALUES (1, ?, ?)
                ON CONFLICT(id) DO UPDATE SET username=excluded.username, email=excluded.email')
                ->execute([$identity['username'], $identity['email']]);
            if (orderTableExists($db,'push_devices')) {
                $db->prepare('DELETE FROM push_devices WHERE version<>?')->execute([$version+1]);
            }
        });
        $owner = $identity;
        $version++;
        if ($setup) {
            @unlink($keyFile);
        }
    }
    $db->prepare('DELETE FROM limits WHERE bucket = ?')->execute([$bucket]);
    rotateSession($version);
    return sessionInfo($version) + ['owner'=>$owner];
}

function uploadImage(): array
{
    $file = $_FILES['image'] ?? null;
    if (!is_array($file) || ($file['error'] ?? null) !== UPLOAD_ERR_OK
        || $file['size'] < 1 || $file['size'] > 5 * 1024 * 1024 || !is_uploaded_file($file['tmp_name'])) {
        fail(422, 'সর্বোচ্চ ৫ এমবি আকারের একটি ছবি আপলোড করুন।');
    }
    $tmp = $file['tmp_name'];
    $info = @getimagesize($tmp);
    $mime = (new \finfo(FILEINFO_MIME_TYPE))->file($tmp);
    $extensions = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'];
    if (!$info || !isset($extensions[$mime]) || $mime !== $info['mime']
        || $info[0] < 1 || $info[1] < 1 || $info[0] * $info[1] > 16000000) {
        fail(422, '১৬ মেগাপিক্সেলের মধ্যে JPG, PNG বা WebP ছবি দিন।');
    }
    $uploads = directory(getenv('MAHERA_UPLOADS') ?: dirname(__DIR__) . '/public/uploads');
    $filename = bin2hex(random_bytes(16)) . '.' . $extensions[$mime];
    if (!move_uploaded_file($tmp, $uploads . '/' . $filename)) {
        throw new RuntimeException('Image storage unavailable');
    }
    return ['url' => '/uploads/' . $filename];
}

function digits(string $value): string
{
    return strtr($value, ['০'=>'0','১'=>'1','২'=>'2','৩'=>'3','৪'=>'4','৫'=>'5','৬'=>'6','৭'=>'7','৮'=>'8','৯'=>'9']);
}

function field(array $data, string $key, int $min, int $max): string
{
    $value = $data[$key] ?? null;
    if (!is_string($value) || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $value)) {
        fail(422, 'অর্ডারের তথ্য সঠিকভাবে পূরণ করুন।');
    }
    $value = preg_replace('/^\s+|\s+$/u', '', $value);
    if (mb_strlen($value) < $min || mb_strlen($value) > $max) {
        fail(422, 'অর্ডারের তথ্য সঠিকভাবে পূরণ করুন।');
    }
    return $value;
}

function existingOrder(PDO $db, string $request, string $fingerprint): ?array
{
    $lookup = $db->prepare('SELECT id, total, fingerprint FROM orders WHERE requestId = ?');
    $lookup->execute([$request]);
    $row = $lookup->fetch();
    if (!$row) {
        return null;
    }
    if (!hash_equals($row['fingerprint'], $fingerprint)) {
        fail(409, 'এই অর্ডারটি আগেই নেওয়া হয়েছে। নতুন অর্ডারের জন্য পেজ রিলোড করুন।');
    }
    return ['id' => $row['id'], 'total' => $row['total']];
}

function placeOrder(PDO $db, array $body, ?string &$createdPhone = null): array
{
    $request = $body['requestId'] ?? '';
    if (!is_string($request) || !preg_match('/^[0-9a-f]{32}$/D', $request)) {
        fail(422, 'অর্ডারের অনুরোধ সঠিক নয়।');
    }
    // Match a retry even if the first response was lost and the catalogue has since changed.
    $keys = ['revision','slug','variant','size','quantity','name','phone','address','zone','total'];
    $payload = array_map(fn($key) => $body[$key] ?? null, $keys);
    $code = couponCode($body);
    // Keep the legacy fingerprint for checkouts without a code.
    if ($code !== '') $payload[] = $code;
    $fingerprint = hash('sha256', json_encode($payload, JSON_FLAGS));
    if ($existing = existingOrder($db, $request, $fingerprint)) {
        return $existing;
    }
    throttle($db, 'order', 20, 300);
    $name = field($body, 'name', 2, 100);
    $address = field($body, 'address', 6, 500);
    $phone = digits(field($body, 'phone', 11, 11));
    if (!preg_match('/^01[3-9][0-9]{8}$/D', $phone)) {
        fail(422, 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।');
    }
    $qty = $body['quantity'] ?? null;
    $zone = $body['zone'] ?? null;
    if (!is_int($qty) || $qty < 1 || $qty > 20 || !in_array($zone, ['inside', 'outside'], true)
        || !is_int($body['variant'] ?? null) || !is_string($body['size'] ?? null)
        || !is_int($body['revision'] ?? null) || !is_string($body['slug'] ?? null) || !is_int($body['total'] ?? null)) {
        fail(422, 'পণ্য, পরিমাণ ও ডেলিভারি এলাকা যাচাই করুন।');
    }
    return writeTransaction($db, function () use ($db, $request, $fingerprint, $name, $address, $phone, $qty, $zone, $body, $code, &$createdPhone) {
        if ($existing = existingOrder($db, $request, $fingerprint)) {
            return $existing;
        }
        $data = siteData($db, true);
        $site = $data['site'];
        if (!$site['showOrder'] || $body['revision'] !== $data['revision']) {
            fail(409, 'সাইটের তথ্য বদলেছে। পেজ রিলোড করে আবার চেষ্টা করুন।');
        }
        $product = array_column($site['products'], null, 'slug')[$body['slug']] ?? null;
        $variant = $product['variants'][$body['variant']] ?? null;
        if (!$variant) {
            fail(422, 'নির্বাচিত পণ্যটি পাওয়া যায়নি।');
        }
        $size = $body['size'];
        if ($variant['needsSize'] ? !in_array($size, $product['sizes'], true) : $size !== '') {
            fail(422, 'সঠিক সাইজ বাছাই করুন।');
        }
        $fee = $zone === 'inside' ? $site['insideFee'] : $site['outsideFee'];
        $subtotal = $qty * $variant['price'];
        $discount = $code === '' ? 0 : couponDiscount($db,$code,$subtotal);
        $total = $subtotal - $discount + $fee;
        if ($body['total'] !== $total) {
            fail(409, 'অর্ডারের মোট মূল্য মিলছে না। পেজ রিলোড করে আবার চেষ্টা করুন।');
        }
        requireAvailableStock($db,[['slug'=>$product['slug'],'variant'=>$variant['name'],'size'=>$size,'quantity'=>$qty]]);
        $id = 'MH-' . strtoupper(bin2hex(random_bytes(6)));
        $db->prepare('INSERT INTO orders
            (id, requestId, fingerprint, createdAt, slug, product, variant, size, quantity,
             unitPrice, zone, fee, total, name, phone, address)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$id, $request, $fingerprint, gmdate('c'), $product['slug'], $product['name'],
                $variant['name'], $size, $qty, $variant['price'], $zone, $fee, $total, $name, $phone, $address]);
        recordOrderHistory($db,$id,'web',null,'new');
        recordUtm($db,$id,$body['utm'] ?? null);
        if ($code !== '') recordCoupon($db,$id,$code,$discount);
        // A replay returns its original receipt without scheduling a second lookup.
        $createdPhone = $phone;
        return ['id' => $id, 'total' => $total];
    });
}

// The dashboard and order list share the same calendar and lifecycle rules.
function workRules(\DateTimeImmutable $today, bool $scheduled): array
{
    $day = $today->format('Y-m-d');
    return [
        'today' => ['o.createdAt >= ? AND o.createdAt < ?',
            [gmdate('c',$today->getTimestamp()),gmdate('c',$today->modify('+1 day')->getTimestamp())]],
        'dispatch' => ["o.status IN ('confirmed','rts')", []],
        'delivery' => ["o.status = 'shipped'", []],
        'followup' => $scheduled ? ['f.dueDate <= ?', [$day]] : ['0', []],
        'overdue' => $scheduled ? ['f.dueDate < ?', [$day]] : ['0', []],
        'upcoming' => $scheduled ? ['f.dueDate > ?', [$day]] : ['0', []],
    ];
}

function dashboard(PDO $db): array
{
    // Orders use UTC ISO 8601 timestamps. Group the chart by the shop's local calendar.
    $today = new \DateTimeImmutable('today', new \DateTimeZone('Asia/Dhaka'));
    $first = $today->modify('-29 days');
    $days = [];
    for ($date = $first; $date <= $today; $date = $date->modify('+1 day')) {
        $key = $date->format('Y-m-d');
        $days[$key] = ['date' => $key, 'count' => 0];
    }
    $counts = array_fill_keys(STATUSES, 0);
    $deliveredValue = 0;

    // One read snapshot keeps the chart, totals and recent list consistent during an update.
    $db->beginTransaction();
    try {
        foreach ($db->query('SELECT status, COUNT(*) AS n, SUM(total) AS value FROM orders GROUP BY status') as $row) {
            $counts[$row['status']] = (int)$row['n'];
            if ($row['status'] === 'delivered') {
                $deliveredValue = (int)$row['value'];
            }
        }
        $deliveredValue += partialSales($db);
        $daily = $db->prepare("SELECT date(createdAt, '+6 hours') AS day, COUNT(*) AS n
            FROM orders WHERE createdAt >= ? AND createdAt < ? GROUP BY day");
        $daily->execute([gmdate('c', $first->getTimestamp()), gmdate('c', $today->modify('+1 day')->getTimestamp())]);
        foreach ($daily as $row) {
            $days[$row['day']]['count'] = (int)$row['n'];
        }
        $recent = $db->query('SELECT id, createdAt, slug, product, quantity, total, status
            FROM orders ORDER BY createdAt DESC, rowid DESC LIMIT 5')->fetchAll();
        $scheduled = orderTableExists($db,'order_followups');
        $columns = $bindings = [];
        foreach (workRules($today,$scheduled) as $key=>[$test,$params]) {
            $columns[] = "COUNT(*) FILTER (WHERE $test) AS $key";
            array_push($bindings,...$params);
        }
        $countsQuery = $db->prepare('SELECT '.implode(', ',$columns).' FROM orders o'.
            ($scheduled ? ' LEFT JOIN order_followups f ON f.orderId=o.id' : ''));
        $countsQuery->execute($bindings);
        $work = $countsQuery->fetch();
        $countsQuery->closeCursor();
        $watch = orderWatch($db,$today,$scheduled);
        $ledger = array_fill_keys(array_slice(array_keys($days),-7), []);
        $business = businessReport($db,[],true,$ledger);
        $dailyReport = dailyDashboard($db,$ledger);
        $db->commit();
    } catch (Throwable $error) {
        $db->rollBack();
        throw $error;
    }
    return ['counts' => $counts, 'work' => $work, 'watch' => $watch, 'deliveredValue' => $deliveredValue, 'days' => array_values($days), 'recent' => $recent, 'business'=>$business, 'daily'=>$dailyReport,
        'steadfastConfigured'=>steadfastAccount($db) !== null];
}

// Calendar filters use Dhaka days, matching the dashboard. Timestamps are stored in UTC.
function orderDay(mixed $value, bool $end = false): ?string
{
    if ($value === '') return null;
    if (!is_string($value) || !preg_match('/^\d{4}-\d{2}-\d{2}$/D', $value)) {
        fail(422, 'সঠিক তারিখ দিন।');
    }
    $date = \DateTimeImmutable::createFromFormat('!Y-m-d', $value, new \DateTimeZone('Asia/Dhaka'));
    if (!$date || $date->format('Y-m-d') !== $value) fail(422, 'সঠিক তারিখ দিন।');
    return gmdate('c', ($end ? $date->modify('+1 day') : $date)->getTimestamp());
}

// Review stages only refine unapproved web orders. The lifecycle still owns fulfillment.
const REVIEW_STAGES = ['processing','incomplete','good_no_response','no_response','advance_payment','on_hold'];
const REVIEW_TARGETS = ['approved'=>'confirmed','rts'=>'rts','cancelled'=>'cancelled'];

function orderTableExists(PDO $db, string $name): bool
{
    $query = $db->prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
    $query->execute([$name]);
    return (bool)$query->fetchColumn();
}

function ensureOrderReviews(PDO $db): void
{
    $db->exec("CREATE TABLE IF NOT EXISTS order_reviews (
        orderId TEXT PRIMARY KEY REFERENCES orders(id), stage TEXT, note TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT '', printed INTEGER NOT NULL DEFAULT 0, crossSale INTEGER NOT NULL DEFAULT 0,
        version INTEGER NOT NULL DEFAULT 0, updatedAt TEXT NOT NULL
    )");
}

function reviewOrders(PDO $db, array $body): array
{
    $action = $body['action'] ?? null;
    $rows = $body['rows'] ?? null;
    $edit = $action === 'details';
    $print = $action === 'printed';
    if (!is_array($rows) || !array_is_list($rows) || !$rows || count($rows) > 100
        || !is_string($action) || (!$edit && !$print && !in_array($action, REVIEW_STAGES, true) && !isset(REVIEW_TARGETS[$action]))
        || ($edit && (count($rows) !== 1 || !is_bool($body['printed'] ?? null) || !is_bool($body['crossSale'] ?? null)))) {
        fail(422, 'অর্ডার ও কাজ বাছাই করুন।');
    }
    // A legacy details update omits this field. Only an explicit empty value clears it.
    $followUp = null;
    if ($edit && array_key_exists('followUp',$body)) {
        $followUp = $body['followUp'];
        orderDay($followUp);
        if ($followUp !== '' && $followUp < '0001-01-01') fail(422, 'সঠিক তারিখ দিন।');
    }
    $details = $edit ? [field($body,'note',0,500), field($body,'tags',0,100),
        (int)$body['printed'], (int)$body['crossSale']] : [];
    $ids = [];
    foreach ($rows as $row) {
        if (!is_array($row) || !is_string($id = $row['id'] ?? null) || $id === '' || strlen($id)>100
            || isset($ids[$id]) || !in_array($row['status'] ?? null, STATUSES, true)
            || !is_int($row['version'] ?? null) || $row['version'] < 0) {
            fail(422, 'অর্ডার নির্বাচন সঠিক নয়।');
        }
        $ids[$id] = true;
    }

    return writeTransaction($db, function () use ($db, $rows, $edit, $print, $details, $action, $followUp) {
        ensureOrderReviews($db);
        $manual = orderTableExists($db, 'manual_orders') ? 'EXISTS(SELECT 1 FROM manual_orders WHERE orderId=o.id)' : '0';
        $shipment = steadfastInstalled($db) ? 'EXISTS(SELECT 1 FROM steadfast_shipments WHERE orderId=o.id)' : '0';
        $find = $db->prepare("SELECT o.status, w.stage, COALESCE(w.version,0) AS version, $manual AS manual, $shipment AS assigned
            FROM orders o LEFT JOIN order_reviews w ON w.orderId=o.id WHERE o.id=?");
        $init = $db->prepare('INSERT OR IGNORE INTO order_reviews(orderId,updatedAt) VALUES(?,?)');
        $changes = $edit ? 'note=?, tags=?, printed=?, crossSale=?' : ($print ? 'printed=1' : 'stage=?');
        $save = $db->prepare("UPDATE order_reviews SET $changes, version=version+1, updatedAt=? WHERE orderId=?");
        $move = $db->prepare('UPDATE orders SET status=? WHERE id=?');
        $now = gmdate('c');
        foreach ($rows as $row) {
            $id = $row['id'];
            $find->execute([$id]);
            $current = $find->fetch();
            $find->closeCursor();
            if (!$current || $current['status'] !== $row['status'] || $current['version'] !== $row['version']) {
                fail(409, 'অর্ডারের তথ্য বদলেছে। রিফ্রেশ করে আবার চেষ্টা করুন।');
            }
            $init->execute([$id,$now]);
            if ($edit || $print) {
                $save->execute([...$details,$now,$id]);
                if ($followUp !== null && $followUp !== '') {
                    $db->exec('CREATE TABLE IF NOT EXISTS order_followups (
                        orderId TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE, dueDate TEXT NOT NULL
                    )');
                    $db->prepare('INSERT INTO order_followups (orderId,dueDate) VALUES (?,?)
                        ON CONFLICT(orderId) DO UPDATE SET dueDate=excluded.dueDate')->execute([$id,$followUp]);
                } elseif ($followUp === '' && orderTableExists($db,'order_followups')) {
                    $db->prepare('DELETE FROM order_followups WHERE orderId=?')->execute([$id]);
                }
                continue;
            }
            // Reject the whole batch if even one row is in courier custody or outside web review.
            if ($current['manual'] || $current['assigned'] || !in_array($current['status'], ['new','confirmed','rts','cancelled'], true)) {
                fail(409, 'শুধু কুরিয়ারে না দেওয়া ওয়েব অর্ডার পরিবর্তন করা যাবে।');
            }
            // Repeating a cancellation must not move it into the approved list.
            if ($action === 'cancelled' && $current['status'] === 'cancelled') continue;
            checkReopenedStock($db,$id,$current['status'],REVIEW_TARGETS[$action] ?? 'new');
            $move->execute([REVIEW_TARGETS[$action] ?? 'new', $id]);
            $stage = in_array($action, REVIEW_STAGES, true) ? $action : null;
            if ($action === 'cancelled' && $current['status'] === 'new') $stage = 'cancelled';
            $save->execute([$stage, $now, $id]);
            recordOrderHistory($db,$id,'review',$current['status'],REVIEW_TARGETS[$action] ?? 'new',$current['stage'],$stage);
        }
        return ['updated'=>count($rows)];
    });
}

function listOrders(PDO $db, array $filters): array
{
    $page = filter_var($filters['page'] ?? 1, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 10000000]]);
    $status = $filters['status'] ?? '';
    $q = $filters['q'] ?? '';
    $origin = $filters['origin'] ?? '';
    $zone = $filters['zone'] ?? '';
    $carrier = $filters['carrier'] ?? '';
    $duplicates = $filters['duplicates'] ?? false;
    $fulfillment = $filters['fulfillment'] ?? false;
    $stage = $filters['stage'] ?? '';
    $work = $filters['work'] ?? '';
    $today = new \DateTimeImmutable('today', new \DateTimeZone('Asia/Dhaka'));
    $pageSize = $filters['pageSize'] ?? ($origin === 'web' || $fulfillment ? 20 : 30);
    $from = orderDay($filters['from'] ?? '');
    $until = orderDay($filters['to'] ?? '', true);
    $sort = $filters['sort'] ?? 'newest';
    $sorts = [
        'newest'=>'o.createdAt DESC, o.rowid DESC', 'oldest'=>'o.createdAt, o.rowid',
        'highest'=>'o.total DESC, o.rowid DESC', 'lowest'=>'o.total, o.rowid DESC',
    ];
    if ($work === 'samePhone') $sorts['phone'] = 'o.phone, o.createdAt, o.rowid';
    if (in_array($work,['followup','upcoming','overdue','scheduledDay'],true)) {
        $sorts['followUp'] = 'followUp, o.createdAt, o.rowid';
    }
    if (!is_bool($fulfillment) || ($fulfillment && $origin === 'web')
        || ($stage !== '' && ($origin !== 'web' || !in_array($stage, [...REVIEW_STAGES,'approved','cancelled'], true)))
        || (array_key_exists('pageSize',$filters) && !in_array($filters['pageSize'], [20,50,100], true))
        || !$page || !is_string($q) || !mb_check_encoding($q, 'UTF-8') || mb_strlen($q) > 150
        || !is_string($sort) || !isset($sorts[$sort]) || !is_bool($duplicates)
        || !in_array($origin, ['', 'web', 'manual'], true) || !in_array($zone, ['', 'inside', 'outside'], true)
        || !in_array($carrier, ['', 'steadfast', 'unassigned'], true) || ($from && $until && $from >= $until)
        || ($status !== '' && !in_array($status, STATUSES, true))) {
        fail(422, 'সার্চ, তারিখ বা ফিল্টার সঠিক নয়।');
    }

    $db->beginTransaction();
    try {
        // Optional tables are created only on the first manual order or courier setup.
        $manual = orderTableExists($db, 'manual_orders');
        $review = orderTableExists($db, 'order_reviews');
        $courier = steadfastInstalled($db);
        $scheduled = orderTableExists($db,'order_followups');
        $rules = workRules($today,$scheduled) + watchRulesForList($today,$scheduled,$filters);
        if (!is_string($work) || ($work !== '' && !isset($rules[$work]))) {
            fail(422, 'কাজের ধরন সঠিক নয়।');
        }
        $source = ' FROM orders o';
        if ($scheduled) $source .= ' LEFT JOIN order_followups f ON f.orderId=o.id';
        $fields = ", 0 AS version, '' AS note, '' AS tags, 0 AS printed, 0 AS crossSale, NULL AS updatedAt";
        $early = "'processing'";
        if ($review) {
            $source .= ' LEFT JOIN order_reviews w ON w.orderId=o.id';
            $fields = ", COALESCE(w.version,0) AS version, COALESCE(w.note,'') AS note, COALESCE(w.tags,'') AS tags,
                COALESCE(w.printed,0) AS printed, COALESCE(w.crossSale,0) AS crossSale, w.updatedAt";
            $early = "COALESCE(w.stage,'processing')";
        }
        $stageSql = "CASE WHEN o.status='cancelled' THEN 'cancelled' WHEN o.status='new' THEN $early ELSE 'approved' END";
        $assigned = "'unassigned'";
        if ($courier) {
            $source .= ' LEFT JOIN steadfast_shipments s ON s.orderId=o.id';
            $assigned = "CASE WHEN s.orderId IS NULL THEN 'unassigned' ELSE 'steadfast' END";
        }
        $fields .= $scheduled ? ", COALESCE(f.dueDate,'') AS followUp" : ", '' AS followUp";
        $where = ' WHERE 1=1';
        $args = [];
        if ($work !== '') {
            [$test,$args] = $rules[$work];
            $where .= " AND ($test)";
        }
        if ($fulfillment) {
            $where .= " AND o.status <> 'new'";
            if ($review) $where .= " AND NOT (o.status='cancelled' AND COALESCE(w.stage,'')='cancelled')";
        }
        if ($origin !== '') {
            if ($manual) {
                $source .= ' LEFT JOIN manual_orders m ON m.orderId=o.id';
                $where .= $origin === 'web' ? ' AND m.orderId IS NULL' : ' AND m.orderId IS NOT NULL';
            } elseif ($origin === 'manual') {
                $where .= ' AND 0';
            }
        }
        foreach (['o.zone = ?'=>$zone, 'o.createdAt >= ?'=>$from, 'o.createdAt < ?'=>$until] as $test=>$value) {
            if ($value !== '' && $value !== null) {
                $where .= ' AND '.$test;
                $args[] = $value;
            }
        }
        // Detail views refresh one exact receipt, even if the ID also appears in other notes.
        if (array_key_exists('exactId',$filters)) {
            $where .= ' AND o.id = ?';
            $args[] = field($filters,'exactId',1,100);
        }
        if ($duplicates) {
            $where .= ' AND o.phone IN (SELECT phone FROM orders GROUP BY phone HAVING COUNT(*) > 1)';
        }
        $q = trim($q);
        if ($q !== '') {
            $where .= ' AND (instr(lower(o.id), ?) OR instr(o.phone, ?) OR instr(lower(o.name), ?)
                OR instr(lower(o.address), ?) OR instr(lower(o.product), ?)';
            $term = strtolower($q);
            array_push($args, $term, digits($q), $term, $term, $term);
            if ($courier) {
                $where .= ' OR instr(lower(s.trackingCode), ?) OR instr(s.consignmentId, ?)';
                array_push($args, $term, digits($q));
            }
            if ($review) {
                $where .= ' OR instr(lower(w.tags), ?) OR instr(lower(w.note), ?)';
                array_push($args, $term, $term);
            }
            $where .= ')';
        }

        applyOrderFilters($db, $filters, $source, $where, $args);

        // Count before pagination. Each row of tabs respects the other row's filter.
        $groups = $db->prepare("SELECT o.status, $assigned AS carrier, $stageSql AS stage, COUNT(*) AS n".$source.$where.' GROUP BY 1, 2, 3');
        $groups->execute($args);
        $statusCounts = array_fill_keys(STATUSES, 0);
        $stageCounts = array_fill_keys([...REVIEW_STAGES,'approved','cancelled'], 0);
        $carrierCounts = ['steadfast'=>0, 'unassigned'=>0];
        $total = 0;
        foreach ($groups as $group) {
            $matchesStatus = $status === '' || $status === $group['status'];
            $matchesCarrier = $carrier === '' || $carrier === $group['carrier'];
            $matchesStage = $stage === '' || $stage === $group['stage'];
            if ($matchesCarrier && $matchesStage) $statusCounts[$group['status']] += $group['n'];
            if ($matchesStatus && $matchesStage) $carrierCounts[$group['carrier']] += $group['n'];
            if ($matchesStatus && $matchesCarrier) $stageCounts[$group['stage']] += $group['n'];
            if ($matchesStatus && $matchesCarrier && $matchesStage) $total += $group['n'];
        }
        if ($stage !== '') {
            $where .= " AND ($stageSql) = ?";
            $args[] = $stage;
        }
        if ($status !== '') {
            $where .= ' AND o.status = ?';
            $args[] = $status;
        }
        if ($carrier !== '') {
            $where .= " AND ($assigned) = ?";
            $args[] = $carrier;
        }
        $rows = $db->prepare('SELECT o.id, o.createdAt, o.status, o.slug, o.product, o.variant, o.size,
            o.quantity, o.unitPrice, o.zone, o.fee, o.total, o.name, o.phone, o.address'.$fields.", $stageSql AS stage".$source.$where.
            ' ORDER BY '.$sorts[$sort]." LIMIT $pageSize OFFSET ".(($page - 1) * $pageSize));
        $rows->execute($args);
        $orders = withCoupons($db, withManualOrders($db, steadfastOrders($db, $rows->fetchAll())));
        $account = steadfastAccount($db);
        $orders = withDeliveryRates($db, $orders, $account);
        $orders = withCustomerFlags($db, $orders);
        $db->commit();
    } catch (Throwable $error) {
        $db->rollBack();
        throw $error;
    }
    return compact('orders','total','statusCounts','carrierCounts','stageCounts','pageSize') + ['workDay'=>$today->format('Y-m-d'), 'steadfastConfigured'=>$account !== null];
}

function updateStatus(PDO $db, array $body): array
{
    if (!is_string($body['id'] ?? null) || !in_array($body['status'] ?? null, STATUSES, true)) {
        fail(422, 'অর্ডারের স্ট্যাটাস সঠিক নয়।');
    }
    return writeTransaction($db, function () use ($db,$body) {
        $query = $db->prepare('SELECT status FROM orders WHERE id=?');
        $query->execute([$body['id']]);
        $status = $query->fetchColumn();
        if (!$status) fail(404, 'অর্ডারটি পাওয়া যায়নি।');
        if (isset($body['previous']) && $body['previous'] !== $status) {
            fail(409, 'স্ট্যাটাস বদলেছে। রিফ্রেশ করে আবার চেষ্টা করুন।');
        }
        $reviews = orderTableExists($db,'order_reviews');
        if (array_key_exists('version',$body)) {
            $version = 0;
            if ($reviews) {
                $read = $db->prepare('SELECT version FROM order_reviews WHERE orderId=?');
                $read->execute([$body['id']]);
                $version = (int)$read->fetchColumn();
                $read->closeCursor();
            }
            if ($version !== $body['version']) fail(409, 'অর্ডার বদলেছে। রিফ্রেশ করে আবার চেষ্টা করুন।');
        }
        if ($status !== $body['status']) {
            if ($status==='partial' && partialSettlement($db,$body['id'])) fail(409,'আগে আংশিক ডেলিভারির হিসাব খুলুন।');
            checkReopenedStock($db,$body['id'],$status,$body['status']);
            $db->prepare('UPDATE orders SET status=? WHERE id=?')->execute([$body['status'],$body['id']]);
            recordBusinessDate($db,$body['id'],$body['status']);
            recordOrderHistory($db,$body['id'],'admin',$status,$body['status']);
            if ($reviews) {
                $db->prepare('UPDATE order_reviews SET stage=NULL, version=version+1, updatedAt=? WHERE orderId=?')
                    ->execute([gmdate('c'),$body['id']]);
            }
        }
        return ['ok' => true];
    });
}

// The merchant's full account can include invoices from other stores. Keep it
// separate from local sales and never return recipient details or raw API errors.
function steadfastOverview(PDO $db, string $storage, callable $send): array
{
    $states = ['in_review','delivery_processing','cod_processing','return_requests'];
    $state = $_GET['state'] ?? null;
    $page = $_GET['page'] ?? '1';
    if (array_diff_key($_GET, ['state'=>true,'page'=>true])
        || ($state === null ? isset($_GET['page']) : !in_array($state, $states, true))
        || !is_string($page) || !preg_match('/^[1-9][0-9]{0,6}$/D', $page)) {
        fail(422, 'পার্সেলের বিভাগ বা পৃষ্ঠা সঠিক নয়।');
    }
    $keys = steadfastCredentials($db, $storage);
    throttle($db, 'parcel-states', 60, 60);
    $path = $state === null ? 'parcel_states' : "parcel_states/$state?page=$page&per_page=20";
    try {
        $reply = $send($path, $keys, null, true);
    } catch (RequestError $e) {
        throw $e;
    } catch (Throwable) {
        fail(502, 'Steadfast থেকে পার্সেলের তথ্য পাওয়া যায়নি। আবার চেষ্টা করুন।');
    }
    $data = $reply['body'];
    $code = $reply['http'] === 200 ? (int)($data['status'] ?? 200) : $reply['http'];
    if ($code !== 200 || isset($data['error'])) {
        steadfastRefusal($code);
    }
    $amount = static fn($value) => is_numeric($value) && is_finite((float)$value) && $value >= 0
        ? round((float)$value, 2) : null;
    if ($state === null) {
        $result = [];
        foreach ($states as $name) {
            $row = $data['states'][$name] ?? null;
            $count = filter_var($row['count'] ?? null, FILTER_VALIDATE_INT);
            if (!is_array($row) || $count === false || $count < 0 || is_bool($row['count'])) {
                continue;
            }
            $result[$name] = ['count'=>$count, 'amount'=>$name === 'return_requests'
                ? null : $amount($row['cod_amount'] ?? null)];
        }
        if (!$result) {
            fail(502, 'Steadfast-এর বর্তমান হিসাব পাওয়া যায়নি।');
        }
        return ['states'=>$result];
    }

    $rows = $data['data'] ?? null;
    if (!is_array($rows) || !array_is_list($rows) || count($rows) > 20) {
        fail(502, 'পার্সেলের তালিকা পাওয়া যায়নি।');
    }
    $items = [];
    $field = static fn($v) => (is_string($v) || is_int($v)) && strlen((string)$v) <= 150 ? (string)$v : null;
    foreach ($rows as $row) {
        if (!is_array($row) || (!$field($row['invoice'] ?? null) && !$field($row['consignment_id'] ?? null))) {
            fail(502, 'পার্সেলের তথ্য অসম্পূর্ণ।');
        }
        $items[] = ['invoice'=>$field($row['invoice'] ?? null), 'id'=>$field($row['consignment_id'] ?? null),
            'tracking'=>$field($row['tracking_code'] ?? null), 'status'=>$field($row['status'] ?? null),
            'amount'=>$amount($row['cod_amount'] ?? null)];
    }
    $last = filter_var($data['meta']['last_page'] ?? null, FILTER_VALIDATE_INT);
    return ['items'=>$items,'page'=>(int)$page,'hasNext'=>$last !== false && $page < $last && $page < 9999999];
}

// Only return documented report fields. Unknown or withheld values stay null.
function fraudCheck(PDO $db, string $storage, array $body, callable $send, bool $automatic = false): array
{
    if (count($body) !== 1 || !is_string($body['phone'] ?? null)) {
        fail(422, 'একটি মোবাইল নম্বর দিন।');
    }
    $phone = digits(trim($body['phone']));
    if (!preg_match('/^01[3-9][0-9]{8}$/D', $phone)) {
        fail(422, 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।');
    }
    $keys = steadfastCredentials($db, $storage);
    $key = hash('sha256', steadfastAccount($db) . ':' . $phone);
    $cache = array_filter($_SESSION['fraud'] ?? [], fn($row) => $row['checkedAt'] > time() - 600);
    if (!$automatic && isset($cache[$key])) {
        return ['report'=>$cache[$key], 'cached'=>true];
    }
    throttle($db, $automatic ? 'web-fraud' : 'fraud', 20, 60);
    try {
        $reply = $send('fraud_check/score/'.$phone, $keys, null, $automatic);
    } catch (RequestError $e) {
        throw $e;
    } catch (Throwable) {
        fail(502, 'Steadfast রিপোর্ট পাওয়া যায়নি। পরে আবার চেষ্টা করুন।');
    }
    $data = $reply['body'];
    $code = steadfastCode($reply);
    if ($code === 429 || (isset($data['error']) && isset($data['limit']))) {
        fail(429, 'Steadfast ফ্রড চেকের সীমা শেষ। পরে আবার চেষ্টা করুন।');
    }
    if ($code !== 200 || isset($data['error'])) {
        steadfastRefusal($code);
    }
    if (($data['phone'] ?? null) !== $phone || !array_intersect(array_keys($data),
        ['scoring_disabled','score','delivery_ratio','total_reports','delivered_count'])) {
        fail(502, 'এই নম্বরের নির্ভরযোগ্য রিপোর্ট পাওয়া যায়নি।');
    }
    $disabled = ($data['scoring_disabled'] ?? false) !== false;
    $report = ['checkedAt'=>time(), 'scoringDisabled'=>$disabled];
    foreach (['score','delivery_ratio','cancellation_ratio','return_ratio','total_reports','delivered_count','cancelled_count'] as $field) {
        $v = $data[$field] ?? null;
        $number = is_numeric($v) && is_finite((float)$v) && $v >= 0 ? $v + 0 : null;
        if (str_ends_with($field, '_ratio') && $number > 100) {
            $number = null;
        }
        $report[$field] = $disabled && $field === 'score' ? null : $number;
    }
    $report['level'] = !$disabled && is_string($data['level'] ?? null) ? mb_substr($data['level'], 0, 40) : null;
    $report['doubtful_reports'] = is_bool($data['doubtful_reports'] ?? null) ? $data['doubtful_reports'] : null;
    if ($automatic) return ['report'=>$report, 'cached'=>false];
    $cache[$key] = $report;
    $_SESSION['fraud'] = array_slice($cache, -24, null, true);
    return ['report'=>$report, 'cached'=>false];
}

function finishOrderResponse(): void
{
    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
    elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
    elseif (PHP_SAPI === 'cli-server') {
        if (ob_get_level()) ob_flush();
        flush();
    }
}

// Both entry points call this only after the first successful commit.
// The browser wake-up is independent of Telegram setup, timeouts and failures.
function sendOrderNotifications(PDO $db, string $storage, string $id, callable $push, callable $telegram): void
{
    try {
        notifyOrderDevices($db,$storage,$push);
    } catch (Throwable) {
        error_log('Mahera web push unavailable');
    }
    try {
        notifyTelegramOrder($db,$storage,$id,$telegram);
    } catch (Throwable) {
        error_log('Mahera Telegram unavailable');
    }
}

function dispatch(callable $send, callable $lookup, callable $push, callable $ads, callable $conversions, callable $graph, callable $telegram,
    ?callable &$afterResponse): array
{
    $path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    $method = $_SERVER['REQUEST_METHOD'];
    $routes = [
        '/api/site' => ['GET'], '/api/order' => ['POST'], '/api/session' => ['GET'],
        '/api/setup' => ['POST'], '/api/login' => ['POST'], '/api/logout' => ['POST'],
        '/api/password' => ['POST'], '/api/admin/site' => ['GET', 'POST'],
        '/api/dashboard' => ['GET'], '/api/steadfast/summary' => ['GET'],
        '/api/steadfast' => ['GET','POST'], '/api/steadfast/book' => ['POST'],
        '/api/steadfast/status' => ['POST'], '/api/steadfast/poll' => ['POST'],
        '/api/steadfast/webhook' => ['POST'], '/api/steadfast/token' => ['POST'],
        '/api/admin/fraud' => ['POST'], '/api/admin/fraud-key' => ['GET','POST'],
        '/api/admin/fraud-retry' => ['POST'], '/api/admin/advance' => ['POST'],
        '/api/steadfast/fraud' => ['POST'], '/api/admin/orders' => ['POST'],
        '/api/admin/review' => ['POST'], '/api/admin/order-history' => ['POST'],
        '/api/coupon' => ['POST'], '/api/track' => ['POST'],
        '/api/admin/coupons' => ['GET','POST'], '/api/admin/returns' => ['POST'],
        '/api/admin/business' => ['GET','POST'],
        '/api/admin/sales' => ['POST'], '/api/admin/clients' => ['POST'],
        '/api/admin/facebook-ads' => ['GET','POST'],
        '/api/admin/facebook-login' => ['GET','POST'], '/api/admin/ads-sync' => ['GET','POST'],
        '/api/admin/ads-controls' => ['POST'],
        '/api/admin/meta-pixel' => ['GET','POST'],
        '/api/admin/campaigns' => ['GET','POST'], '/api/admin/utm' => ['POST'],
        '/api/admin/partial' => ['GET','POST'], '/api/admin/stock-control' => ['GET','POST'],
        '/api/admin/return-analytics' => ['GET'],
        '/api/admin/product-profit' => ['GET'], '/api/admin/backups' => ['GET','POST'],
        '/api/admin/alerts' => ['GET','POST'], '/api/admin/telegram' => ['GET','POST'],
        '/api/admin/push' => ['POST'], '/api/admin/customer-tools' => ['POST'],
        '/api/admin/reconciliation' => ['POST'],
        '/api/admin/customers' => ['POST'],
        '/api/upload' => ['POST'], '/api/orders' => ['GET', 'POST'], '/api/status' => ['POST'],
    ];
    if (!isset($routes[$path])) {
        fail(404, 'ঠিকানা পাওয়া যায়নি।');
    }
    if (!in_array($method, $routes[$path], true)) {
        header('Allow: ' . implode(', ', $routes[$path]));
        fail(405, 'এই পদ্ধতিতে অনুরোধ করা যাবে না।');
    }
    if ($method === 'POST' && !in_array($_SERVER['HTTP_SEC_FETCH_SITE'] ?? 'none', ['same-origin', 'none'], true)) {
        fail(403, 'এই অনুরোধটি গ্রহণযোগ্য নয়।');
    }

    $storage = directory(getenv('MAHERA_STORAGE') ?: dirname(__DIR__) . '/storage');
    $db = database($storage);
    if ($path === '/api/site') {
        return siteData($db, true);
    }
    if ($path === '/api/coupon') return couponQuote($db,requestBody());
    if ($path === '/api/track') return trackOrder($db,requestBody());
    if ($path === '/api/order') {
        $createdPhone = null;
        $body = requestBody();
        $receipt = placeOrder($db, $body, $createdPhone);
        if ($createdPhone !== null) {
            // Order already committed. Keep network work outside the transaction and response.
            $purchase = null;
            try {
                $purchase = metaPurchasePlan($db,$body['metaPurchase'] ?? null,$receipt['id']);
                if ($purchase) $receipt['metaPurchase'] = $purchase['browser'];
            } catch (Throwable) {
                error_log('Mahera purchase tracking unavailable');
            }
            $afterResponse = static function () use ($db, $storage, $createdPhone, $send, $lookup, $receipt, $push, $purchase, $conversions, $telegram) {
                sendOrderNotifications($db,$storage,$receipt['id'],$push,$telegram);
                try {
                    checkWebOrder($db, $storage, $createdPhone, $send, $lookup, $receipt['id']);
                } catch (Throwable) {
                    // Never include phone numbers, keys or external errors in the receipt or logs.
                    error_log('Mahera web order verification unavailable');
                }
                if (isset($purchase['event'])) {
                    try {
                        metaPurchaseSend($db,$storage,$purchase,$conversions);
                    } catch (Throwable) {
                        error_log('Mahera purchase delivery unavailable');
                    }
                }
            };
        }
        return $receipt;
    }

    if ($path === '/api/steadfast/webhook') {
        return steadfastWebhook($db, $storage);
    }
    startSession($storage);
    $account = $db->query('SELECT passwordHash, authVersion FROM settings')->fetch();
    $background = $path === '/api/steadfast/poll' || ($_SERVER['HTTP_X_ADMIN_BACKGROUND'] ?? '') === '1';
    // Only the single owner has a positive authVersion. Legacy staff sessions
    // used -1 and are invalidated by the same check as expired owner sessions.
    $session = sessionInfo($account['authVersion'], !$background);
    $keyFile = $storage . '/setup-key.txt';
    if ($path === '/api/session') {
        if ($session['setupRequired']) {
            setupKey($db, $keyFile);
        } elseif ($session['authenticated']) {
            $session['owner'] = ownerIdentity($db, $account['authVersion']);
        }
        return $session;
    }
    $authPaths = ['/api/setup', '/api/login', '/api/logout'];
    if (!$session['authenticated'] && !in_array($path, $authPaths, true)) {
        fail(401, 'আবার লগইন করুন।');
    }
    if ($method === 'POST' && !hash_equals($session['csrf'], $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '')) {
        fail(403, 'সেশনটি আর বৈধ নয়। পেজ রিলোড করে আবার চেষ্টা করুন।');
    }
    if ($path === '/api/admin/partial') return partialDelivery($db,$method==='POST' ? requestBody() : null);
    if ($path === '/api/admin/stock-control') return stockControl($db,$method==='POST' ? requestBody() : null);
    if ($path === '/api/admin/return-analytics') return returnAnalytics($db,$_GET);
    if ($path === '/api/dashboard') automaticBackup($db,$storage);
    if ($path === '/api/admin/backups') {
        return manageBackups($db,$storage,$method==='POST' ? requestBody() : null);
    }
    if ($path === '/api/admin/campaigns') {
        session_write_close();
        return campaignReport($db,$storage,$method==='POST' ? requestBody() : null,$ads);
    }
    if ($path === '/api/admin/utm') return utmReport($db,requestBody());
    if ($path === '/api/admin/product-profit') return productProfitReport($db,$_GET);
    if ($path === '/api/admin/meta-pixel') {
        session_write_close();
        return metaPixelSettings($db,$storage,$method==='POST' ? requestBody() : null);
    }
    if (in_array($path,['/api/admin/facebook-login','/api/admin/ads-sync','/api/admin/ads-controls'],true)) {
        if (!metaPixelSecure()) fail(403,'Facebook সংযোগের জন্য HTTPS ব্যবহার করুন।');
        $body=$method==='POST' ? requestBody() : null;
        if ($path==='/api/admin/facebook-login') return adsLogin($db,$storage,$body,$graph,$ads);
        session_write_close();
        if ($path==='/api/admin/ads-sync') return adsSync($db,$storage,$body,$ads);
        return adsControls($db,$storage,$body,$graph);
    }
    if ($path === '/api/admin/facebook-ads') {
        session_write_close();
        return manageFacebookAds($db, $storage, $method === 'POST' ? requestBody() : null, $ads);
    }
    if ($path === '/api/admin/fraud-retry') {
        session_write_close();
        return retryWebFraud($db, $storage, requestBody(), $send, $lookup);
    }
    if ($path === '/api/steadfast/summary') {
        session_write_close();
        return steadfastOverview($db, $storage, $send);
    }
    if ($path === '/api/steadfast/poll') {
        session_write_close();
        return steadfastPoll($db, $storage, $send);
    }
    if ($path === '/api/admin/orders') {
        $created = false;
        $receipt = createManualOrder($db,requestBody(),$created);
        if ($created) {
            session_write_close();
            $afterResponse = static function () use ($db,$storage,$receipt,$push,$telegram) {
                sendOrderNotifications($db,$storage,$receipt['id'],$push,$telegram);
            };
        }
        return $receipt;
    }
    return match ($path) {
        '/api/admin/telegram' => telegramSettings($db,$storage,$method==='GET' ? null : requestBody(),$telegram),
        '/api/admin/advance' => saveWebAdvance($db, requestBody()),
        '/api/admin/order-history' => orderHistory($db,requestBody()),
        '/api/admin/review' => reviewOrders($db, requestBody()),
        '/api/admin/coupons' => manageCoupons($db,$method === 'GET' ? null : requestBody()),
        '/api/admin/returns' => manageReturns($db,requestBody()),
        '/api/admin/business' => $method === 'GET' ? readBusiness($db,$_GET) : writeBusiness($db,requestBody()),
        '/api/admin/customers' => customerHistory($db, requestBody()),
        '/api/admin/fraud-key' => fraudSettings($db, $storage, $method === 'GET' ? null : requestBody()),
        '/api/admin/fraud' => ownerFraudCheck($db, $storage, requestBody(), $send, $lookup),
        '/api/steadfast/fraud' => fraudCheck($db, $storage, requestBody(), $send),
        '/api/steadfast/token' => steadfastToken($db),
        '/api/admin/sales' => salesReport($db,requestBody()),
        '/api/admin/clients' => customerDirectory($db,requestBody()),
        '/api/admin/push' => pushSettings($db,$storage,requestBody(),$account['authVersion']),
        '/api/admin/customer-tools' => customerTools($db,requestBody()),
        '/api/admin/reconciliation' => reconcileCourier($db,requestBody()),
        '/api/admin/alerts' => orderAlerts($db,'owner',$method === 'GET' ? null : requestBody()),
        '/api/setup', '/api/login', '/api/logout', '/api/password' =>
            authenticate($db, $path, requestBody(), $keyFile, $account),
        '/api/admin/site' => $method === 'GET' ? siteData($db) : saveSite($db, requestBody()),
        '/api/dashboard' => dashboard($db),
        '/api/steadfast' => steadfastSettings($db, $storage, $method === 'GET' ? null : requestBody(), $send),
        '/api/steadfast/book' => steadfastBook($db, $storage, requestBody(), $send),
        '/api/steadfast/status' => steadfastStatus($db, $storage, requestBody(), $send),
        '/api/upload' => uploadImage(),
        '/api/orders' => listOrders($db, $method === 'POST' ? requestBody() : []),
        '/api/status' => updateStatus($db, requestBody()),
    };
}

require_once __DIR__ . '/validation.php';
require_once __DIR__ . '/steadfast.php';
require_once __DIR__ . '/fraud.php';
require_once __DIR__ . '/facebook_ads.php';
require_once __DIR__ . '/ads_login.php';
require_once __DIR__ . '/ads_controls.php';
require_once __DIR__ . '/ads_sync.php';
require_once __DIR__ . '/meta_pixel.php';
require_once __DIR__ . '/daily.php';
require_once __DIR__ . '/order_filters.php';
require_once __DIR__ . '/order_watch.php';
require_once __DIR__ . '/order_history.php';
require_once __DIR__ . '/manual.php';
require_once __DIR__ . '/sync.php';
require_once __DIR__ . '/business.php';
require_once __DIR__ . '/campaigns.php';
require_once __DIR__ . '/utm.php';
require_once __DIR__ . '/product_profit.php';
require_once __DIR__ . '/backups.php';
require_once __DIR__ . '/stock_control.php';
require_once __DIR__ . '/partial.php';
require_once __DIR__ . '/return_analytics.php';
require_once __DIR__ . '/customer_tools.php';
require_once __DIR__ . '/reconciliation.php';
require_once __DIR__ . '/push.php';
require_once __DIR__ . '/telegram.php';
require_once __DIR__ . '/insights.php';
require_once __DIR__ . '/alerts.php';
require_once __DIR__ . '/coupons.php';
require_once __DIR__ . '/returns.php';
require_once __DIR__ . '/tracking.php';
if (defined('MAHERA_RENDER')) {
    return;
}

function serveApi(callable $send, callable $lookup, callable $push, callable $ads, callable $conversions, ?callable $graph=null, ?callable $telegram=null): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    $afterResponse = null;
    try {
        $json = json_encode(dispatch($send, $lookup, $push, $ads, $conversions, $graph ?? __NAMESPACE__ . '\\adsGraph',
            $telegram ?? __NAMESPACE__ . '\\telegramHttp', $afterResponse), JSON_FLAGS);
        if (PHP_SAPI === 'cli-server' && in_array(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH),['/api/order','/api/admin/orders'],true)
            && !ini_get('zlib.output_compression')) {
            header('Content-Length: '.strlen($json));
        }
        if ($afterResponse && function_exists('ignore_user_abort')) ignore_user_abort(true);
        echo $json;
    } catch (RequestError $e) {
        http_response_code($e->getCode());
        echo json_encode(['error' => $e->getMessage()], JSON_FLAGS);
        return;
    } catch (Throwable $e) {
        error_log('Mahera API ' . get_class($e) . ' at ' . basename($e->getFile()) . ':' . $e->getLine());
        http_response_code(500);
        echo json_encode(['error' => 'সার্ভারে সমস্যা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।'], JSON_FLAGS);
        return;
    }

    // Shared hosts can disable shutdown registration. The receipt has already
    // been written, so a failed flush or delivery must never append an API error.
    if ($afterResponse !== null) {
        try {
            finishOrderResponse();
        } catch (Throwable) {
            error_log('Mahera response flush unavailable');
        }
        try {
            $afterResponse();
        } catch (Throwable) {
            error_log('Mahera post-order processing unavailable');
        }
    }
}

serveApi(__NAMESPACE__ . '\\steadfastHttp', __NAMESPACE__ . '\\fraudHttp', __NAMESPACE__ . '\\sendWebPush', __NAMESPACE__ . '\\facebookAdsHttp', __NAMESPACE__ . '\\metaPixelHttp');
