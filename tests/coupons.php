<?php
declare(strict_types=1);

// Run on the isolated HTTP fixture with an authenticated owner.
function exerciseCoupons(Closure $guest, Closure $admin, string $temp): void
{
    $route = '/api/admin/coupons';
    $quote = '/api/coupon';
    $guest($route,null,401);
    $guest($route,[],401);
    $admin($route,[],403,false);
    $guest($quote,null,405);
    $catalog = $guest('/api/site');
    $item = $catalog['site']['products'][0];
    $price = $item['variants'][0]['price'];
    $cart = ['revision'=>$catalog['revision'],'slug'=>$item['slug'],'variant'=>0,'quantity'=>2,'coupon'=>'mahera15'];
    $guest($quote,$cart,422);
    $today = new DateTimeImmutable('today',new DateTimeZone('Asia/Dhaka'));
    $day = $today->format('Y-m-d');
    $rules = ['action'=>'save','version'=>0,'code'=>'MAHERA15','kind'=>'percent','amount'=>15,
        'minimum'=>$price+1,'cap'=>101,'maxUses'=>1,'startsOn'=>$day,'endsOn'=>$day,'active'=>true];
    foreach (['amount'=>101,'kind'=>'other','code'=>'X Y','minimum'=>-5,'startsOn'=>'2026-02-29',
        'cap'=>'100','maxUses'=>-1,'endsOn'=>'2000-01-01','version'=>-1,'active'=>1] as $key=>$invalid) {
        $admin($route,[$key=>$invalid]+$rules,422);
    }
    $admin($route,['kind'=>'fixed']+$rules,422);
    $first = $admin($route,$rules)['coupons'][0];
    check($first['state']==='active' && $first['version']===1 && $first['uses']===0,'Coupon active on both boundary dates');
    $admin($route,['code'=>'mahera15']+$rules,409);
    $toggle = ['action'=>'toggle','version'=>1,'code'=>'MAHERA15','active'=>false];
    check($admin($route,$toggle)['coupons'][0]['state']==='paused','Pause coupon');
    $guest($quote,$cart,422);
    $admin($route,$toggle,409);
    $admin($route,['version'=>2,'active'=>true]+$toggle);
    foreach (['quantity'=>1,'variant'=>-1,'slug'=>'unknown-product','coupon'=>[],'revision'=>-1] as $field=>$bad) {
        $guest($quote,[$field=>$bad]+$cart,$field==='revision'?409:422);
    }
    $preview = $guest($quote,['price'=>1,'subtotal'=>2,'discount'=>5000]+$cart);
    check($preview['code']==='MAHERA15' && $preview['discount']===101 && $preview['subtotal']===$price*2,
        'Quote uses the active catalog and caps the discount');
    $fee = $catalog['site']['outsideFee'];
    $order = $cart + ['requestId'=>bin2hex(random_bytes(16)), 'name'=>'Coupon fixture','address'=>'Test address',
        'zone'=>'outside','phone'=>'01700001234','size'=>$item['variants'][0]['needsSize']?$item['sizes'][0]:'',
        'total'=>2*$price+$fee-101];
    $guest('/api/order',['total'=>1]+$order,409);
    check($admin($route)['coupons'][0]['uses']===0,'Quote and rejected order do not use the last coupon');
    $receipt = $guest('/api/order',$order);
    check($receipt['total']===$order['total'] && $guest('/api/order',$order)===$receipt,'Coupon checkout retry');
    $guest('/api/order',['coupon'=>'OTHER']+$order,409);
    $guest('/api/order',['requestId'=>bin2hex(random_bytes(16))]+$order,422);
    $guest($quote,$cart,422);
    $used = $admin($route)['coupons'][0];
    check($used['uses']===1 && $used['given']===101 && $used['state']==='exhausted','One use for one accepted order');
    $admin($route,['version'=>3,'amount'=>10,'cap'=>0,'maxUses'=>0]+$rules);
    $saved = $admin('/api/orders',['q'=>$receipt['id']])['orders'][0];
    check($saved['discount']===101 && $saved['coupon']==='MAHERA15' && $saved['unitPrice']===$price
        && $saved['total']===$order['total'] && $saved['fee']===$fee,'Historical coupon amount preserved after editing');
    $sales = static fn()=>$admin('/api/admin/sales',['period'=>'today'])['summary'];
    $before = $sales();
    $admin('/api/status',['id'=>$receipt['id'],'status'=>'delivered','previous'=>'new','version'=>$saved['version']]);
    $after = $sales();
    check($after['discount']-$before['discount']===101 && $after['revenue']-$before['revenue']===$receipt['total']
        && $after['subtotal']-$before['subtotal']===2*$price, 'Sales report uses the original saving and net amount');
    check($guest($quote,$cart)['discount']===intdiv(2*$price*10+50,100),'Uncapped whole-taka percentage');
    $fixed = ['kind'=>'fixed','amount'=>20000000,'cap'=>0,'minimum'=>0,'maxUses'=>0,'startsOn'=>'','endsOn'=>'']+$rules;
    foreach (['EXPIRED'=>['endsOn'=>'2001-01-01'],'FUTURE'=>['startsOn'=>'2999-01-01']] as $code=>$dates) {
        $admin($route,['code'=>$code]+$dates+$fixed);
        $guest($quote,['coupon'=>$code]+$cart,422);
    }
    $admin($route,['code'=>'FULL']+$fixed);
    check($guest($quote,['coupon'=>'FULL']+$cart)['discount']===2*$price,'Fixed discount never exceeds subtotal');
    $shipping = $guest('/api/order',['requestId'=>bin2hex(random_bytes(16)),'coupon'=>'FULL','total'=>$fee]+$order);
    check($shipping['total']===$fee,'Delivery stays payable after a full discount');
    $admin($route,['code'=>'ALL100','kind'=>'percent','amount'=>100]+$fixed);
    $insideFee = $catalog['site']['insideFee'];
    $zero = $guest('/api/order',['requestId'=>bin2hex(random_bytes(16)),'coupon'=>'ALL100','zone'=>'inside','total'=>$insideFee]+$order);
    check($zero['total']===$insideFee && $guest('/api/site')===$catalog,'100% discount with zero-fee delivery and no public coupon list');
}
