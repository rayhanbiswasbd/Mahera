<?php
declare(strict_types=1);

namespace Mahera;

use PDO;
use RuntimeException;

// Only a wake-up signal leaves the server. The worker supplies fixed Bengali text.
// No customer data, notification content, auth secret or browser encryption keys.
function pushOrigin(string $endpoint): ?string
{
    if (strlen($endpoint)>2048 || !preg_match(
        '~^https://([a-z0-9.-]+)/[a-zA-Z0-9_./?&=%:+-]+$~D', $endpoint, $match)) return null;
    $host = $match[1];
    $allowed = in_array($host, ['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'],true)
        || preg_match('/^[a-z0-9-]+\.notify\.windows\.com$/D', $host);
    return $allowed ? 'https://'.$host : null;
}

function pushB64(string $value): string
{
    return rtrim(strtr(base64_encode($value),'+/','-_'),'=');
}

function pushKey(string $storage,bool $create = false): array
{
    $file = $storage.'/webpush.pem';
    if (!extension_loaded('openssl') || !extension_loaded('curl')) fail(503,'পুশ সেবার জন্য OpenSSL ও cURL চালু করুন।');
    if ($create && !is_file($file)) {
        $config = ['private_key_type'=>OPENSSL_KEYTYPE_EC,'curve_name'=>'prime256v1'];
        $bundled = dirname(PHP_BINARY).'/extras/ssl/openssl.cnf';
        if (PHP_OS_FAMILY==='Windows' && is_file($bundled)) $config['config'] = $bundled;
        $key = @openssl_pkey_new($config);
        if (!$key || !@openssl_pkey_export($key,$pem,null,$config)) fail(503,'সার্ভারের পুশ কী তৈরি করা যায়নি।');
        // Callers creating keys hold a SQLite write lock. Never overwrite a key on disk.
        $handle = @fopen($file,'xb');
        if (!$handle) fail(503,'পুশ কী সেভ করা যায়নি।');
        try {
            if (fwrite($handle,$pem)!==strlen($pem)) fail(503,'পুশ কী লেখা যায়নি।');
        } finally { fclose($handle); }
    }
    $key = @openssl_pkey_get_private((string)@file_get_contents($file));
    $ec = $key ? (openssl_pkey_get_details($key)['ec'] ?? []) : [];
    if (($ec['curve_name'] ?? '')!=='prime256v1') fail(503,'সার্ভারের পুশ কী পাওয়া যায়নি।');
    $public = "\x04".str_pad($ec['x'],32,"\0",STR_PAD_LEFT).str_pad($ec['y'],32,"\0",STR_PAD_LEFT);
    return [$key,pushB64($public)];
}

function forgetPushDevice(PDO $db, mixed $id): void
{
    if (is_string($id) && orderTableExists($db,'push_devices')) {
        $db->prepare('DELETE FROM push_devices WHERE id=?')->execute([$id]);
    }
}

