<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Coupon codes are immutable. A separate row stores the saving on each accepted
// order so editing, pausing or cancelling never reprices past purchases.
function couponCode(array $body): string
{
    if (!array_key_exists('coupon',$body)) return '';
    $value = $body['coupon'];
    if (!is_string($value)) fail(422,'সঠিক কুপন কোড দিন।');
    $code = strtoupper(digits(trim($value)));
    if ($code !== '' && !preg_match('/^[A-Z0-9][A-Z0-9_-]{2,31}$/D',$code)) {
        fail(422,'কোডে ৩ থেকে ৩২টি ইংরেজি অক্ষর, সংখ্যা, হাইফেন বা আন্ডারস্কোর দিন। প্রথমে অক্ষর বা সংখ্যা দিন।');
    }
    return $code;
}

function couponDay(): string
{
    return (new \DateTimeImmutable('today',new \DateTimeZone('Asia/Dhaka')))->format('Y-m-d');
}

function couponState(array $row, string $today): string
{
    if (!$row['active']) return 'paused';
    if ($row['startsOn'] > $today) return 'upcoming';
    if ($row['endsOn'] !== '' && $row['endsOn'] < $today) return 'expired';
    if ($row['maxUses'] && $row['uses'] >= $row['maxUses']) return 'exhausted';
    return 'active';
}

