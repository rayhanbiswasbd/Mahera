<?php
declare(strict_types=1);

function exerciseAlerts(Closure $guest, Closure $admin, string $temp): void
{
    $path = '/api/admin/alerts';
    $guest($path,null,401);
    $guest($path,['through'=>1],401);
    $admin($path,['through'=>1],403,false);
    foreach (['?page=0','?page[]=2','?page=1.2','?summary=0','?actor=owner','?page=1&summary=1'] as $bad) {
        $admin($path.$bad,null,422);
    }
    foreach ([[],['id'=>''],['id'=>[1]],['through'=>'1'],['through'=>-1],
        ['id'=>'example','actor'=>'other'],['through'=>1,'id'=>'example']] as $bad) {
        $admin($path,$bad,422);
    }
    $admin($path,['id'=>'absent-test-order'],404);
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $snapshot = $admin($path.'?summary=1');
    $admin($path,['through'=>$snapshot['latest']+1],404);
    check(array_keys($snapshot) === ['latest','total','unread'] && $snapshot['unread'] === $snapshot['total'],
        'Polling exposes counts only, with no implicit acknowledgement');
    check(!$db->query("SELECT 1 FROM sqlite_master WHERE name='order_alert_reads'")->fetchColumn(),
        'Reading notifications and failed marks leave a pre-upgrade database untouched');

    // Identical order timestamps must not cause skips, duplicates or early acknowledgement.
    $insert = $db->prepare("INSERT INTO orders
        (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,
         unitPrice,zone,fee,total,name,phone,address)
        VALUES (?,?, 'stub',?, 'new','alerts','নমুনা','প্যাকেজ','',1,500,'inside',0,500,
            'Private test','01700000000','Private address')");
    $now = gmdate('c');
    for ($n=1;$n<=11;$n++) $insert->execute(['alert-'.$n,'alert-'.$n,$now]);
    $page = $admin($path);
    $older = $admin($path.'?page=2');
    check(count($page['orders']) === 10 && $page['orders'][0]['id'] === 'alert-11'
        && $older['orders'][0]['id'] === 'alert-1' && $older['page'] === 2
        && !array_intersect(array_column($page['orders'],'id'),array_column($older['orders'],'id')),
        'Stable newest-first notification paging');
    check(array_keys($page['orders'][0]) === ['id','product','createdAt','status','seen']
        && !$page['orders'][0]['seen'] && $page['unread'] === $snapshot['unread']+11,
        'No customer contact, note, amount or request fields in alert rows');
    $seen = $admin($path,['id'=>'alert-11']);
    check($seen['unread'] === $page['unread']-1 && $admin($path,['id'=>'alert-11']) === $seen
        && $admin($path)['orders'][0]['seen'], 'Reading one order is idempotent');
    $insert->execute(['alert-12','alert-12',$now]);
    $all = ['through'=>$page['latest']];
    check($admin($path,$all)['unread'] === 1 && $admin($path,$all)['unread'] === 1,
        'Marking the displayed snapshot leaves a concurrently arriving order unread');
    $after = $admin($path);
    check(!$after['orders'][0]['seen'] && $after['orders'][1]['seen']
        && $after['orders'][1]['status'] === 'new', 'Marking notifications never changes order status');
    check($admin($path,['through'=>$after['latest']])['unread'] === 0
        && $admin($path.'?summary=1')['unread'] === 0, 'Read state persists on subsequent requests');
}
