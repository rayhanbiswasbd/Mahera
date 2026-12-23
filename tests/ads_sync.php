<?php
declare(strict_types=1);

namespace Mahera;

use RuntimeException;

if (PHP_SAPI!=='cli') exit(1);
define('MAHERA_RENDER',true);
require_once dirname(__DIR__).'/app/api.php';
require_once dirname(__DIR__).'/app/ads_sync.php';

function syncCheck(bool $ok, string $what): void
{
    if (!$ok) throw new RuntimeException($what);
}

function exerciseAdsSync(string $dir): void
{
    $db = database($dir);
    $other = database($dir);
    $calls = [];
    $failures = [];
    $hook = null;
    $token = bin2hex(random_bytes(24));
    $fetch = static function (string $id,string $key,bool $insights) use (&$calls,&$failures,&$hook,$token): array {
        syncCheck($key===$token,'Saved token restored for read-only requests');
        $calls[] = $id;
        if ($hook) $hook();
        if (isset($failures[$id])) return ['http'=>$failures[$id],'body'=>['error'=>['message'=>$key]]];
        return ['http'=>200,'body'=>$insights ? ['data'=>[]]
            : ['id'=>'act_'.$id,'name'=>'Fixture','currency'=>'USD','timezone_name'=>'Asia/Dhaka']];
    };
    $request = static fn($body=null)=>adsSync($db,$dir,$body,$fetch);
    $tick = static fn()=>$request(['action'=>'tick']);
    $reject = static function (array $body,int $code) use ($request) {
        try {
            $request($body);
        } catch (RequestError $e) {
            syncCheck($e->getCode()===$code,'Unexpected validation code');
            return;
        }
        throw new RuntimeException('Invalid configuration was accepted');
    };
    $activate = ['action'=>'configure','version'=>'','enabled'=>true];
    $empty = $request();
    syncCheck(!$empty['enabled'] && $empty['connected']===0 && $empty['nextAt']===null
        && $tick()===$empty && !orderTableExists($db,'ads_sync_policy'),'Off by default, no write on idle tick');
    $reject(['action'=>'tick','force'=>true],422);
    $reject(['enabled'=>1]+$activate,422);
    $reject(['interval'=>1]+$activate,422);
    $on = $request($activate);
    syncCheck($on['enabled'] && strlen($on['version'])===32 && $on['intervalMinutes']===30,'Owner opt-in');
    $reject($activate,409);
    $age = static function (string $id,int $seconds) use ($db) {
        $snapshot = json_decode(facebookAdsRow($db,$id)['snapshot'],true,8,JSON_THROW_ON_ERROR);
        $snapshot['checkedAt'] = gmdate('c',time()-$seconds);
        $db->prepare('UPDATE facebook_ads_accounts SET snapshot=? WHERE account_id=?')
            ->execute([json_encode($snapshot,JSON_FLAGS),$id]);
    };
    foreach (['101','102'] as $id) {
        manageFacebookAds($db,$dir,['action'=>'connect','version'=>'','accountId'=>$id,'accessToken'=>$token],$fetch);
    }
    $calls = [];
    $fresh = $tick();
    syncCheck(!$calls && $fresh['connected']===2 && strtotime($fresh['nextAt'])>time()+1750 && strtotime($fresh['nextAt'])<=strtotime($fresh['checkedAt'])+1800,
        'Fresh snapshots are not fetched twice');
    $age('101',3900);
    $age('102',3600);
    $prior = facebookAdsRow($db,'101');
    $failures['101'] = 502;
    $bad = $tick();
    syncCheck($calls===['101'] && $bad['failed']===1 && !$bad['updated'] && !str_contains(json_encode($bad),$token)
        && facebookAdsRow($db,'101')===$prior,'Oldest account first, failure retains all old data');
    $hook = static function () use ($other,$dir) {
        $noFetch = static fn()=>throw new RuntimeException('Duplicate claim');
        $state = adsSync($other,$dir,['action'=>'tick'],$noFetch);
        syncCheck($state['running'] && !$state['updated'],'Parallel cron or tab observes lease');
        writeTransaction($other,static fn()=>null);
    };
    $success = $tick();
    $hook = null;
    syncCheck($calls===['101','102','102'] && $success['updated']===1 && !$success['running']
        && $success['failed']===1 && strtotime($success['nextAt'])>time()+280,'Healthy account proceeds during backoff');
    $calls = [];
    $tick();
    syncCheck(!$calls,'No HTTP repeat within retry window');
    foreach ([502=>600,429=>1800,401=>21600] as $code=>$delay) {
        $db->exec('UPDATE ads_sync_failures SET retryAt=0');
        $failures['101'] = $code;
        $tick();
        $retry = (int)$db->query('SELECT retryAt FROM ads_sync_failures')->fetchColumn();
        syncCheck(abs($retry-time()-$delay)<5,'Backoff for network, rate limits and invalid credentials');
    }
    $db->exec("UPDATE ads_sync_policy SET lease='stale',leaseUntil=1; UPDATE ads_sync_failures SET retryAt=0");
    $failures = [];
    $recover = $tick();
    syncCheck($recover['updated']===1 && !$recover['failed'] && !$recover['running'],'Crash recovery and retry reset');
    $age('102',4500);
    $hook = static function () use (&$hook,$other,$dir,$fetch) {
        $hook = null;
        manageFacebookAds($other,$dir,[
            'action'=>'disconnect','accountId'=>'102','version'=>facebookAdsRow($other,'102')['version']
        ],$fetch);
    };
    $conflict = $tick();
    syncCheck(!$conflict['updated'] && !$conflict['failed'] && $conflict['connected']===1
        && !facebookAdsRow($db,'102'),'Disconnect during network I/O wins');
    $age('101',3600);
    $calls = [];
    $request(['action'=>'configure','version'=>$on['version'],'enabled'=>false]);
    syncCheck(!$tick()['enabled'] && !$calls,'No requests after opt-out');
}

$dir = sys_get_temp_dir().'/mahera-sync-'.bin2hex(random_bytes(12));
if (!mkdir($dir,0700)) throw new RuntimeException('Fixture unavailable');
try {
    exerciseAdsSync($dir);
    // The CLI must not contact Meta when disabled, even with stale accounts.
    $job = proc_open([PHP_BINARY,'-d','disable_functions=curl_init',dirname(__DIR__).'/tools/sync-ads.php'],
        [1=>['pipe','w']],$pipes,null,['MAHERA_STORAGE'=>$dir]+getenv());
    syncCheck(is_resource($job),'Start CLI');
    $summary = stream_get_contents($pipes[1]);
    fclose($pipes[1]);
    syncCheck(proc_close($job)===0 && str_contains($summary,'disabled, refreshed 0'),'CLI respects owner setting');
    echo "PASS Ads sync opt-in, cadence, multiple accounts, lease, crash recovery, retries, disconnect and CLI.\n";
} finally {
    foreach (['facebook-ads.key','mahera.sqlite'] as $file) {
        if (is_file($dir.'/'.$file)) unlink($dir.'/'.$file);
    }
    rmdir($dir);
}
