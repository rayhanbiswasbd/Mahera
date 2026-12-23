<?php
declare(strict_types=1);

namespace Mahera;

use PDO;
use Throwable;

function metaPixelSecure(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1','::1'], true);
}

function metaPixelRow(PDO $db): ?array
{
    if (!orderTableExists($db,'meta_pixel')) return null;
    return $db->query('SELECT * FROM meta_pixel WHERE id=1')->fetch(PDO::FETCH_ASSOC) ?: null;
}

// Only expose a valid public destination and the scope of checkout consent to storefront pages.
function metaPixelPublic(PDO $db): ?array
{
    if (!metaPixelSecure() || !orderTableExists($db,'meta_pixel')) return null;
    $row = $db->query('SELECT pixel_id, token IS NOT NULL AS capi FROM meta_pixel WHERE id=1 AND enabled=1')
        ->fetch(PDO::FETCH_ASSOC);
    if (!$row || !preg_match('/^[1-9]\d{4,24}$/D',$row['pixel_id'])) return null;
    return ['pixelId'=>$row['pixel_id'], 'capi'=>(bool)$row['capi']];
}

function metaPixelState(?array $row): array
{
    return [
        'pixelId'=>$row['pixel_id'] ?? '', 'version'=>$row['version'] ?? '',
        'enabled'=>(bool)($row['enabled'] ?? false), 'hasToken'=>isset($row['token']),
        'accepted'=>$row['accepted'] ?? 0, 'failed'=>$row['failed'] ?? 0,
        'lastStatus'=>$row['last_status'] ?? '', 'lastAt'=>$row['last_at'] ?? null,
    ];
}

