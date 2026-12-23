<?php
declare(strict_types=1);

function exercisePush(Closure $guest,Closure $admin,Closure $other,string $temp,string $password): void
{
    $path='/api/admin/push';
    $status=['action'=>'status'];
    $guest($path,$status,401);
    $admin($path,$status,403,false);
    $before=$admin($path,$status);
    check($before===['publicKey'=>null,'enabled'=>false,'count'=>0,'device'=>null]
        && !is_file($temp.'/webpush.pem'),'Reading alerts never opts in or creates a signing key');
    $key=$admin($path,['action'=>'prepare'])['publicKey'];
    check(strlen($key)===87 && $other($path,['action'=>'prepare'])['publicKey']===$key,
        'Shared public application server key, generated only on demand');
    check($admin($path,$status)['publicKey']===$key,'Existing public key ready before the next user gesture');
    $guest('/storage/webpush.pem',null,404);
    $guest('/storage/webpush-apple.cache',null,404);
    $guest('/webpush.pem',null,404);
    $enable=['action'=>'enable','publicKey'=>$key];
    foreach (['','https://localhost/ip','https://fcm.googleapis.com.example.org/msg',
        'https://fcm.googleapis.com@localhost/msg','http://web.push.apple.com/x',
        'https://fcm.googleapis.com:1234/a',"https://fcm.googleapis.com/a\n",[]] as $url) {
        $admin($path,['endpoint'=>$url]+$enable,422);
    }
    $live=['endpoint'=>'https://fcm.googleapis.com/fcm/send/mock'];
    $old=['endpoint'=>'https://web.push.apple.com/expired'];
    $admin($path,['publicKey'=>'old']+$enable+$live,409);
    $one=$admin($path,$enable+$live);
    check($one['enabled'] && $one['count']===1 && $admin($path,$enable+$live)===$one &&
        !str_contains(json_encode($one),$live['endpoint']),'Repeated opt-in stores one private endpoint');
    $two=$other($path,$enable+$old);
    check($two['enabled'] && $two['count']===2 && !$admin($path,$status)['enabled'],
        'Per-device status never enumerates other subscriptions');
    $db=new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $db->prepare('DELETE FROM limits WHERE bucket=?')->execute(['order'.hash('sha256','127.0.0.1')]);
    $catalog=$guest('/api/site');
    $product=$catalog['site']['products'][0];
    $variant=$product['variants'][0];
    $order=[
        'requestId'=>bin2hex(random_bytes(16)), 'revision'=>$catalog['revision'],
        'slug'=>$product['slug'],'variant'=>0,'size'=>$variant['needsSize']?$product['sizes'][0]:'',
        'quantity'=>1,'zone'=>'outside','total'=>$variant['price']+$catalog['site']['outsideFee'],
        'name'=>'Push fixture','address'=>'Push fixture address','phone'=>'01700000992'
    ];
    $guest('/api/order',['total'=>0]+$order,409);
    check(!is_file($temp.'/push-results'),'Rejected orders never send a push');
    $receipt=$guest('/api/order',$order);
    check($receipt===$guest('/api/order',$order) && array_keys($receipt)===['id','total'],
        'Checkout retry returns only the original receipt');
    $sent=file_get_contents($temp.'/push-results');
    check(in_array($sent,["201,410\n","410,201\n"],true) && $admin($path,$status+$live)['enabled']
        && $other($path,$status+$old)['count']===1 && !$other($path,$status+$old)['enabled'],
        'Exactly one payload-free push per registered device, removing expired devices');
    $cache=$temp.'/webpush-apple.cache';
    check(is_file($cache),'Private Apple authorization cache created');
    $cached=file_get_contents($cache);
    $other($path,$enable+$old);
    $guest('/api/order',['requestId'=>bin2hex(random_bytes(16))]+$order);
    $admin($path,$status);
    check($cached===file_get_contents($cache) && !str_contains($cached,$old['endpoint'])
        && count(file($temp.'/push-results'))===2,'Reuse the Apple token without storing device URLs');
    check(!$admin($path,['action'=>'disable','device'=>$one['device']])['count'],'Device can be revoked');
    $admin($path,$enable+$live);
    $other($path,$enable+$old);
    // Only in this disposable fixture, deny the Apple cache path and confirm
    // the unaffected browser still receives its own independent wake-up.
    check(rename($cache,$cache.'.prior') && mkdir($cache),'Set up cache failure');
    try {
        $guest('/api/order',['requestId'=>bin2hex(random_bytes(16))]+$order);
        $admin($path,$status);
        $results=file($temp.'/push-results',FILE_IGNORE_NEW_LINES);
        check(count($results)===3 && $results[2]==='201','Apple cache failure does not block Android');
    } finally {
        rmdir($cache);
        rename($cache.'.prior',$cache);
    }
    $pem=$temp.'/webpush.pem';
    check(rename($pem,$pem.'.prior'),'Temporarily disable the isolated key');
    try {
        file_put_contents($pem,'not-a-key');
        $state=$admin($path,$status+$live);
        check($state['enabled'] && $state['count']===2 && $state['publicKey']===null,
            'Unavailable key still allows reviewing existing devices');
        $admin($path,['action'=>'prepare'],503);
        check($admin($path,['action'=>'clear'])['count']===0,'All devices can be revoked');
    } finally {
        unlink($pem);
        rename($pem.'.prior',$pem);
    }
    $admin($path,$enable+$live);
    $other($path,$enable+$old);
    $other('/api/logout',['pushDevice'=>'']);
    $other('/api/login',['username'=>$admin('/api/session')['owner']['username'],'password'=>$password]);
    check($admin($path,$status+$live)['count']===1 && $admin($path,$status+$live)['enabled'],
        'Logout revokes only that device');
}