// Checkout calls this inside the existing BEGIN IMMEDIATE transaction, after
// the request-id check. The quote endpoint does not reserve a use.
function couponDiscount(PDO $db, string $code, int $subtotal): int
{
    if ($code === '') return 0;
    $row = null;
    if (orderTableExists($db,'coupons')) {
        $query = $db->prepare('SELECT c.*,
            (SELECT COUNT(*) FROM coupon_redemptions r WHERE r.code=c.code) AS uses
            FROM coupons c WHERE c.code=?');
        $query->execute([$code]);
        $row = $query->fetch();
    }
    if (!$row || couponState($row,couponDay()) !== 'active') {
        fail(422,'কুপনটি সঠিক নয় অথবা এখন ব্যবহার করা যাচ্ছে না।');
    }
    if ($subtotal < $row['minimum']) {
        fail(422,'এই কুপনের জন্য পণ্যের দাম কমপক্ষে ৳'.$row['minimum'].' হতে হবে।');
    }
    // Whole taka, rounded half up. Delivery fees are never discounted.
    $discount = $row['kind']==='fixed' ? $row['amount'] : intdiv($subtotal*$row['amount']+50,100);
    if ($discount < 1) fail(422,'এই মূল্যে কুপনের ছাড় এক টাকার কম।');
    return min($subtotal,$discount,$row['cap'] ?: $subtotal);
}

function couponQuote(PDO $db, array $body): array
{
    throttle($db,'coupon',40,60);
    $code = couponCode($body);
    $qty = $body['quantity'] ?? null;
    $index = $body['variant'] ?? null;
    if ($code === '' || !is_int($qty) || $qty<1 || $qty>20 || !is_int($index)
        || !is_string($body['slug'] ?? null) || !is_int($body['revision'] ?? null)) {
        fail(422,'কুপন কোড, পণ্য ও পরিমাণ যাচাই করুন।');
    }
    $data = siteData($db,true);
    if (!$data['site']['showOrder'] || $data['revision'] !== $body['revision']) {
        fail(409,'সাইটের তথ্য বদলেছে। পেজ রিলোড করে আবার চেষ্টা করুন।');
    }
    $product = array_column($data['site']['products'],null,'slug')[$body['slug']] ?? null;
    $variant = $product['variants'][$index] ?? null;
    if (!$variant) fail(422,'নির্বাচিত পণ্যটি পাওয়া যায়নি।');
    $subtotal = $qty*$variant['price'];
    $discount = couponDiscount($db,$code,$subtotal);
    return compact('code','discount','subtotal');
}

function recordCoupon(PDO $db, string $id, string $code, int $discount): void
{
    $db->prepare('INSERT INTO coupon_redemptions(orderId,code,discount,createdAt) VALUES (?,?,?,?)')
        ->execute([$id,$code,$discount,gmdate('c')]);
}

function withCoupons(PDO $db, array $orders): array
{
    if (!$orders || !orderTableExists($db,'coupon_redemptions')) return $orders;
    $ids = array_column($orders,'id');
    $query = $db->prepare('SELECT orderId, code AS coupon, discount FROM coupon_redemptions WHERE orderId IN ('.
        implode(',',array_fill(0,count($ids),'?')).')');
    $query->execute($ids);
    $rows = $query->fetchAll(PDO::FETCH_UNIQUE | PDO::FETCH_ASSOC);
    foreach ($orders as $i=>$order) {
        if (isset($rows[$order['id']])) $orders[$i] += $rows[$order['id']];
    }
    return $orders;
}

function couponList(PDO $db): array
{
    $today = couponDay();
    $coupons = [];
    if (orderTableExists($db,'coupons')) {
        $query = $db->query('SELECT c.*, COALESCE(r.uses,0) AS uses, COALESCE(r.given,0) AS given
            FROM coupons c LEFT JOIN (SELECT code,COUNT(*) AS uses,SUM(discount) AS given
            FROM coupon_redemptions GROUP BY code) r ON r.code=c.code ORDER BY c.updatedAt DESC, c.rowid DESC');
        foreach ($query as $row) {
            $row['active'] = (bool)$row['active'];
            $row['state'] = couponState($row,$today);
            $coupons[] = $row;
        }
    }
    return compact('today','coupons');
}

function couponRules(array $body): array
{
    $kind = $body['kind'] ?? null;
    if (!in_array($kind,['fixed','percent'],true)) fail(422,'ছাড়ের ধরন বেছে নিন।');
    $amount = $body['amount'] ?? null;
    // A web order is limited to 20 units at up to 1,000,000 taka each.
    if (!is_int($amount) || $amount < 1 || $amount > ($kind==='percent'?100:20000000)) {
        fail(422,$kind==='percent'?'ছাড়ের হার ১ থেকে ১০০ শতাংশের মধ্যে দিন।':'টাকায় ছাড়ের সঠিক পরিমাণ দিন।');
    }
    foreach (['minimum','cap','maxUses'] as $key) {
        if (!is_int($body[$key] ?? null) || $body[$key]<0 || $body[$key]>20000000) {
            fail(422,'ন্যূনতম মূল্য, ছাড়ের সীমা ও ব্যবহারসংখ্যা যাচাই করুন।');
        }
    }
    if ($kind==='fixed' && $body['cap']) fail(422,'শুধু শতকরা ছাড়ের সর্বোচ্চ সীমা দেওয়া যায়।');
    $start = $body['startsOn'] ?? null;
    $end = $body['endsOn'] ?? null;
    foreach ([$start,$end] as $day) {
        orderDay($day);
        if ($day !== '' && $day<'0001-01-01') fail(422,'তারিখ যাচাই করুন।');
    }
    if ($end !== '' && $start>$end) fail(422,'শেষ তারিখ শুরুর তারিখের আগে হতে পারে না।');
    return [$kind,$amount,$body['minimum'],$body['cap'],$body['maxUses'],$start,$end];
}

function manageCoupons(PDO $db, ?array $body): array
{
    if ($body === null) return couponList($db);
    $action = $body['action'] ?? null;
    $code = couponCode(['coupon'=>$body['code'] ?? '']);
    $version = $body['version'] ?? null;
    if (!in_array($action,['save','toggle'],true) || $code==='' || !is_bool($body['active'] ?? null)
        || !is_int($version) || $version<0 || ($action==='toggle' && !$version)) {
        fail(422,'কুপন কোড ও তথ্য যাচাই করুন।');
    }
    $active = (int)$body['active'];
    $rules = $action==='save' ? couponRules($body) : [];
    return writeTransaction($db,function () use ($db,$action,$code,$active,$version,$rules,$body) {
        $db->exec("CREATE TABLE IF NOT EXISTS coupons (
            code TEXT PRIMARY KEY, kind TEXT NOT NULL, amount INTEGER NOT NULL,
            minimum INTEGER NOT NULL, cap INTEGER NOT NULL, maxUses INTEGER NOT NULL,
            startsOn TEXT NOT NULL, endsOn TEXT NOT NULL, active INTEGER NOT NULL,
            version INTEGER NOT NULL DEFAULT 1, updatedAt TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS coupon_redemptions (
            orderId TEXT PRIMARY KEY REFERENCES orders(id), code TEXT NOT NULL REFERENCES coupons(code),
            discount INTEGER NOT NULL CHECK(discount>0), createdAt TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS couponUsage ON coupon_redemptions(code)");
        $time = gmdate('c');
        if (!$version) {
            $insert = $db->prepare('INSERT INTO coupons
                (code,kind,amount,minimum,cap,maxUses,startsOn,endsOn,active,updatedAt)
                VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING');
            $insert->execute([$code,...$rules,$active,$time]);
            if (!$insert->rowCount()) fail(409,'এই কোডটি আগেই তৈরি হয়েছে। অন্য কোড দিন।');
        } else {
            if ($action==='save' && $body['maxUses']) {
                $used = $db->prepare('SELECT COUNT(*) FROM coupon_redemptions WHERE code=?');
                $used->execute([$code]);
                if ($body['maxUses'] < $used->fetchColumn()) fail(422,'ইতিমধ্যে ব্যবহৃত সংখ্যার কম সীমা দেওয়া যাবে না।');
            }
            $fields = $action==='save' ? 'kind=?,amount=?,minimum=?,cap=?,maxUses=?,startsOn=?,endsOn=?,' : '';
            $update = $db->prepare("UPDATE coupons SET $fields active=?,updatedAt=?,version=version+1
                WHERE code=? AND version=?");
            $update->execute([...$rules,$active,$time,$code,$version]);
            if (!$update->rowCount()) fail(409,'কুপনটি অন্য জায়গায় বদলেছে। পেজ রিলোড করে আবার চেষ্টা করুন।');
        }
        return couponList($db);
    });
}
