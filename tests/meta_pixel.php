<?php
declare(strict_types=1);

// Disposable server with a fake Graph transport. Never send a production conversion.
function exerciseMetaPixel(Closure $guest, Closure $admin, string $temp): void
{
    $path = '/api/admin/meta-pixel';
    $id = '123456789012345';
    $token = 'simulated-capi-token';
    $save = ['action'=>'save','pixelId'=>$id,'version'=>'','enabled'=>true,'accessToken'=>$token,'removeToken'=>false];
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $db->prepare('DELETE FROM limits WHERE bucket=?')->execute(['order'.hash('sha256','127.0.0.1')]);
    $log = $temp.'/capi.ndjson';
    $calls = static fn()=>is_file($log) ? array_map(static fn($line)=>json_decode($line,true,16,JSON_THROW_ON_ERROR),
        file($log,FILE_IGNORE_NEW_LINES|FILE_SKIP_EMPTY_LINES)) : [];
    $catalog = $guest('/api/site');
    $p = $catalog['site']['products'][0];
    $v = $p['variants'][0];
    $product = '/'.$p['slug'];
    $cart = static fn()=>[
        'requestId'=>bin2hex(random_bytes(16)), 'revision'=>$catalog['revision'], 'slug'=>$p['slug'],
        'variant'=>0, 'size'=>$v['needsSize']?$p['sizes'][0]:'','quantity'=>2,'zone'=>'outside',
        'total'=>2*$v['price']+$catalog['site']['outsideFee'],
        'name'=>'Local Pixel buyer','address'=>'Private sample address','phone'=>'০১৭০০০০০০০০',
    ];
    $choice = ['consent'=>true,'pixelId'=>$id,'capi'=>true,'fbclid'=>'valid-click_1'];
    $order = static fn(array $option)=>['metaPurchase'=>$option]+$cart();
    $guest($path,null,401);
    $guest($path,$save,401);
    $admin($path,$save,403,false);
    $empty = $admin($path);
    check(!$empty['hasToken'] && !$empty['enabled'] && $empty['version']===''
        && !str_contains($guest($product),'"metaPurchase"'), 'Tracking is opt-in and off initially');
    foreach ([['pixelId'=>123],['pixelId'=>'12/34'],['pixelId'=>'0'],['enabled'=>1],['url'=>'https://example.test'],
        ['accessToken'=>"bad\r\nheader"],['accessToken'=>[]],['removeToken'=>true],['action'=>'send']] as $bad) {
        $admin($path,$bad+$save,422);
    }
    check(!is_file($temp.'/meta-pixel.key'), 'No keys created by rejected configuration');
    $state = $admin($path,$save);
    $admin($path,$save,409);
    $html = $guest($product);
    $stored = $db->query('SELECT token FROM meta_pixel')->fetchColumn();
    check(strlen($stored)>40 && strlen(file_get_contents($temp.'/meta-pixel.key'))===32
        && !str_contains(json_encode([$stored,$state,$html]),$token) && !str_contains($html,$stored)
        && $state['hasToken'] && $state['enabled'] && $calls()===[], 'Encrypted settings and no event on save');
    check(str_contains($html,'"metaPurchase":{"pixelId":"'.$id.'","capi":true}')
        && str_contains($guest('/'),'"metaPurchase":{"pixelId":"'.$id.'","capi":true}')
        && !str_contains($guest('/order/track'),'"metaPurchase"') && $guest('/api/site')===$catalog
        && !str_contains(json_encode($admin('/api/admin/site')),$id), 'Only public store and product pages expose the configured Pixel ID');
    check(!str_contains($guest('/'),$token) && !str_contains($guest('/admin'),'"metaPurchase"')
        && !str_contains($guest('/order/track'),$id),'No secret, private order lookup or admin Pixel exposure');
    $guest('/api/order',['total'=>1]+$order($choice),409);
    foreach ([[],['consent'=>1]+$choice,['pixelId'=>'9999999']+$choice,['capi'=>false]+$choice] as $invalid) {
        $receipt = $guest('/api/order',$order($invalid));
        check(array_keys($receipt)===['id','total'],'Invalid consent cannot alter successful checkout');
    }
    $admin($path);
    check($calls()===[], 'No server send on failure, stale config or missing consent');
    $body = $order($choice);
    $receipt = $guest('/api/order',$body);
    $state = $admin($path);
    $sent = $calls();
    $event = $sent[0]['event'];
    check(count($sent)===1 && $sent[0]['pixelId']===$id && $receipt['metaPurchase']['eventId']===$event['event_id']
        && $event['event_name']==='Purchase' && $event['custom_data']['value']===$receipt['total']
        && $event['custom_data']['currency']==='BDT' && $event['custom_data']['num_items']===2
        && $event['event_source_url']==='https://'.$catalog['site']['domain'].$product
        && $event['user_data']['ph']===[hash('sha256','8801700000000')]
        && $event['user_data']['client_user_agent']==='MaheraCheckoutTest/1'
        && preg_match('/^fb\.1\.\d{13}\.valid-click_1$/D',$event['user_data']['fbc'])
        && $state['accepted']===1 && !$state['failed'], 'Consented BDT Purchase with server total, CAPI matching and shared ID');
    foreach ([$body['name'],$body['address'],$token,'01700000000',$receipt['id']] as $private) {
        check(!str_contains(json_encode($event),$private),'No raw order details or secret in event');
    }
    unset($body['metaPurchase']);
    check($guest('/api/order',$body)===['id'=>$receipt['id'],'total'=>$receipt['total']], 'Retry fingerprint independent of choice');
    $paused = $admin($path,['version'=>$state['version'],'accessToken'=>'','enabled'=>false]+$save);
    check($paused['hasToken'] && !$paused['enabled'] && !str_contains($guest($product),'"metaPurchase"')
        && !isset($guest('/api/order',$order($choice))['metaPurchase']), 'Paused pixel ignores old checkout forms');
    $state = $admin($path,['version'=>$paused['version'],'accessToken'=>'','removeToken'=>true]+$save);
    $pixel = $guest('/api/order',$order(['capi'=>false]+$choice));
    $admin($path);
    check(!$state['hasToken'] && isset($pixel['metaPurchase']) && count($calls())===1,'Pixel-only and pause never send CAPI');
    foreach (['expired-capi-token'=>'token','rejected-capi-token'=>'rejected','retry-capi-token'=>'accepted'] as $key=>$expected) {
        $state = $admin($path,['version'=>$state['version'],'accessToken'=>$key]+$save);
        $reply = $guest('/api/order',$order($choice));
        $state = $admin($path);
        check(isset($reply['id'],$reply['metaPurchase']) && $state['lastStatus']===$expected
            && $state['failed']===(int)($expected!=='accepted') && $state['accepted']===(int)($expected==='accepted')
            && !str_contains(json_encode([$state,$reply]),$key), 'Isolated CAPI outcome '.$expected);
    }
    $sent = $calls();
    check(count($sent)===5 && $sent[3]===$sent[4] && $sent[4]['event']['event_id']===$reply['metaPurchase']['eventId'],
        'One transient retry reuses the exact same event and counts once');
    $db->exec("UPDATE meta_pixel SET token='broken'");
    $guest('/api/order',$order($choice));
    $state = $admin($path);
    check($state['lastStatus']==='key' && count($calls())===5,'Unreadable key cannot block orders or send a request');
    $other = $admin($path,['version'=>$state['version'],'pixelId'=>'9999999','accessToken'=>'']+$save);
    check(!$other['hasToken'] && !$other['accepted'] && !$other['failed'], 'Destination change clears old credentials and results');
    $remove = ['action'=>'disconnect','version'=>$other['version']];
    $admin($path,$remove,403,false);
    check($admin($path,$remove)===$empty && $admin($path)===$empty && !str_contains($guest($product),'"metaPurchase"'),
        'Owner disconnect clears destination, token and status');
    check(!str_contains($guest('/'),'"metaPurchase"'),'Home Pixel removed on disconnect');
    $admin($path,$remove,409);
}
