<?php
declare(strict_types=1);

function exerciseUtm(Closure $guest, Closure $admin, string $temp): void
{
    $path='/api/admin/utm';
    $guest($path,[],401);
    $admin($path,[],403,false);
    $admin($path,['unknown'=>'tag'],422);
    $admin($path,['from'=>'2024-02-30'],422);
    $admin($path,['from'=>'2024-01-02','to'=>'2024-01-01'],422);
    $db=new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $db->prepare('DELETE FROM limits WHERE bucket=?')->execute(['order'.hash('sha256','127.0.0.1')]);
    $catalog=$guest('/api/site');
    $p=$catalog['site']['products'][0];
    $v=$p['variants'][0];
    $cart=static fn(mixed $utm)=>[
        'requestId'=>bin2hex(random_bytes(16)), 'revision'=>$catalog['revision'],'slug'=>$p['slug'],
        'variant'=>0,'size'=>$v['needsSize']?$p['sizes'][0]:'','quantity'=>1,'zone'=>'outside',
        'total'=>$v['price']+$catalog['site']['outsideFee'],'name'=>'Private campaign customer',
        'address'=>'Private campaign address','phone'=>'০১৭০০০০০০০০','utm'=>$utm,
    ];
    $campaign='120734682964572909';
    $tags=['source'=>'facebook','medium'=>'paid_social','campaign'=>'ঈদ অফার','id'=>$campaign,
        'content'=>'video-1','term'=>'abaya','url'=>'https://private.example/'];
    $report=static fn()=>array_values(array_filter($admin($path,[])['rows'],fn($r)=>$r['campaignId']===$campaign));
    $body=$cart($tags);
    $guest('/api/order',['total'=>0]+$body,409);
    check(!$report(),'Rejected checkout must not create attribution');
    $first=$guest('/api/order',$body);
    check($first===$guest('/api/order',['utm'=>['source'=>'other']]+$body),'Changed campaign tags preserve original receipt');
    $admin('/api/status',['id'=>$first['id'],'status'=>'delivered']);
    $second=$guest('/api/order',$cart($tags));
    $admin('/api/status',['id'=>$second['id'],'status'=>'cancelled']);
    $rows=$report();
    $row=$rows[0];
    check(count($rows)===1 && $row['source']==='facebook' && $row['campaign']==='ঈদ অফার'
        && $row['medium']==='paid_social' && $row['term']==='abaya' && $row['content']==='video-1'
        && $row['orders']===2 && $row['delivered']===1 && $row['cancelled']===1 && $row['revenue']===$first['total'],
        'UTM groups retain exact labels, long ID, actual statuses and delivered total after retry');
    $guest('/api/order',$cart(['source'=>'instagram','id'=>$campaign,'term'=>'০১৭০০০০০০০০',
        'content'=>'<script>alert(1)</script>','medium'=>'buyer@example.com','campaign'=>str_repeat('z',130)]));
    $rows=$report();
    check(count($rows)===2 && $rows[1]['source']==='instagram' && $rows[1]['term']===''
        && $rows[1]['medium']==='' && $rows[1]['campaign']==='' && $rows[1]['content']==='', 'Unsafe UTM fields are ignored');
    foreach (['Private campaign','https://private.example','phone','address','orderId',$first['id']] as $private) {
        check(!str_contains(json_encode($rows),$private),'Only anonymous aggregate tags leave the report');
    }
    $unknown=$guest('/api/order',$cart(['source'=>[],'id'=>'https://example.test','extra'=>'unknown']));
    check($unknown['id'] && !str_contains(json_encode($guest('/api/site')),$campaign),
        'Malformed tags cannot block checkout or affect public storefront');
    $statement=$db->prepare('SELECT COUNT(*) FROM order_utm WHERE orderId=?');
    $statement->execute([$unknown['id']]);
    check((int)$statement->fetchColumn()===0,'Invalid tags ignored');
    $statement->closeCursor();
    $today=$admin($path,[])['today'];
    $start=new DateTimeImmutable($today,new DateTimeZone('Asia/Dhaka'));
    $before=$start->modify('-1 day')->format('Y-m-d');
    $move=$db->prepare('UPDATE orders SET createdAt=? WHERE id=?');
    $move->execute([gmdate('c',$start->getTimestamp()-1),$first['id']]);
    $range=$admin($path,['from'=>$before,'to'=>$before]);
    $past=array_values(array_filter($range['rows'],fn($r)=>$r['campaignId']===$campaign));
    check(count($past)===1 && $past[0]['orders']===1 && $past[0]['revenue']===$first['total'],
        'Attribution follows Dhaka order placement day and current delivery status');
}