function pushSettings(PDO $db, string $storage, array $body, int $version): array
{
    $action = $body['action'] ?? null;
    if (in_array($action,['prepare','enable'],true) && (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS']==='off')) {
        if (!in_array($_SERVER['REMOTE_ADDR'] ?? '',['127.0.0.1','::1'],true)) fail(403,'পুশ নোটিফিকেশনের জন্য HTTPS ব্যবহার করুন।');
    }
    if (!in_array($action,['status','prepare','enable','disable','clear'],true)) fail(422,'পুশ সেটিংস সঠিক নয়।');
    $endpoint = $body['endpoint'] ?? '';
    if (!is_string($endpoint) || ($endpoint!=='' && !pushOrigin($endpoint)) || ($action==='enable' && !$endpoint)) {
        fail(422,'এই ব্রাউজারের পুশ ঠিকানা সমর্থিত নয়।');
    }
    $id = $endpoint!=='' ? hash('sha256',$endpoint) : ($body['device'] ?? '');
    if (!is_string($id) || ($id!=='' && !preg_match('/^[0-9a-f]{64}$/D',$id))) fail(422,'ডিভাইসের তথ্য সঠিক নয়।');
    return writeTransaction($db, function () use ($db,$storage,$action,$version,$endpoint,$id,$body) {
        // Recheck under the lock in case another device changed the password.
        if ($version<=0 || (int)$db->query('SELECT authVersion FROM settings')->fetchColumn()!==$version) {
            fail(401,'আবার লগইন করুন।');
        }
        $public = null;
        if ($action==='prepare' || $action==='enable') {
            [, $public] = pushKey($storage,$action==='prepare');
        } elseif ($action==='status' && is_file($storage.'/webpush.pem')) {
            // Revocation remains available even if signing is temporarily unavailable.
            try { [, $public] = pushKey($storage); }
            catch (RequestError) { $public = null; }
        }
        if ($action==='enable') {
            if (($body['publicKey'] ?? null)!==$public) fail(409,'পুশ কী বদলেছে। পেজ রিফ্রেশ করুন।');
            $db->exec('CREATE TABLE IF NOT EXISTS push_devices (
                id TEXT PRIMARY KEY, endpoint TEXT NOT NULL, version INTEGER NOT NULL, createdAt INTEGER NOT NULL
            )');
            $db->prepare('DELETE FROM push_devices WHERE version<>?')->execute([$version]);
            $size = $db->prepare('SELECT COUNT(*) FROM push_devices WHERE id<>?');
            $size->execute([$id]);
            if ($size->fetchColumn()>=6) fail(409,'৬টি ডিভাইস চালু আছে। আগে পুরোনো সংযোগ বন্ধ করুন।');
            $db->prepare('INSERT OR REPLACE INTO push_devices VALUES (?,?,?,?)')->execute([$id,$endpoint,$version,time()]);
        } elseif ($action==='disable') {
            forgetPushDevice($db, $id);
        } elseif ($action==='clear' && orderTableExists($db,'push_devices')) {
            $db->exec('DELETE FROM push_devices');
        }
        $count = 0;
        $enabled = false;
        if (orderTableExists($db,'push_devices')) {
            $list = $db->prepare('SELECT id FROM push_devices WHERE version=?');
            $list->execute([$version]);
            $ids = $list->fetchAll(PDO::FETCH_COLUMN);
            $count = count($ids);
            $enabled = in_array($id,$ids,true);
        }
        if ($enabled) $_SESSION['pushDevice']=$id;
        elseif (in_array($action,['clear','disable'],true)) unset($_SESSION['pushDevice']);
        return ['publicKey'=>$public,'enabled'=>$enabled,'count'=>$count,'device'=>$enabled?$id:null];
    });
}

// RFC 8292 VAPID. OpenSSL signs in ASN.1 DER. JOSE ES256 uses two fixed-width integers.
function pushAuthorization(string $origin, string $subject, array $keys): string
{
    [$private,$public]=$keys;
    $jwt = pushB64('{"typ":"JWT","alg":"ES256"}').'.'.pushB64(json_encode([
        'aud'=>$origin,'exp'=>time()+7200,'sub'=>$subject
    ],JSON_FLAGS));
    if (!openssl_sign($jwt,$der,$private,OPENSSL_ALGO_SHA256)) throw new RuntimeException('Push signature');
    $pos=2;
    $raw='';
    for ($i=0;$i<2;$i++) {
        if (($der[$pos++] ?? '')!=="\x02") throw new RuntimeException('Push signature format');
        $n=ord($der[$pos++]);
        $bytes=ltrim(substr($der,$pos,$n),"\0");
        if ($n<1 || $n>33 || strlen($bytes)>32) throw new RuntimeException('Push signature size');
        $raw.=str_pad($bytes,32,"\0",STR_PAD_LEFT);
        $pos+=$n;
    }
    return 'vapid t='.$jwt.'.'.pushB64($raw).', k='.$public;
}

// Apple asks senders to refresh a token at most hourly. Keep the authorization
// under the same private directory as the key. No device URLs go into this file.
function cachedPushAuthorization(string $storage,string $origin,string $subject,array $keys): string
{
    if ($origin!=='https://web.push.apple.com') return pushAuthorization($origin,$subject,$keys);
    $f=@fopen($storage.'/webpush-apple.cache','c+b');
    if (!$f || !flock($f,LOCK_EX)) throw new RuntimeException('Private push cache unavailable');
    try {
        $fingerprint=hash('sha256',json_encode([$origin,$subject,$keys[1]],JSON_FLAGS));
        $entry=json_decode((string)stream_get_contents($f,4096),true);
        $now=time();
        if (($entry['key'] ?? '')===$fingerprint && ($entry['created'] ?? 0)>$now-3600
            && $entry['created']<=$now && is_string($entry['jwt'] ?? null)
            && preg_match('/^vapid t=[\w.-]+, k=[\w-]+$/D',$entry['jwt'])) return $entry['jwt'];
        $auth=pushAuthorization($origin,$subject,$keys);
        $data=json_encode(['key'=>$fingerprint,'created'=>$now,'jwt'=>$auth],JSON_FLAGS);
        rewind($f);
        if (!ftruncate($f,0) || fwrite($f,$data)!==strlen($data) || !fflush($f)) {
            throw new RuntimeException('Cannot save private push cache');
        }
        return $auth;
    } finally {
        flock($f,LOCK_UN);
        fclose($f);
    }
}

function sendWebPush(array $requests): array
{
    $pool=curl_multi_init();
    $handles=[];
    try {
        foreach ($requests as $id=>$request) {
            $handle=curl_init($request['endpoint']);
            $opts=[
                CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>'',CURLOPT_HTTPHEADER=>[
                    'Authorization: '.$request['authorization'],'TTL: 300','Urgency: high','Content-Length: 0','Content-Type:'
                ],
                CURLOPT_FOLLOWLOCATION=>false,CURLOPT_TIMEOUT_MS=>5000,CURLOPT_CONNECTTIMEOUT_MS=>2500,
                CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2,
                CURLOPT_WRITEFUNCTION=>static fn($handle,$chunk)=>strlen($chunk)
            ];
            if (PHP_OS_FAMILY==='Windows' && defined('CURLSSLOPT_NATIVE_CA')) $opts[CURLOPT_SSL_OPTIONS]=CURLSSLOPT_NATIVE_CA;
            if (!curl_setopt_array($handle,$opts)) continue;
            $handles[$id]=$handle;
            curl_multi_add_handle($pool,$handle);
        }
        do {
            $code=curl_multi_exec($pool,$active);
            if ($code!==CURLM_OK) break;
            if ($active && curl_multi_select($pool,0.25)===-1) usleep(10000);
        } while ($active);
        $codes=[];
        foreach ($handles as $id=>$handle) $codes[$id]=(int)curl_getinfo($handle,CURLINFO_RESPONSE_CODE);
        return $codes;
    } finally {
        foreach ($handles as $handle) curl_multi_remove_handle($pool,$handle);
        curl_multi_close($pool);
    }
}

function notifyOrderDevices(PDO $db,string $storage,callable $send): void
{
    if (!orderTableExists($db,'push_devices')) return;
    $devices=$db->query('SELECT id,endpoint FROM push_devices WHERE version=(SELECT authVersion FROM settings) LIMIT 6')->fetchAll();
    if (!$devices) return;
    $keys=pushKey($storage);
    $subject='https://'.siteData($db,true)['site']['domain'].'/';
    $requests=[];
    foreach ($devices as $device) {
        $origin=pushOrigin($device['endpoint']);
        if (!$origin) continue;
        try {
            $auth=cachedPushAuthorization($storage,$origin,$subject,$keys);
        } catch (RuntimeException) {
            // A local problem with one push service must not block the rest.
            error_log('Mahera push authorization unavailable for one service');
            continue;
        }
        $requests[$device['id']]=['endpoint'=>$device['endpoint'],'authorization'=>$auth];
    }
    if (!$requests) return;
    foreach ($send($requests) as $id=>$code) {
        if (in_array($code,[404,410],true)) forgetPushDevice($db,$id);
    }
}
