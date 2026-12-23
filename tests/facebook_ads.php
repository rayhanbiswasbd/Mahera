<?php
declare(strict_types=1);

function exerciseFacebookAds(Closure $guest, Closure $admin, string $temp): void
{
    $path = '/api/admin/facebook-ads';
    $id = '123456789012345678';
    $save = ['action'=>'connect','accountId'=>'act_'.$id,'version'=>'','accessToken'=>'verified-token-demo'];
    $guest($path, null, 401);
    $guest($path, $save, 401);
    $admin($path, $save, 403, false);
    $empty = ['accounts'=>[]];
    check($admin($path)===$empty, 'Ads start unconnected');
    foreach ([
        ['accountId'=>'a/b'], ['accountId'=>12], ['accountId'=>'act_0'], ['accessToken'=>"bad\r\ntoken-in-header"],
        ['accessToken'=>''], ['accessToken'=>[]], ['action'=>'create-ad'], ['url'=>'https://example.test'],
        ['accessToken'=>'expired-token-demo'], ['accessToken'=>'invalid-token-demo'],
    ] as $bad) {
        $response = $admin($path, $bad+$save, 422);
        check(!str_contains(json_encode($response), 'token-demo'), 'No remote error echo');
    }
    $admin($path,['accessToken'=>'limited-token-demo']+$save,429);
    $admin($path,['accountId'=>'1003']+$save,502);
    $admin($path,['accountId'=>'1004']+$save,502);
    $admin($path,['accountId'=>'1005']+$save,502);
    $admin($path,['accountId'=>'1006']+$save,502);
    $admin($path,['accountId'=>'1007']+$save,502);
    $admin($path,['accountId'=>'1010']+$save,502);
    $admin($path,['accessToken'=>'failed-insights-demo']+$save,502);
    check($admin($path)===$empty && !is_file($temp.'/facebook-ads.key'), 'No write before successful verification');
    $state = $admin($path,$save);
    $row = $state['accounts'][0];
    check($row['id']===$id && $row['currency']==='USD' && $row['timezone']==='Asia/Dhaka'
        && $row['report']['spend']==='126.50' && $row['report']['clicks']==='437', 'Validated Ads snapshot');
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $raw = $db->query('SELECT * FROM facebook_ads_accounts')->fetch(PDO::FETCH_ASSOC);
    check(strlen(file_get_contents($temp.'/facebook-ads.key'))===32 && strlen($raw['credentials'])>40
        && !str_contains(json_encode([$raw,$state]),$save['accessToken'])
        && !isset($row['credentials']) && !isset($row['paging']), 'Encrypted at rest, no token in snapshots');
    check(!str_contains(json_encode([$admin('/api/admin/site'),$guest('/api/site'),$guest('/')]),$id),
        'Ads are not in storefront or CMS');
    $admin($path,$save,409);
    $key = $temp.'/facebook-ads.key';
    check(rename($key,$key.'.backup'), 'Move disposable Ads key for restore test');
    try {
        $admin($path,['accountId'=>'1002']+$save,503);
        check(!file_exists($key) && $admin($path)===$state, 'Missing key is not silently replaced');
    } finally {
        check(rename($key.'.backup',$key), 'Restore disposable Ads key');
    }
    $admin($path,['version'=>$row['version'],'accessToken'=>'expired-token-demo']+$save,422);
    check($admin($path)===$state, 'Invalid replacement preserved connection');
    $home = static fn()=>$admin('/api/dashboard')['daily'];
    $daily = $home();
    $day = $daily['days'][0];
    check(count($daily['days'])===7 && $day['date']===$row['until'] && $daily['days'][6]['date']===$row['since']
        && $day['meta']['clicks']===87 && $day['meta']['impressions']===2564
        && $day['meta']['purchases']===5 && $day['meta']['messages']===19
        && $day['meta']['spend']['USD']===10.25 && $day['metaSpend']===null && $day['rate']
        && $daily['days'][1]['meta']['purchases']===null && $daily['days'][2]['metaSpend']===0
        && !str_contains(json_encode($daily),'token-demo') && !str_contains(json_encode($daily),$row['version']),
        'Separate reported actions from aggregate purchases, dates, empty days, missing FX and credentials');
    $rate = ['action'=>'rate','accountId'=>$id,'version'=>$row['version'],'bdtRate'=>'120'];
    $admin($path,$rate,403,false);
    foreach (['0', '-1', '2e1', '3.1234567', [], '1,000'] as $invalid) {
        $admin($path,['bdtRate'=>$invalid]+$rate,422);
    }
    $row = $admin($path,$rate)['accounts'][0];
    $admin($path,$rate,409);
    check($row['bdtRate']==='120' && $row['checkedAt']===$state['accounts'][0]['checkedAt']
        && $raw['credentials']===$db->query('SELECT credentials FROM facebook_ads_accounts')->fetchColumn()
        && $home()['days'][0]['metaSpend']===1230,'Local conversion changes neither credentials nor sync timestamp');
    $refresh = ['action'=>'refresh','accountId'=>$id,'version'=>$row['version']];
    $latest = $admin($path,$refresh)['accounts'][0];
    check($latest['version']!==$row['version'] && $latest['report']===$row['report'], 'Stored token refresh');
    $admin($path,$refresh,409);
    $admin($path,['action'=>'disconnect']+$refresh,409);
    $renew = $admin($path,['version'=>$latest['version'],'accessToken'=>'replaced-token-demo']+$save)['accounts'][0];
    check($renew['bdtRate']==='120' && $home()['days'][1]['metaSpend']===13950, 'FX retained across refresh and token renewal');
    $bdt = $admin($path,['accountId'=>'1008']+$save)['accounts'][0];
    $day = $home()['days'][0];
    check($day['metaSpend']===1240.25 && $day['meta']['clicks']===174, 'Mixed account currencies converted separately');
    $admin($path,['accountId'=>'1008','version'=>$bdt['version']]+$rate,422);
    $admin($path,['action'=>'disconnect','accountId'=>'1008','version'=>$bdt['version']]);
    $foreign = $admin($path,['accountId'=>'1009']+$save)['accounts'][0];
    check($home()['days'][0]['zone'], 'Mismatched ad timezone flagged');
    $admin($path,['action'=>'disconnect','accountId'=>'1009','version'=>$foreign['version']]);
    $old = $db->query('SELECT snapshot FROM facebook_ads_accounts')->fetchColumn();
    $legacy = json_decode($old,true);
    unset($legacy['daily'],$legacy['since'],$legacy['until']);
    $change = $db->prepare('UPDATE facebook_ads_accounts SET snapshot=? WHERE account_id=?');
    $change->execute([json_encode($legacy),$id]);
    check($home()['days'][0]['missing'] && $home()['days'][0]['metaSpend']===null, 'Old aggregate not prorated');
    $stale = json_decode($old,true);
    $stale['until'] = $daily['days'][1]['date'];
    $change->execute([json_encode($stale),$id]);
    $nextDay = $home()['days'];
    check($nextDay[0]['missing'] && $nextDay[1]['missing'] && !$nextDay[2]['missing'],
        'An intraday snapshot cannot stand for the entire prior day after midnight');
    $change->execute([$old,$id]);
    $expense = ['kind'=>'expense','category'=>'বিজ্ঞাপন','amount'=>271,'note'=>'Daily test','date'=>$day['date'],'requestId'=>bin2hex(random_bytes(16))];
    $entry = $admin('/api/admin/business',$expense);
    $booked = $home()['days'][0];
    check($booked['adExpense']===$day['adExpense']+271 && $booked['source']==='manual'
        && $booked['net']===$booked['bookProfit'] && $booked['metaSpend']===1230,'Booked expense takes precedence');
    $admin('/api/admin/business',['kind'=>'void','entryId'=>$entry['id'],'note'=>'Daily revert',
        'date'=>$day['date'],'requestId'=>bin2hex(random_bytes(16))]);
    check($home()['days'][0]['adExpense']===$day['adExpense'],'Voided ad expense ignored');
    $both = $admin($path,['accountId'=>'1002']+$save)['accounts'];
    check(count($both)===2 && $both[0]['report']===null && $both[1]===$renew,'Multiple and empty accounts');
    $db->exec("UPDATE facebook_ads_accounts SET credentials='not-readable' WHERE account_id='1002'");
    $last = ['accountId'=>'1002','version'=>$both[0]['version']];
    $admin($path,['action'=>'refresh']+$last,503);
    $remain = $admin($path,['action'=>'disconnect']+$last);
    check($remain===['accounts'=>[$renew]], 'Unlink with unreadable token and keep other account');
    $remove = ['action'=>'disconnect','accountId'=>$id,'version'=>$renew['version']];
    $admin($path,$remove,403,false);
    check($admin($path,$remove)===$empty && $admin($path)===$empty, 'Unlink and purge stored ads');
    $admin($path,$remove,409);
}
