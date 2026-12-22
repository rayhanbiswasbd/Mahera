<?php
declare(strict_types=1);

// Only called by check.php against its disposable SQLite and test courier.
function exerciseCustomerTools(Closure $guest, Closure $admin, string $temp): void
{
    $path = '/api/admin/customer-tools';
    $guest($path,[],401);
    $admin($path,[],403,false);
    $admin($path,null,405);
    $clients = '/api/admin/clients';
    $admin($clients,['blacklisted'=>'true'],422);
    $phone = '01792223334';
    $id = 'customer-first';
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $db->prepare('DELETE FROM limits WHERE bucket=?')->execute(['order'.hash('sha256','127.0.0.1')]);
    $create = $db->prepare("INSERT INTO orders (id,requestId,fingerprint,createdAt,slug,product,variant,
        size,quantity,unitPrice,zone,fee,total,name,phone,address)
        VALUES(?,?,?,?,'item','Test','single','',1,900,'outside',100,1000,'Buyer',?,'Test address')");
    $create->execute([$id,$id,$id,gmdate('c'),$phone]);
    $create->execute(['customer-other','customer-other','customer-other',gmdate('c'),'01792223335']);
    $read = ['action'=>'read','phone'=>$phone];
    $list = ['blacklisted'=>true,'q'=>$phone];
    $row = static fn() => $admin('/api/orders',['q'=>$id])['orders'][0];
    $first = $row();
    check(!$first['blacklisted'] && $first['callCount']===0 && !$admin($path,$read)['calls']
        && !$admin($clients,$list)['total'], 'Customer tools work before first use');
    $admin($path,['phone'=>'01999888091']+$read,404);
    $admin($path,['before'=>-1]+$read,422);
    $block = ['action'=>'block','phone'=>'০১৭৯২২২৩৩৩৪','reason'=>'Private block memo','version'=>0];
    $admin($path,['reason'=>'   ']+$block,422);
    $admin($path,['version'=>'0']+$block,422);
    check($admin($path,$block)['blacklisted'] && $row()['blacklisted'], 'Block normalized customer');
    $admin($path,$block,409);
    $before = count(file($temp.'/bookings.jsonl'));
    $admin('/api/steadfast/book',['id'=>$id],409);
    check(count(file($temp.'/bookings.jsonl'))===$before,'Blocked customer never reaches courier');
    $catalog = $guest('/api/site');
    $product = $catalog['site']['products'][0];
    $variant = $product['variants'][0];
    $cart = ['requestId'=>bin2hex(random_bytes(16)),'revision'=>$catalog['revision'],
        'slug'=>$product['slug'],'variant'=>0,'size'=>$variant['needsSize'] ? $product['sizes'][0] : '',
        'quantity'=>1,'zone'=>'outside','total'=>$variant['price']+$catalog['site']['outsideFee'],
        'name'=>'New buyer name','address'=>'Test customer address','phone'=>$phone];
    $receipt = $guest('/api/order',$cart);
    $manual = $admin('/api/admin/customers',compact('phone'));
    $directory = $admin($clients,$list);
    check($directory['total']===1 && $directory['clients'][0]['orders']===2 && $manual['blacklisted']
        && $admin('/api/orders',['q'=>$receipt['id']])['orders'][0]['blacklisted'],
        'Same phone shares restriction, new orders remain visible');
    $call = ['action'=>'call','phone'=>$phone,'orderId'=>$id,'outcome'=>'callback','note'=>'Private call memo',
        'requestId'=>bin2hex(random_bytes(16)),'orderVersion'=>$first['version'],'followUp'=>'2098-05-01'];
    foreach ([['outcome'=>'bad'],['note'=>str_repeat('ক',501)],['followUp'=>'2098-02-30'],
        ['followUp'=>'2000-01-01'],['requestId'=>'']] as $bad) $admin($path,$bad+$call,422);
    $admin($path,['orderId'=>'customer-other']+$call,404);
    check($admin($path,$call)['callCount']===1 && $admin($path,$call)['callCount']===1, 'Call retry is idempotent');
    $admin($path,['note'=>'changed']+$call,409);
    $admin($path,['requestId'=>bin2hex(random_bytes(16))]+$call,409);
    $after = $row();
    check($after['version']===$first['version']+1 && $after['followUp']===$call['followUp']
        && $after['status']===$first['status'] && $after['callCount']===1,'Atomic call and followup without status change');
    $tracking = $guest('/api/track',['id'=>$receipt['id'],'phone'=>$phone]);
    foreach ([$receipt,$manual,$tracking,$after,$directory] as $view) {
        $json = json_encode($view);
        check(!str_contains($json,$call['note']) && !str_contains($json,$block['reason']), 'No private note or reason in other responses');
    }
    check(!array_key_exists('blacklisted',$tracking) && !array_key_exists('callCount',$tracking)
        && !array_key_exists('blacklisted',$receipt), 'Tracking and checkout hide customer controls');
    for ($i=0;$i<10;$i++) {
        $admin($path,['phone'=>$phone,'action'=>'call','outcome'=>'missed','requestId'=>bin2hex(random_bytes(16))]);
    }
    $history = $admin($path,$read);
    $older = $admin($path,['before'=>$history['calls'][9]['id']]+$read);
    check($history['more'] && !$older['more'] && count($older['calls'])===1 && $older['calls'][0]['note']===$call['note']
        && $history['reason']===$block['reason'] && $row()['followUp']===$call['followUp'], 'History page and independent schedule');
    $admin($path,['phone'=>$phone,'action'=>'unblock','version'=>1]);
    $admin($path,$block,409);
    check(!$row()['blacklisted'] && !$admin($clients,$list)['total'] && $row()['callCount']===11,
        'Unblocking preserves call history and prevents stale writes');
    $admin('/api/steadfast/book',['id'=>$id]);
    check(count(file($temp.'/bookings.jsonl'))===$before+1, 'Booking allowed after unblocking');
}