function metaPixelEncrypt(string $storage, string $id, #[\SensitiveParameter] string $token): string
{
    $key = credentialKey($storage.'/meta-pixel.key',true);
    $iv = random_bytes(12);
    $cipher = openssl_encrypt($token,'aes-256-gcm',$key,OPENSSL_RAW_DATA,$iv,$tag,$id);
    if ($cipher===false || strlen($tag)!==16) fail(503,'টোকেন সেভ করা যায়নি।');
    return base64_encode($iv.$tag.$cipher);
}

function metaPixelSettings(PDO $db, string $storage, #[\SensitiveParameter] ?array $body): array
{
    if (!metaPixelSecure()) fail(403,'Pixel সেটিংসের জন্য HTTPS ব্যবহার করুন।');
    if ($body===null) return metaPixelState(metaPixelRow($db));
    $action = $body['action'] ?? null;
    $version = $body['version'] ?? null;
    $allowed = ['action','version'];
    if ($action==='save') $allowed = array_merge($allowed,['pixelId','enabled','accessToken','removeToken']);
    if (!in_array($action,['save','disconnect'],true) || array_diff(array_keys($body),$allowed)
        || !is_string($version) || ($version!=='' && !preg_match('/^[a-f0-9]{32}$/D',$version))) {
        fail(422,'সেটিংসের তথ্য যাচাই করুন।');
    }
    return writeTransaction($db,static function () use ($db,$storage,$body,$version,$action): array {
        $row = metaPixelRow($db);
        if (($row['version'] ?? '')!==$version) fail(409,'অন্য জায়গায় সেটিংস বদলেছে। পেজ রিফ্রেশ করুন।');
        if ($action==='disconnect') {
            if ($row) $db->exec('DELETE FROM meta_pixel WHERE id=1');
            return metaPixelState(null);
        }
        $id = $body['pixelId'] ?? null;
        $enabled = $body['enabled'] ?? null;
        $token = $body['accessToken'] ?? '';
        $remove = $body['removeToken'] ?? false;
        if (!is_string($id) || !preg_match('/^[1-9][0-9]{4,24}$/D',$id) || !is_bool($enabled)) {
            fail(422,'সঠিক সংখ্যার Pixel ID ও ট্র্যাকিং অবস্থা দিন।');
        }
        if (!is_string($token) || !is_bool($remove) || ($token!=='' && ($remove
            || !preg_match('~^[A-Za-z0-9._+/=-]{16,4096}$~D',$token)))) {
            fail(422,'Events Manager থেকে নেওয়া Conversions API টোকেন দিন।');
        }
        $same = ($row['pixel_id'] ?? null)===$id;
        $secret = $same && !$remove ? $row['token'] : null;
        if ($token!=='') $secret = metaPixelEncrypt($storage,$id,$token);
        $db->exec("CREATE TABLE IF NOT EXISTS meta_pixel (
            id INTEGER PRIMARY KEY CHECK(id=1), pixel_id TEXT NOT NULL, enabled INTEGER NOT NULL,
            token TEXT, version TEXT NOT NULL, accepted INTEGER DEFAULT 0, failed INTEGER DEFAULT 0,
            last_status TEXT DEFAULT '', last_at TEXT
        )");
        $db->prepare('INSERT INTO meta_pixel (id,pixel_id,enabled,token,version) VALUES (1,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET pixel_id=excluded.pixel_id, enabled=excluded.enabled,
            token=excluded.token, version=excluded.version')
            ->execute([$id,(int)$enabled,$secret,bin2hex(random_bytes(16))]);
        if (!$same || $secret!==$row['token']) {
            $db->exec("UPDATE meta_pixel SET accepted=0, failed=0, last_status='', last_at=NULL WHERE id=1");
        }
        return metaPixelState(metaPixelRow($db));
    });
}

// Only the first committed web order reaches this hook. An untrusted client can
// consent to the configured pixel, never select another destination or price.
function metaPurchasePlan(PDO $db, #[\SensitiveParameter] mixed $choice, string $id): ?array
{
    if (!is_array($choice) || ($choice['consent'] ?? null)!==true || !metaPixelSecure()) return null;
    $config = metaPixelRow($db);
    if (!$config || !$config['enabled'] || $config['pixel_id']!==($choice['pixelId'] ?? null)
        || isset($config['token'])!==($choice['capi'] ?? null)) return null;

    $eventId = bin2hex(random_bytes(16));
    $plan = ['browser'=>['pixelId'=>$config['pixel_id'], 'eventId'=>$eventId], 'version'=>$config['version']];
    if (!isset($config['token'])) return $plan;
    $query = $db->prepare('SELECT createdAt,slug,total,quantity,phone FROM orders WHERE id=?');
    $query->execute([$id]);
    $order = $query->fetch(PDO::FETCH_ASSOC);
    $domain = siteData($db)['site']['domain'];
    $user = ['ph'=>[hash('sha256','88'.$order['phone'])]];
    $agent = $_SERVER['HTTP_USER_AGENT'] ?? '';
    if ($agent!=='' && strlen($agent)<=1024 && preg_match('/^[^\x00-\x1F\x7F]+$/uD',$agent)) {
        $user['client_user_agent'] = $agent;
    }
    $click = $choice['fbclid'] ?? null;
    if (is_string($click) && preg_match('/^[a-zA-Z0-9_-]{1,500}$/D',$click)) {
        $user['fbc'] = 'fb.1.'.(string)(int)floor(microtime(true)*1000).'.'.$click;
    }
    foreach (['fbp','fbc'] as $field) {
        $value = $_COOKIE['_'.$field] ?? null;
        if (!isset($user[$field]) && is_string($value)
            && preg_match('/^fb\.\d{1,3}\.\d{13}\.[a-zA-Z0-9_-]{1,500}$/D',$value)) {
            $user[$field] = $value;
        }
    }
    $plan['event'] = [
        'event_name'=>'Purchase', 'event_id'=>$eventId, 'event_time'=>strtotime($order['createdAt']),
        'action_source'=>'website', 'event_source_url'=>'https://'.$domain.'/'.$order['slug'],
        'user_data'=>$user,
        'custom_data'=>['currency'=>'BDT', 'value'=>(int)$order['total'], 'content_type'=>'product',
            'content_ids'=>[$order['slug']], 'num_items'=>(int)$order['quantity']],
    ];
    return $plan;
}

// Fixed Graph endpoint, no query secrets, redirects or upstream error text.
function metaPixelHttp(string $id, #[\SensitiveParameter] string $token, #[\SensitiveParameter] array $event): array
{
    if (!extension_loaded('curl')) return ['http'=>0,'body'=>null];
    $ch = curl_init('https://graph.facebook.com/v26.0/'.$id.'/events');
    $raw = '';
    $options = [
        CURLOPT_POST=>true, CURLOPT_FOLLOWLOCATION=>false, CURLOPT_CONNECTTIMEOUT=>2, CURLOPT_TIMEOUT=>5,
        CURLOPT_SSL_VERIFYHOST=>2, CURLOPT_SSL_VERIFYPEER=>true,
        CURLOPT_HTTPHEADER=>['Accept: application/json', 'Content-Type: application/x-www-form-urlencoded'],
        CURLOPT_POSTFIELDS=>http_build_query(['data'=>json_encode([$event],JSON_FLAGS),'access_token'=>$token],'','&',PHP_QUERY_RFC3986),
        CURLOPT_WRITEFUNCTION=>static function ($handle,string $chunk) use (&$raw): int {
            if (strlen($raw)+strlen($chunk)>65536) return 0;
            $raw .= $chunk;
            return strlen($chunk);
        },
    ];
    if (PHP_OS_FAMILY==='Windows' && defined('CURLSSLOPT_NATIVE_CA')) $options[CURLOPT_SSL_OPTIONS]=CURLSSLOPT_NATIVE_CA;
    if (!curl_setopt_array($ch,$options) || curl_exec($ch)===false) return ['http'=>0,'body'=>null];
    return ['http'=>(int)curl_getinfo($ch,CURLINFO_RESPONSE_CODE),'body'=>json_decode($raw,true,12)];
}

function metaPurchaseSend(PDO $db, string $storage, #[\SensitiveParameter] array $plan, callable $send): void
{
    $id = $plan['browser']['pixelId'];
    for ($attempt=0; $attempt<2; $attempt++) {
        // Check again after checkout and before retrying. Never reroute a purchase.
        $config = metaPixelRow($db);
        if (!$config || !$config['enabled'] || !isset($config['token']) || $config['version']!==$plan['version']) return;
        $status = 'key';
        $http = null;
        try {
            $raw = base64_decode($config['token'],true);
            $token = $raw && strlen($raw)>28 ? openssl_decrypt(substr($raw,28),'aes-256-gcm',
                credentialKey($storage.'/meta-pixel.key',false), OPENSSL_RAW_DATA,substr($raw,0,12),substr($raw,12,16),$id) : false;
            if ($token===false) break;
            $status = 'retry';
            $response = $send($id,$token,$plan['event']);
            $http = $response['http'];
            $body = $response['body'];
            if ($http>=200 && $http<300 && ($body['events_received'] ?? null)===1 && !isset($body['error'])) {
                $status = 'accepted';
            } elseif ($http===401 || $http===403 || ($body['error']['code'] ?? null)===190) {
                $status = 'token';
            } elseif ($http!==0 && $http<500 && $http!==429) {
                $status = 'rejected';
            }
        } catch (Throwable) {
            // Preserve a sanitized status even if credentials or the transport fail.
        }
        if ($status!=='retry' || $attempt>0 || $http===429) break;
        usleep(250000);
    }
    $ok = (int)($status==='accepted');
    $db->prepare('UPDATE meta_pixel SET accepted=accepted+?, failed=failed+?, last_status=?, last_at=? WHERE id=1 AND version=?')
        ->execute([$ok,1-$ok,$status,gmdate('c'),$plan['version']]);
}
