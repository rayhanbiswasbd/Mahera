<?php
declare(strict_types=1);

namespace Mahera;

use PDO;
use RuntimeException;

// No network calls, owner credentials or real account changes in this test.
define('MAHERA_RENDER',true);
require_once dirname(__DIR__).'/app/api.php';
require_once dirname(__DIR__).'/app/ads_controls.php';

function controlsCheck(bool $ok, string $label): void
{
    if (!$ok) throw new RuntimeException($label);
}

function controlsReject(int $status, callable $action): void
{
    try {
        $action();
    } catch (RequestError $error) {
        controlsCheck($error->getCode()===$status,"Expected $status, received ".$error->getCode());
        return;
    }
    throw new RuntimeException("Expected rejection $status");
}

function exerciseControls(string $storage): void
{
    $_SERVER['REMOTE_ADDR'] = '127.0.0.1';
    $csrf = $_SESSION['csrf'] = bin2hex(random_bytes(32));
    $db = new PDO('sqlite::memory:',null,null,[PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
    $db->exec('CREATE TABLE limits(bucket TEXT PRIMARY KEY, expires INTEGER, hits INTEGER);
        CREATE TABLE facebook_ads_accounts(account_id TEXT PRIMARY KEY, version TEXT, credentials TEXT, snapshot TEXT);
        CREATE TABLE ads_login_links(accountId TEXT PRIMARY KEY, manage INTEGER, expires INTEGER, invalid INTEGER)');
    $token = bin2hex(random_bytes(32));
    $iv = random_bytes(12);
    $cipher = openssl_encrypt($token,'aes-256-gcm',credentialKey($storage.'/facebook-ads.key',true),
        OPENSSL_RAW_DATA,$iv,$tag,'123');
    $credential = base64_encode($iv.$tag.$cipher);
    $version = bin2hex(random_bytes(16));
    $db->prepare('INSERT INTO facebook_ads_accounts VALUES(?,?,?,?)')
        ->execute(['123',$version,$credential,json_encode(['currency'=>'USD'])]);
    $db->exec("INSERT INTO ads_login_links VALUES ('123',0,0,0)");
    $item = ['id'=>'456','account_id'=>'123','name'=>'Demo','objective'=>'OUTCOME_SALES',
        'status'=>'PAUSED','effective_status'=>'PAUSED','daily_budget'=>'1200','lifetime_budget'=>'0',
        'updated_time'=>'2026-12-15T06:00:00+0000'];
    $post = $reads = [];
    $onRead = $onPost = null;
    $graph = function ($method,$path,$params,$auth) use (&$post,&$reads,&$item,&$onRead,&$onPost,$token): array {
        controlsCheck($auth===$token,'Uses the selected connection');
        if ($method==='GET') {
            $reads[] = [$path,$params];
            if ($path==='/act_123/campaigns') {
                return ['http'=>200,'body'=>['data'=>[$item,['status'=>'ARCHIVED']+$item],
                    'paging'=>['next'=>'https://example.invalid/'.$token,'cursors'=>['after'=>'next_page']]]];
            }
            controlsCheck($path==='/456','No unlisted object reads');
            if ($onRead) $onRead();
            return ['http'=>200,'body'=>$item];
        }
        controlsCheck($method==='POST' && $path==='/456','Only one campaign endpoint can change');
        $post[] = $params;
        if ($onPost) $onPost();
        return ['http'=>200,'body'=>['success'=>true]];
    };
    $call = static fn(array $request)=>adsControls($db,$storage,$request+['accountId'=>'123','version'=>$version],$graph);
    $list = ['action'=>'list'];
    $activate = ['action'=>'preview','campaignId'=>'456','status'=>'ACTIVE'];
    $budget = ['action'=>'preview','campaignId'=>'456','dailyBudget'=>'22.09'];
    $confirm = static fn(array $preview)=>['action'=>'confirm','ticket'=>$preview['ticket'],'confirm'=>true];
    $setCurrency = static fn(string $currency)=>$db->prepare('UPDATE facebook_ads_accounts SET snapshot=?')
        ->execute([json_encode(compact('currency'))]);
    controlsReject(403,fn()=>$call($list));
    $db->exec("UPDATE ads_login_links SET manage=1,expires=1");
    controlsReject(403,fn()=>$call($list));
    $db->exec("UPDATE ads_login_links SET expires=0");
    controlsReject(409,fn()=>$call($activate));
    controlsReject(409,fn()=>$call(['version'=>str_repeat('0',32)]+$list));
    controlsReject(422,fn()=>$call(['after'=>'https://example.invalid']+$list));
    controlsCheck(!$reads && !$post,'Rejected controls never reach Graph');
    $response = $call($list);
    controlsCheck(count($response['rows'])===1 && $response['rows'][0]['dailyBudget']==='12.00'
        && $response['after']==='next_page' && !str_contains(json_encode($response),$token),'Campaign and cursor projection');
    controlsReject(409,fn()=>$call(['campaignId'=>'999']+$activate));
    controlsReject(422,fn()=>$call(['status'=>'DELETED']+$activate));
    controlsReject(422,fn()=>$call(['dailyBudget'=>'50']+$activate));
    foreach (['0','-10','1e3','9999999999','3.001','',20,0.4] as $amount) {
        controlsReject(422,fn()=>$call(['dailyBudget'=>$amount]+$budget));
    }
    controlsCheck(adsControlMinor('0.01')==='1' && adsControlMinor('999999999.99')==='99999999999','Exact unit conversion');
    controlsReject(422,fn()=>$call(['status'=>'PAUSED']+$activate));
    $item['account_id']='777';
    controlsReject(502,fn()=>$call($activate));
    $item['account_id']='123';
    $item['daily_budget']='0';
    controlsReject(422,fn()=>$call($budget));
    $item['daily_budget']='1200';
    $item['lifetime_budget']='123456';
    controlsReject(422,fn()=>$call($budget));
    $item['lifetime_budget']='0';
    $setCurrency('JPY');
    controlsReject(422,fn()=>$call($budget));
    $setCurrency('BDT');
    $first = $call($activate);
    $second = $call($budget);
    controlsCheck(!$post && $second['currency']==='BDT' && $second['proposed']['dailyBudget']==='22.09'
        && strtotime($second['expiresAt'])>time() && !str_contains(json_encode($second),$token),'Read-only previews');
    controlsReject(409,fn()=>$call($confirm($first)));
    controlsReject(422,fn()=>$call(['confirm'=>false]+$confirm($second)));
    controlsReject(422,fn()=>$call(['dailyBudget'=>'222']+$confirm($second)));
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    controlsReject(409,fn()=>$call($confirm($second)));
    $_SESSION['csrf'] = $csrf;
    $item['daily_budget']='1300';
    controlsReject(409,fn()=>$call($confirm($second)));
    $expires = $confirm($call($budget));
    $db->exec('UPDATE ads_control_intents SET expires=0');
    controlsReject(409,fn()=>$call($expires));
    $stale = $confirm($call($activate));
    $item['status'] = $item['effective_status'] = 'ACTIVE';
    controlsReject(409,fn()=>$call($stale));
    $item['status'] = $item['effective_status'] = 'PAUSED';
    controlsReject(409,fn()=>$call($stale));
    controlsCheck(!$post,'Changed campaign status invalidates prior activation even if paused again');
    $approved = $confirm($call($budget));
    $onPost = static function () use ($call,$approved): void {
        controlsReject(409,fn()=>$call($approved));
        controlsReject(409,fn()=>$call(['action'=>'preview','campaignId'=>'456','status'=>'ACTIVE']));
    };
    controlsCheck($call($approved)===['ok'=>true] && $post===[['daily_budget'=>'2209']],'One exact budget write');
    $onPost = null;
    controlsReject(409,fn()=>$call($approved));
    $ready = $confirm($call($activate));
    $onRead = static fn()=>$db->exec('UPDATE ads_login_links SET invalid=1');
    controlsReject(403,fn()=>$call($ready));
    $db->exec('UPDATE ads_login_links SET invalid=0');
    $onRead = null;
    controlsCheck(count($post)===1,'Revocation during preflight prevents dispatch');
    $confirmed = $confirm($call($activate));
    controlsCheck($call($confirmed)===['ok'=>true] && $post[1]===['status'=>'ACTIVE'],'Explicit activation');
    $item['status'] = 'ACTIVE';
    $onPost = static function (): void { throw new RuntimeException('Simulated timeout after dispatch'); };
    $pause = $confirm($call(['status'=>'PAUSED']+$activate));
    controlsReject(502,fn()=>$call($pause));
    controlsReject(409,fn()=>$call($pause));
    controlsCheck(count($post)===3 && $post[2]===['status'=>'PAUSED'],'No retries after unknown result');
    $revoked = static fn()=>['http'=>401,'body'=>['error'=>['code'=>190]]];
    controlsReject(422,fn()=>adsControls($db,$storage,$list+['accountId'=>'123','version'=>$version],$revoked));
    controlsCheck(!adsCanManage($db,'123'),'Revoked OAuth disables further controls');
    controlsReject(403,fn()=>$call($list));
}

$storage = sys_get_temp_dir().'/mahera-ads-check-'.bin2hex(random_bytes(12));
mkdir($storage,0700);
try {
    exerciseControls($storage);
    echo "PASS campaign eligibility, scope, decimal budgets, stale previews, one-use confirmation and no automatic retries\n";
} finally {
    if (is_file($storage.'/facebook-ads.key')) unlink($storage.'/facebook-ads.key');
    rmdir($storage);
}
