<?php
declare(strict_types=1);

namespace Mahera;

use PDO;

// This transport is scoped to OAuth, ad account discovery and single campaign
// controls. Keep secrets and upstream errors out of redirects and responses.
function adsGraph(string $method, string $path, #[\SensitiveParameter] array $params, #[\SensitiveParameter] string $token): array
{
    $read = $method==='GET' && preg_match('~^/(?:oauth/access_token|debug_token|me/adaccounts|act_[1-9]\d{0,24}/campaigns|[1-9]\d{0,24})$~D',$path);
    $write = $method==='POST' && preg_match('~^/[1-9]\d{0,24}$~D',$path)
        && (array_keys($params)===['status'] || array_keys($params)===['daily_budget']);
    if ((!$read && !$write) || ($path!=='/oauth/access_token' && $token==='') || preg_match('/[\r\n]/',$token)) {
        fail(422,'বিজ্ঞাপনের অনুরোধ সঠিক নয়।');
    }
    if (!extension_loaded('curl')) fail(503,'সার্ভারে PHP cURL চালু করুন।');
    $encoded = http_build_query($params,'','&',PHP_QUERY_RFC3986);
    $url = 'https://graph.facebook.com/v26.0'.$path;
    $ch = curl_init($url.($read ? '?'.$encoded : ''));
    $headers = ['Accept: application/json'];
    if ($token!=='') $headers[] = 'Authorization: Bearer '.$token;
    $raw = '';
    $opts = [
        CURLOPT_FOLLOWLOCATION=>false, CURLOPT_HTTPHEADER=>$headers,
        CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2,
        CURLOPT_CONNECTTIMEOUT=>5, CURLOPT_TIMEOUT=>15,
        CURLOPT_WRITEFUNCTION=>static function ($handle,string $chunk) use (&$raw) {
            if (strlen($raw)+strlen($chunk)>1048576) return 0;
            $raw.=$chunk;
            return strlen($chunk);
        },
    ];
    if ($write) {
        $opts[CURLOPT_POST]=true;
        $opts[CURLOPT_POSTFIELDS]=$encoded;
    }
    if (PHP_OS_FAMILY==='Windows' && defined('CURLSSLOPT_NATIVE_CA')) $opts[CURLOPT_SSL_OPTIONS]=CURLSSLOPT_NATIVE_CA;
    if (!curl_setopt_array($ch,$opts) || curl_exec($ch)===false) fail(502,'Meta সংযোগে সমস্যা হয়েছে। Ads Manager-এ সর্বশেষ অবস্থা যাচাই করুন।');
    return ['http'=>(int)curl_getinfo($ch,CURLINFO_RESPONSE_CODE),'body'=>json_decode($raw,true,32)];
}

function adsLoginConfig(PDO $db): ?array
{
    if (!orderTableExists($db,'ads_login_config')) return null;
    return $db->query('SELECT * FROM ads_login_config WHERE id=1')->fetch(PDO::FETCH_ASSOC) ?: null;
}

function adsLoginRedirect(): string
{
    $host = strtolower($_SERVER['HTTP_HOST'] ?? '');
    $https = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS']!=='off';
    if (!preg_match('/^([a-z0-9.-]{1,253})(?::([1-9]\d{0,4}))?$/D',$host,$m)
        || !filter_var($m[1],FILTER_VALIDATE_DOMAIN,FILTER_FLAG_HOSTNAME) || (int)($m[2] ?? 0)>65535
        || (!$https && !in_array($m[1],['127.0.0.1','localhost'],true))) return '';
    return ($https?'https://':'http://').$host.'/admin/facebook-ads';
}

function adsSeal(string $key, string $label, #[\SensitiveParameter] string $plain): string
{
    $nonce=random_bytes(12);
    $data=openssl_encrypt($plain,'aes-256-gcm',$key,OPENSSL_RAW_DATA,$nonce,$tag,$label);
    if ($data===false || strlen($tag)!==16) fail(503,'Facebook সংযোগ সেভ করা যায়নি।');
    return base64_encode($nonce.$tag.$data);
}

function adsOpen(string $key, string $label, #[\SensitiveParameter] string $cipher): string
{
    $data=base64_decode($cipher,true);
    $value=$data && strlen($data)>28 ? openssl_decrypt(substr($data,28),'aes-256-gcm',$key,OPENSSL_RAW_DATA,
        substr($data,0,12),substr($data,12,16),$label) : false;
    if ($value===false) fail(503,'Facebook সংযোগ পড়া যায়নি। সার্ভারের কী যাচাই করুন।');
    return $value;
}

function adsConfigure(PDO $db, string $storage, #[\SensitiveParameter] array $body): void
{
    $appId=$body['appId'];
    $secret=$body['appSecret'];
    $read=$body['configId'];
    $manage=$body['manageConfigId'];
    $uri=$body['redirectUri'];
    foreach ([$appId,$read,$manage===''?$read:$manage] as $id) {
        if (!preg_match('/^[1-9]\d{4,24}$/D',$id)) fail(422,'সঠিক App ID ও Configuration ID দিন।');
    }
    if ($manage===$read) fail(422,'রিপোর্ট ও বিজ্ঞাপন পরিচালনার জন্য আলাদা Configuration ID দিন।');
    if ($uri==='' || $uri!==adsLoginRedirect()) fail(422,'এই ড্যাশবোর্ডের সঠিক HTTPS Redirect URI দিন।');
    if ($secret!=='' && !preg_match('/^[a-f0-9]{32}$/iD',$secret)) fail(422,'Meta অ্যাপের ৩২ অক্ষরের App Secret দিন।');
    writeTransaction($db,static function () use ($db,$body,$storage,$appId,$secret,$read,$manage,$uri) {
        $old=adsLoginConfig($db);
        if (($old['version'] ?? '')!==$body['version']) fail(409,'অ্যাপের সেটিংস বদলেছে। রিফ্রেশ করুন।');
        if ($secret==='' && ($old['appId'] ?? '')!==$appId) fail(422,'এই অ্যাপের App Secret দিন।');
        $key=credentialKey($storage.'/ads-login.key',!$old || $secret!=='');
        $version=bin2hex(random_bytes(16));
        $secret=$secret!=='' ? $secret : adsOpen($key,'app:'.$appId,$old['secret']);
        $db->exec('CREATE TABLE IF NOT EXISTS ads_login_config (
            id INTEGER PRIMARY KEY CHECK(id=1),appId TEXT NOT NULL,secret TEXT NOT NULL,configId TEXT NOT NULL,
            manageConfigId TEXT NOT NULL,redirectUri TEXT NOT NULL,version TEXT NOT NULL)');
        $db->prepare('INSERT OR REPLACE INTO ads_login_config VALUES(1,?,?,?,?,?,?)')
            ->execute([$appId,adsSeal($key,'app:'.$appId,$secret),$read,$manage,$uri,$version]);
        if ($old && orderTableExists($db,'ads_login_links')) {
            if ($appId!==$old['appId']) $db->exec('UPDATE ads_login_links SET invalid=1,manage=0');
            elseif ($manage!==$old['manageConfigId']) $db->exec('UPDATE ads_login_links SET manage=0');
        }
    });
}

function adsCanManage(PDO $db, string $id): bool
{
    if (!orderTableExists($db,'ads_login_links')) return false;
    $query=$db->prepare('SELECT manage,expires,invalid FROM ads_login_links WHERE accountId=?');
    $query->execute([$id]);
    $row=$query->fetch(PDO::FETCH_ASSOC);
    return $row && $row['manage'] && !$row['invalid'] && (!$row['expires'] || $row['expires']>time());
}

function adsCheckExpiry(PDO $db,string $id): void
{
    if (!orderTableExists($db,'ads_login_links')) return;
    $q=$db->prepare('SELECT expires,invalid FROM ads_login_links WHERE accountId=?');
    $q->execute([$id]);
    $row=$q->fetch(PDO::FETCH_ASSOC);
    if ($row && ($row['invalid'] || ($row['expires'] && $row['expires']<=time()))) {
        fail(422,'Facebook সংযোগের মেয়াদ শেষ বা অনুমতি সরানো হয়েছে। আবার Facebook দিয়ে যুক্ত করুন।');
    }
}

// Never let a delayed error invalidate a newly linked replacement token.
function adsWatchToken(PDO $db,string $id,string $version,callable $fetch): callable
{
    if (!orderTableExists($db,'ads_login_links')) return $fetch;
    return static function (...$args) use ($db,$id,$version,$fetch) {
        $reply=$fetch(...$args);
        if (($reply['http'] ?? 0)===401 || ($reply['body']['error']['code'] ?? null)===190) {
            $db->prepare('UPDATE ads_login_links SET invalid=1 WHERE accountId=? AND EXISTS
                (SELECT 1 FROM facebook_ads_accounts WHERE account_id=? AND version=?)')->execute([$id,$id,$version]);
        }
        return $reply;
    };
}

function adsLinkChanged(PDO $db,string $id,?array $link): void
{
    if (orderTableExists($db,'ads_control_intents')) $db->prepare('DELETE FROM ads_control_intents WHERE account=?')->execute([$id]);
    if (orderTableExists($db,'ads_sync_failures')) $db->prepare('DELETE FROM ads_sync_failures WHERE accountId=?')->execute([$id]);
    if (!$link) {
        if (orderTableExists($db,'ads_login_links')) $db->prepare('DELETE FROM ads_login_links WHERE accountId=?')->execute([$id]);
        return;
    }
    if ((adsLoginConfig($db)['version'] ?? null)!==$link['version'] || ($link['expires'] && $link['expires']<=time())) {
        fail(409,'সংযোগ বদলেছে। আবার Facebook দিয়ে লগইন করুন।');
    }
    $db->exec('CREATE TABLE IF NOT EXISTS ads_login_links (
        accountId TEXT PRIMARY KEY REFERENCES facebook_ads_accounts(account_id) ON DELETE CASCADE,
        expires INTEGER NOT NULL,manage INTEGER NOT NULL,invalid INTEGER NOT NULL)');
    $db->prepare('INSERT OR REPLACE INTO ads_login_links VALUES(?,?,?,0)')->execute([$id,$link['expires'],(int)$link['manage']]);
}

function adsLoginState(PDO $db,?array $config,?array $pending): array
{
    $connections=[];
    if (orderTableExists($db,'ads_login_links')) {
        foreach ($db->query('SELECT * FROM ads_login_links') as $link) {
            $expires=$link['expires'];
            $expired=(bool)$link['invalid'] || ($expires && $expires<=time());
            $connections[]=['id'=>$link['accountId'],'expiresAt'=>$expires?gmdate('c',$expires):null,
                'manage'=>!$expired && $link['manage'],'expired'=>$expired];
        }
    }
    return ['configured'=>$config!==null,'appId'=>$config['appId'] ?? '','configId'=>$config['configId'] ?? '',
        'manageConfigured'=>!empty($config['manageConfigId']),'manageConfigId'=>$config['manageConfigId'] ?? '',
        'redirectUri'=>$config['redirectUri'] ?? '','version'=>$config['version'] ?? '','connections'=>$connections,
        'pending'=>$pending ? ['accounts'=>array_values($pending['accounts']),'more'=>$pending['cursor']!=='',
            'manage'=>$pending['manage'],'expiresAt'=>$pending['expires']?gmdate('c',$pending['expires']):null] : null];
}

// Accept the authorization code only in its initiating owner session. The
// token is exchanged server-side and checked before listing any ad accounts.
function adsExchange(#[\SensitiveParameter] array $config, string $storage, #[\SensitiveParameter] string $code,
    bool $manage, callable $graph): array
{
    $appId=$config['appId'];
    $key=credentialKey($storage.'/ads-login.key',false);
    $secret=adsOpen($key,'app:'.$appId,$config['secret']);
    $exchange=static function (array $params) use ($graph,$appId,$secret) {
        $reply=$graph('GET','/oauth/access_token',['client_id'=>$appId,'client_secret'=>$secret]+$params,'');
        $token=$reply['body']['access_token'] ?? null;
        if ($reply['http']!==200 || !is_string($token) || !preg_match('~^[a-zA-Z0-9._+/=-]{16,4096}$~D',$token)) {
            fail(422,'Facebook লগইন সম্পূর্ণ হয়নি। App ID, Secret ও Redirect URI মিলিয়ে আবার লগইন করুন।');
        }
        return $reply['body'];
    };
    $issued=$exchange(['redirect_uri'=>$config['redirectUri'],'code'=>$code]);
    // Exchange a short-lived user token once. Do not silently refresh,
    // substitute a different account or claim permanent access on expiry.
    if (isset($issued['expires_in']) && (int)$issued['expires_in']>0 && (int)$issued['expires_in']<=86400) {
        $issued=$exchange(['grant_type'=>'fb_exchange_token','fb_exchange_token'=>$issued['access_token']]);
    }
    $token=$issued['access_token'];
    $reply=$graph('GET','/debug_token',['input_token'=>$token],$appId.'|'.$secret);
    $info=$reply['body']['data'] ?? null;
    $scopes=$info['scopes'] ?? null;
    if ($reply['http']!==200 || ($info['is_valid'] ?? false)!==true || (string)($info['app_id'] ?? '')!==$appId
        || !is_array($scopes) || !in_array('ads_read',$scopes,true) || ($manage && !in_array('ads_management',$scopes,true))) {
        fail(403,'প্রয়োজনীয় Facebook অনুমতি মেলেনি। সঠিক অ্যাপ ও Configuration দিয়ে আবার লগইন করুন।');
    }
    $times=[];
    foreach (['expires_at','data_access_expires_at'] as $k) {
        if (!isset($info[$k])) continue;
        if (!is_int($info[$k]) || $info[$k]<0) fail(502,'টোকেনের মেয়াদ যাচাই করা যায়নি।');
        if ($info[$k]) $times[]=$info[$k];
    }
    if (($life=(int)($issued['expires_in'] ?? 0))>0) $times[]=time()+$life;
    if (!$times && !isset($info['expires_at'])) fail(502,'টোকেনের মেয়াদ পাওয়া যায়নি।');
    $expires=$times ? min($times) : 0;
    if ($expires && $expires<=time()) fail(422,'Facebook অনুমতির মেয়াদ শেষ। আবার লগইন করুন।');
    $targets=null;
    foreach ($info['granular_scopes'] ?? [] as $scope) {
        if (!in_array($scope['scope'] ?? '',$manage?['ads_read','ads_management']:['ads_read'],true)
            || !is_array($scope['target_ids'] ?? null)) continue;
        $ids=array_map(static fn($id)=>preg_replace('/^act_/','',(string)$id),$scope['target_ids']);
        $targets=$targets===null?$ids:array_intersect($targets,$ids);
    }
    return ['version'=>$config['version'],'manage'=>$manage,'expires'=>$expires,'until'=>time()+600,
        'sealed'=>adsSeal($key,'pending:'.$_SESSION['csrf'],$token),'accounts'=>[],'cursor'=>'','targets'=>$targets];
}

function adsNextPage(#[\SensitiveParameter] array $pending,#[\SensitiveParameter] string $token,callable $graph): array
{
    $fields='id,account_id,name,currency';
    if ($pending['manage']) $fields.=',account_status,user_tasks';
    $params=['fields'=>$fields,'limit'=>50];
    if ($pending['cursor']!=='') $params['after']=$pending['cursor'];
    $result=facebookAdsResponse($graph('GET','/me/adaccounts',$params,$token));
    if (!is_array($result['data'] ?? null) || !array_is_list($result['data'])) fail(502,'বিজ্ঞাপন অ্যাকাউন্টের তালিকা পাওয়া যায়নি।');
    foreach ($result['data'] as $row) {
        $id=$row['account_id'] ?? null;
        $name=$row['name'] ?? null;
        $currency=$row['currency'] ?? null;
        if (!is_string($id) || !preg_match('/^[1-9]\d{0,24}$/D',$id) || ($row['id'] ?? '')!=='act_'.$id
            || !is_string($name) || mb_strlen($name)>512 || str_contains($name,$token)
            || !is_string($currency) || !preg_match('/^[A-Z]{3}$/D',$currency)) fail(502,'অ্যাকাউন্টের তথ্য অসম্পূর্ণ।');
        if ($pending['targets']!==null && !in_array($id,$pending['targets'],true)) continue;
        if ($pending['manage'] && (!is_array($row['user_tasks'] ?? null)
            || !array_intersect(['ADVERTISE','MANAGE'],$row['user_tasks']) || ($row['account_status'] ?? 0)!==1)) continue;
        $pending['accounts'][$id]=compact('id','name','currency');
    }
    $cursor='';
    if (!empty($result['paging']['next'])) {
        // Never follow paging URLs supplied by the provider.
        $cursor=$result['paging']['cursors']['after'] ?? null;
        if (!is_string($cursor) || $cursor==='' || strlen($cursor)>4096 || $pending['cursor']===$cursor) {
            fail(502,'পরবর্তী পৃষ্ঠা পাওয়া যায়নি।');
        }
    }
    $pending['cursor']=$cursor;
    if (!$pending['accounts'] && $cursor==='') fail(403,'অনুমতিসহ কোনো বিজ্ঞাপন অ্যাকাউন্ট পাওয়া যায়নি।');
    return $pending;
}

function adsLogin(PDO $db,string $storage,#[\SensitiveParameter] ?array $body,callable $graph,callable $fetch): array
{
    $config=adsLoginConfig($db);
    $pending=$_SESSION['ads_pick'] ?? null;
    if ($pending && ($pending['until']<=time() || $pending['version']!==($config['version'] ?? null)
        || ($pending['expires'] && $pending['expires']<=time()))) {
        unset($_SESSION['ads_pick']);
        $pending=null;
    }
    if ($body===null) return adsLoginState($db,$config,$pending);
    $action=$body['action'] ?? '';
    $fields=match ($action) {
        'configure'=>['appId','appSecret','configId','manageConfigId','redirectUri','version'],
        'start'=>['manage'], 'exchange'=>['state','code'], 'cancel','more'=>[],
        'link'=>['accountId','version'],default=>fail(422,'সঠিক কাজ বাছুন।'),
    };
    if (array_diff(array_keys($body),['action',...$fields])) fail(422,'অতিরিক্ত তথ্য বাদ দিন।');
    foreach ($fields as $field) {
        if ($field==='manage' ? !is_bool($body[$field] ?? null) : !is_string($body[$field] ?? null)) {
            fail(422,'Facebook লগইনের তথ্য যাচাই করুন।');
        }
    }
    if ($action==='cancel' || $action==='configure') {
        if ($action==='configure') adsConfigure($db,$storage,$body);
        unset($_SESSION['ads_flow'],$_SESSION['ads_pick']);
        return adsLoginState($db,adsLoginConfig($db),null);
    }
    if (!$config || $config['redirectUri']!==adsLoginRedirect()) fail(409,'এই ঠিকানার জন্য প্রথমে Facebook Login সেটআপ করুন।');
    throttle($db,'ads-login',40,60);
    if ($action==='start') {
        $manage=$body['manage'];
        $configId=$manage ? $config['manageConfigId'] : $config['configId'];
        if ($configId==='') fail(422,'বিজ্ঞাপন পরিচালনার Configuration ID দিন।');
        unset($_SESSION['ads_pick']);
        $state=bin2hex(random_bytes(32));
        $_SESSION['ads_flow']=['digest'=>hash('sha256',$state),'until'=>time()+600,'version'=>$config['version'],'manage'=>$manage];
        return ['url'=>'https://www.facebook.com/v26.0/dialog/oauth?'.http_build_query([
            'client_id'=>$config['appId'],'redirect_uri'=>$config['redirectUri'],'state'=>$state,
            'config_id'=>$configId,'response_type'=>'code','override_default_response_type'=>'true',
        ],'','&',PHP_QUERY_RFC3986)];
    }
    if ($action==='exchange') {
        $flow=$_SESSION['ads_flow'] ?? null;
        if (!$flow || $flow['until']<=time() || $flow['version']!==$config['version']
            || !hash_equals($flow['digest'],hash('sha256',$body['state']))) {
            fail(409,'Facebook লগইনের অনুরোধ মেলেনি বা সময় শেষ। আবার শুরু করুন।');
        }
        unset($_SESSION['ads_flow']);
        if ($body['code']==='') fail(422,'Facebook লগইন বাতিল হয়েছে। কোনো অ্যাকাউন্ট যুক্ত হয়নি।');
        if (strlen($body['code'])>8192 || preg_match('/[\x00-\x20]/',$body['code'])) fail(422,'লগইন কোড সঠিক নয়।');
        $pending=adsExchange($config,$storage,$body['code'],$flow['manage'],$graph);
    }
    if (!$pending) fail(409,'অ্যাকাউন্ট বাছাইয়ের সময় শেষ। আবার লগইন করুন।');
    $key=credentialKey($storage.'/ads-login.key',false);
    $token=adsOpen($key,'pending:'.$_SESSION['csrf'],$pending['sealed']);
    if ($action==='link') {
        $id=$body['accountId'];
        if (!isset($pending['accounts'][$id])) fail(403,'অনুমোদিত তালিকা থেকে অ্যাকাউন্ট বাছুন।');
        $link=array_intersect_key($pending,array_flip(['version','manage','expires']));
        manageFacebookAds($db,$storage,['action'=>'connect','accountId'=>$id,'version'=>$body['version'],'accessToken'=>$token],$fetch,$link);
        unset($_SESSION['ads_pick']);
        return ['linkedId'=>$id]+adsLoginState($db,$config,null);
    }
    if ($action==='more' && $pending['cursor']==='') fail(409,'আর কোনো পৃষ্ঠা নেই।');
    $_SESSION['ads_pick']=adsNextPage($pending,$token,$graph);
    return adsLoginState($db,$config,$_SESSION['ads_pick']);
}
