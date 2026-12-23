<?php
declare(strict_types=1);

// Exercise real session cookies, callbacks, linking and spending boundaries
// with the test router's fake Graph transport only.
function exerciseAdsLogin(Closure $guest, Closure $admin, string $base, string $temp): void
{
    $login='/api/admin/facebook-login';
    $ads='/api/admin/facebook-ads';
    $control='/api/admin/ads-controls';
    $sync='/api/admin/ads-sync';
    $db=new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $db->prepare('DELETE FROM limits WHERE bucket=?')->execute(['facebook-ads'.hash('sha256','127.0.0.1')]);
    foreach ([$login,$sync,$control] as $route) {
        $guest($route,[],401);
        $admin($route,[],403,false);
    }
    $guest($login,null,401);
    $guest($sync,null,401);
    check(!$admin($login)['configured'] && !$admin($sync)['enabled'],'Optional connections and sync default off');
    $uri=$base.'/admin/facebook-ads';
    $secret=bin2hex(random_bytes(16));
    $setup=['action'=>'configure','appId'=>'111111111111111','configId'=>'222222222222222','appSecret'=>$secret,
        'manageConfigId'=>'333333333333333','redirectUri'=>$uri,'version'=>''];
    $admin($login,['redirectUri'=>'https://example.invalid/admin/facebook-ads']+$setup,422);
    $admin($login,['redirectUri'=>$uri.'?redirect=1']+$setup,422);
    $admin($login,['appSecret'=>'']+$setup,422);
    $admin($login,['manageConfigId'=>$setup['configId']]+$setup,422);
    $config=$admin($login,$setup);
    check($config['configured'] && $config['manageConfigured'] && !str_contains(json_encode($config),$secret)
        && !str_contains($db->query('SELECT secret FROM ads_login_config')->fetchColumn(),$secret),'Private setup');
    $admin($login,$setup,409);
    $config=$admin($login,['version'=>$config['version'],'appSecret'=>'']+$setup);
    $start=static function(bool $manage=false) use ($admin,$login,$setup,$uri,$secret) {
        $r=$admin($login,['action'=>'start','manage'=>$manage]);
        parse_str(parse_url($r['url'],PHP_URL_QUERY),$q);
        check(str_starts_with($r['url'],'https://www.facebook.com/v26.0/dialog/oauth?') && !str_contains($r['url'],$secret)
            && $q['redirect_uri']===$uri && $q['response_type']==='code' && strlen($q['state'])===64
            && $q['config_id']===$setup[$manage?'manageConfigId':'configId'],'Login requests selected configuration only');
        return ['action'=>'exchange','state'=>$q['state'],'code'=>'user'];
    };
    $denied=$start();
    $admin($login,['state'=>'not-a-valid-state']+$denied,409);
    $admin($login,['code'=>'']+$denied,422);
    $admin($login,$denied,409);
    $bad=$admin($login,['code'=>'rejected']+$start(),422);
    check(!str_contains(json_encode($bad),$secret),'No upstream errors leak the App Secret');
    $admin($login,['code'=>'readonly']+$start(true),403);
    $code=['code'=>'readonly']+$start();
    $pending=$admin($login,$code);
    $admin($login,$code,409);
    check($pending['pending']['more'] && !$pending['pending']['manage'] && $pending['connections']===[]
        && !str_contains(json_encode($pending),'token-demo'),'No connection until the owner selects an account');
    check(count($admin($login,['action'=>'more'])['pending']['accounts'])===2,'Fixed-path account pagination');
    $admin($login,['action'=>'more'],409);
    $id='123456789012345';
    $link=['action'=>'link','accountId'=>$id,'version'=>''];
    $admin($login,['accountId'=>'101']+$link,403);
    $admin($login,$link+['manage'=>true],422);
    $connected=$admin($login,$link);
    $admin($login,$link,409);
    check($connected['linkedId']===$id && !$connected['connections'][0]['manage']
        && strtotime($connected['connections'][0]['expiresAt'])>time()+86400 && $connected['pending']===null,'Long-lived read-only link');
    $current=static fn()=>['accountId'=>$id,'version'=>$admin($ads)['accounts'][0]['version']];
    $account=$current();
    $admin($control,['action'=>'list']+$account,403);
    $admin($login,$start(true));
    $admin($login,$link,409);
    $managed=$admin($login,['action'=>'link']+$account);
    check($managed['connections'][0]['manage'] && !str_contains(json_encode($managed),'token-demo'),'Owner explicitly requested management');
    $state=$admin($sync,['action'=>'configure','enabled'=>true,'version'=>'']);
    check($state['enabled'] && $state['connected']===1 && $admin($sync,['action'=>'tick'])['updated']===0,'Fresh report not fetched twice');
    $db->exec("UPDATE facebook_ads_accounts SET snapshot=json_set(snapshot,'$.checkedAt','2020-01-01T00:00:00Z') WHERE account_id='$id'");
    check($admin($sync,['action'=>'tick'])['updated']===1 && $admin($login)['connections'][0]['manage'],'Auto report preserves granted connection');
    $admin($sync,['action'=>'configure','enabled'=>false,'version'=>$state['version']]);
    $account=$current();
    $row=$admin($control,['action'=>'list']+$account)['rows'][0];
    $preview=$admin($control,['action'=>'preview','campaignId'=>$row['id'],'status'=>'PAUSED']+$account);
    check($row['status']==='ACTIVE' && !file_exists($temp.'/ads-campaign-demo.json'),'Preview cannot change a campaign');
    $confirm=['action'=>'confirm','ticket'=>$preview['ticket'],'confirm'=>true]+$account;
    $admin($control,$confirm);
    $admin($control,$confirm,409);
    check($admin($control,['action'=>'list']+$account)['rows'][0]['status']==='PAUSED','Single confirmed fake update');
    $db->exec('UPDATE ads_login_links SET expires=1');
    $admin($control,['action'=>'list']+$account,403);
    $admin($ads,['action'=>'refresh']+$account,422);
    check($admin($login)['connections'][0]['expired'],'Expired connection requests new login');
    $admin($ads,['action'=>'connect','accessToken'=>'verified-token-demo']+$account);
    check(!$admin($login)['connections'] && !(int)$db->query('SELECT COUNT(*) FROM ads_control_intents')->fetchColumn(),
        'Manual reconnect never inherits OAuth management access or outstanding tickets');
    $admin($control,['action'=>'list']+$current(),403);
    $admin($ads,['action'=>'disconnect']+$current());
    $admin($login,$start());
    $admin($login,['action'=>'cancel']);
    $admin($login,$link,409);
    check($admin($login)['pending']===null && !$admin($ads)['accounts'],'Clearing an unlinked picker does not connect anything');
}
