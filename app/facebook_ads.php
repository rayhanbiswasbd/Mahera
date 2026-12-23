<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// Read-only account, daily and campaign reports. Never pass credentials in the URL or expose Graph errors/paging URLs.
function facebookAdsHttp(string $id, #[\SensitiveParameter] string $token, bool $insights, array $range = [], ?string $campaignCursor = null): array
{
    if (!extension_loaded('curl')) fail(503, 'সার্ভারে PHP cURL চালু করুন।');
    $path = $insights
        ? '/insights?'.http_build_query([
            'level'=>'account', 'time_range'=>json_encode($range,JSON_THROW_ON_ERROR),
            'time_increment'=>1, 'limit'=>100,
            'fields'=>'account_id,spend,impressions,clicks,date_start,date_stop,actions',
        ], '', '&', PHP_QUERY_RFC3986)
        : '?fields=id,name,currency,timezone_name';
    if ($campaignCursor!==null) {
        $params = [
            'level'=>'campaign', 'time_range'=>json_encode($range,JSON_THROW_ON_ERROR), 'limit'=>100,
            'fields'=>'account_id,account_currency,campaign_id,campaign_name,date_start,date_stop,spend,impressions,clicks,actions,action_values',
        ];
        if ($campaignCursor!=='') $params['after']=$campaignCursor;
        $path = '/insights?'.http_build_query($params,'','&',PHP_QUERY_RFC3986);
    }
    $ch = curl_init('https://graph.facebook.com/v26.0/act_'.$id.$path);
    $raw = '';
    $limit = $campaignCursor===null ? 262144 : 2097152;
    $options = [
        CURLOPT_HTTPGET=>true, CURLOPT_FOLLOWLOCATION=>false,
        CURLOPT_HTTPHEADER=>['Accept: application/json', 'Authorization: Bearer '.$token],
        CURLOPT_CONNECTTIMEOUT=>4, CURLOPT_TIMEOUT=>10,
        CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2,
        CURLOPT_WRITEFUNCTION=>static function ($handle, string $chunk) use (&$raw,$limit): int {
            if (strlen($raw) + strlen($chunk) > $limit) return 0;
            $raw .= $chunk;
            return strlen($chunk);
        },
    ];
    if (PHP_OS_FAMILY === 'Windows' && defined('CURLSSLOPT_NATIVE_CA')) {
        $options[CURLOPT_SSL_OPTIONS] = CURLSSLOPT_NATIVE_CA;
    }
    if (!curl_setopt_array($ch, $options) || curl_exec($ch) === false) {
        fail(502, 'Meta-র সঙ্গে সংযোগ হয়নি। কিছুক্ষণ পরে আবার চেষ্টা করুন।');
    }
    return ['http'=>(int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE), 'body'=>json_decode($raw, true, 24)];
}

function facebookAdsResponse(#[\SensitiveParameter] array $reply): array
{
    $status = $reply['http'];
    $body = $reply['body'];
    $code = $body['error']['code'] ?? null;
    if ($status === 429 || in_array($code, [4,17,32,613,80000,80004], true)) {
        fail(429, 'Meta-র অনুরোধের সীমা শেষ। পরে চেষ্টা করুন।');
    }
    if ($status === 401 || $code === 190) {
        fail(422, 'Access Token সঠিক নয় বা মেয়াদ শেষ। নতুন টোকেন দিন।');
    }
    if (in_array($status, [400,403,404], true)) {
        fail(422, 'Ad Account ID, অ্যাকাউন্টে প্রবেশাধিকার এবং ads_read অনুমতি যাচাই করুন।');
    }
    if ($status !== 200 || !is_array($body) || isset($body['error'])) {
        fail(502, 'Meta থেকে সঠিক তথ্য পাওয়া যায়নি। পরে চেষ্টা করুন।');
    }
    return $body;
}

function facebookAdsRead(string $id, #[\SensitiveParameter] string $token, callable $fetch): array
{
    $info = facebookAdsResponse($fetch($id, $token, false));
    $name = $info['name'] ?? null;
    $currency = $info['currency'] ?? null;
    $zone = $info['timezone_name'] ?? null;
    if (($info['id'] ?? null) !== 'act_'.$id || !is_string($name) || trim($name)===''
        || mb_strlen($name)>256 || str_contains($name, $token)
        || !is_string($currency) || !preg_match('/^[A-Z]{3}$/D', $currency)
        || !is_string($zone) || !preg_match('~^[A-Za-z0-9+_./-]{1,100}$~D', $zone) || str_contains($zone, $token)) {
        fail(502, 'Meta থেকে সঠিক অ্যাকাউন্টের তথ্য পাওয়া যায়নি।');
    }
    $until = new \DateTimeImmutable('today', new \DateTimeZone('Asia/Dhaka'));
    $range = ['since'=>$until->modify('-6 days')->format('Y-m-d'), 'until'=>$until->format('Y-m-d')];
    $result = facebookAdsResponse($fetch($id, $token, true, $range));
    $rows = $result['data'] ?? null;
    if (!is_array($rows) || !array_is_list($rows) || count($rows)>7 || isset($result['paging']['next'])) {
        fail(502, 'Meta-র রিপোর্ট অসম্পূর্ণ। আবার চেষ্টা করুন।');
    }
    $daily = [];
    $totals = ['spend'=>0, 'clicks'=>0, 'impressions'=>0];
    foreach ($rows as $row) {
        if (($row['account_id'] ?? null) !== $id) fail(502, 'রিপোর্টের অ্যাকাউন্ট মেলেনি।');
        $date = $row['date_start'] ?? null;
        if (!is_string($date) || $date!==($row['date_stop'] ?? null) || $date < $range['since']
            || $date > $range['until'] || isset($daily[$date])
            || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D',$date,$parts)
            || !checkdate((int)$parts[2], (int)$parts[3], (int)$parts[1])) {
            fail(502, 'Meta-র দৈনিক রিপোর্টের তারিখ সঠিক নয়।');
        }
        $metrics = [];
        foreach (array_keys($totals) as $key) {
            $value = $row[$key] ?? null;
            $pattern = $key==='spend' ? '/^\d{1,12}(?:\.\d{1,8})?$/D' : '/^\d{1,15}$/D';
            if ((!is_string($value) && !is_int($value)) || !preg_match($pattern, (string)$value)) {
                fail(502, 'রিপোর্টের অঙ্ক অসম্পূর্ণ।');
            }
            $metrics[$key] = (string)$value;
            $totals[$key] += $value;
        }
        // These action types do not overlap. Never add a roll-up like "purchase" to pixel purchases.
        $actions = $row['actions'] ?? [];
        if (!is_array($actions) || !array_is_list($actions)) fail(502, 'Meta-র ফলাফল যাচাই করা যায়নি।');
        foreach ($actions as $action) {
            $key = match ($action['action_type'] ?? null) {
                'offsite_conversion.fb_pixel_purchase'=>'purchases',
                'onsite_conversion.messaging_conversation_started_7d'=>'messages',
                default=>null,
            };
            if ($key===null) continue;
            $value = $action['value'] ?? null;
            if (isset($metrics[$key]) || (!is_int($value) && !is_string($value))
                || !preg_match('/^\d{1,15}(?:\.0+)?$/D', (string)$value)) {
                fail(502, 'Meta-র ফলাফল যাচাই করা যায়নি।');
            }
            $metrics[$key] = (int)$value;
        }
        $daily[$date] = $metrics;
    }
    $report = !$rows ? null : [
        'spend'=>number_format($totals['spend'],2,'.',''), 'clicks'=>(string)$totals['clicks'],
        'impressions'=>(string)$totals['impressions'], 'date_start'=>$range['since'], 'date_stop'=>$range['until'],
    ];
    return ['name'=>trim($name), 'currency'=>$currency, 'timezone'=>$zone, 'report'=>$report,
        'checkedAt'=>gmdate('c'), 'daily'=>$daily] + $range;
}

function facebookAdsRow(PDO $db, string $id): ?array
{
    if (!orderTableExists($db, 'facebook_ads_accounts')) return null;
    $query = $db->prepare('SELECT version, credentials, snapshot FROM facebook_ads_accounts WHERE account_id=?');
    $query->execute([$id]);
    return $query->fetch(PDO::FETCH_ASSOC) ?: null;
}

function facebookAdsList(PDO $db): array
{
    $accounts = [];
    if (orderTableExists($db, 'facebook_ads_accounts')) {
        $query = $db->query('SELECT account_id, version, snapshot FROM facebook_ads_accounts ORDER BY rowid DESC');
        foreach ($query as $row) {
            $accounts[] = ['id'=>$row['account_id'], 'version'=>$row['version']]
                + json_decode($row['snapshot'], true, 8, JSON_THROW_ON_ERROR);
        }
    }
    return ['accounts'=>$accounts];
}

function facebookAdsToken(#[\SensitiveParameter] array $current, string $id, string $keyPath): string
{
    $data = base64_decode($current['credentials'], true);
    $token = $data !== false && strlen($data)>28
        ? openssl_decrypt(substr($data,28), 'aes-256-gcm', credentialKey($keyPath,false), OPENSSL_RAW_DATA,
            substr($data,0,12), substr($data,12,16), $id) : false;
    if ($token===false) fail(503, 'সংরক্ষিত টোকেন পড়া যায়নি। টোকেন বদলে আবার চেষ্টা করুন।');
    return $token;
}

function manageFacebookAds(PDO $db, string $storage, #[\SensitiveParameter] ?array $body, callable $fetch, ?array $link = null): array
{
    if (PHP_SAPI!=='cli' && (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS']==='off')
        && !in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1','::1'], true)) {
        fail(403, 'Facebook Ads সংযোগের জন্য HTTPS ব্যবহার করুন।');
    }
    if ($body === null) return facebookAdsList($db);
    $action = $body['action'] ?? null;
    $id = $body['accountId'] ?? null;
    $version = $body['version'] ?? null;
    $keys = ['action','accountId','version'];
    if ($action==='connect') $keys[] = 'accessToken';
    if ($action==='rate') $keys[] = 'bdtRate';
    if (!is_string($id) || !preg_match('/^(?:act_)?([1-9][0-9]{0,24})$/D', trim($id), $match)
        || !in_array($action, ['connect','refresh','disconnect','rate'], true)
        || !is_string($version) || ($version==='' ? $action!=='connect' : !preg_match('/^[a-f0-9]{32}$/D',$version))
        || array_diff(array_keys($body), $keys)) {
        fail(422, 'সঠিক Ad Account ID ও কাজ বেছে নিন।');
    }
    $id = $match[1];
    $current = facebookAdsRow($db, $id);
    $check = static function (?array $row) use ($version): void {
        if (($row['version'] ?? '') !== $version) {
            fail(409, 'অ্যাকাউন্টটি আগে যুক্ত হয়েছে বা তথ্য বদলেছে। তালিকা আবার খুলুন।');
        }
    };
    $check($current);
    if ($action==='disconnect') {
        writeTransaction($db,static function () use ($db,$id,$version) {
            $delete = $db->prepare('DELETE FROM facebook_ads_accounts WHERE account_id=? AND version=?');
            $delete->execute([$id,$version]);
            if (!$delete->rowCount()) fail(409, 'তালিকা আবার খুলে চেষ্টা করুন।');
            adsLinkChanged($db,$id,null);
            if (orderTableExists($db,'campaign_watch')) {
                $db->prepare('DELETE FROM campaign_watch WHERE accountId=?')->execute([$id]);
            }
        });
        return facebookAdsList($db);
    }
    $previous = $current ? json_decode($current['snapshot'], true, 8, JSON_THROW_ON_ERROR) : [];
    if ($action==='rate') {
        $rate = $body['bdtRate'] ?? null;
        if ($previous['currency']==='BDT' || !is_string($rate)
            || !preg_match('/^\d{1,6}(?:\.\d{1,6})?$/D',$rate) || (float)$rate <= 0) {
            fail(422, 'এক ইউনিটের দাম টাকায় লিখুন। প্রয়োজনে দশমিকের পরে ছয় ঘর পর্যন্ত দিতে পারেন।');
        }
        $previous['bdtRate'] = $rate;
        $update = $db->prepare('UPDATE facebook_ads_accounts SET version=?, snapshot=? WHERE account_id=? AND version=?');
        $update->execute([bin2hex(random_bytes(16)),json_encode($previous,JSON_FLAGS),$id,$version]);
        if (!$update->rowCount()) fail(409, 'তালিকা আবার খুলে চেষ্টা করুন।');
        return facebookAdsList($db);
    }
    $keyPath = $storage.'/facebook-ads.key';
    if ($action==='connect') {
        $token = $body['accessToken'] ?? null;
        if (!is_string($token) || !preg_match('~^[a-zA-Z0-9._+/=-]{16,4096}$~D', $token)) {
            fail(422, 'Meta থেকে পাওয়া Access Token দিন।');
        }
    } else {
        adsCheckExpiry($db,$id);
        $fetch = adsWatchToken($db,$id,$version,$fetch);
        $token = facebookAdsToken($current,$id,$keyPath);
    }
    throttle($db,'facebook-ads',20,60);
    // No SQLite write lock while waiting for Meta. Reject a concurrent edit or disconnect.
    $snapshot = facebookAdsRead($id, $token, $fetch);
    if (isset($previous['bdtRate']) && $snapshot['currency']===$previous['currency']) {
        $snapshot['bdtRate'] = $previous['bdtRate'];
    }
    writeTransaction($db, static function () use ($db,$id,$check,$keyPath,$snapshot,$token,$action,$link) {
        $check(facebookAdsRow($db,$id));
        $db->exec('CREATE TABLE IF NOT EXISTS facebook_ads_accounts (
            account_id TEXT PRIMARY KEY NOT NULL, version TEXT NOT NULL,
            credentials TEXT NOT NULL, snapshot TEXT NOT NULL
        )');
        // Never generate a replacement key while another saved token depends on the original.
        $first = !$db->query('SELECT 1 FROM facebook_ads_accounts LIMIT 1')->fetchColumn();
        $key = credentialKey($keyPath, $first);
        $iv = random_bytes(12);
        $cipher = openssl_encrypt($token, 'aes-256-gcm', $key,
            OPENSSL_RAW_DATA, $iv, $tag, $id);
        if ($cipher===false || strlen($tag)!==16) fail(503, 'টোকেন সেভ করা যায়নি।');
        $db->prepare('INSERT INTO facebook_ads_accounts(account_id,version,credentials,snapshot) VALUES(?,?,?,?)
            ON CONFLICT(account_id) DO UPDATE SET version=excluded.version, credentials=excluded.credentials,
                snapshot=excluded.snapshot')
            ->execute([$id,bin2hex(random_bytes(16)),base64_encode($iv.$tag.$cipher),json_encode($snapshot,JSON_FLAGS)]);
        if ($action==='connect') adsLinkChanged($db,$id,$link);
    });
    return facebookAdsList($db);
}
