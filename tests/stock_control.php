<?php
declare(strict_types=1);

function exerciseStockControl(Closure $guest, Closure $admin, string $temp): void
{
    $path='/api/admin/stock-control';
    $books='/api/admin/business';
    $db=new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $db->prepare('DELETE FROM limits WHERE bucket=?')->execute(['order'.hash('sha256','127.0.0.1')]);
    $guest($path,null,401);
    $guest($path,[],401);
    $admin($path,[],403,false);
    check($admin($path)===['enabled'=>false,'version'=>''],'Control is opt-in');
    $admin($path,['enabled'=>1,'version'=>''],422);
    $admin($path,['enabled'=>true,'version'=>'','limit'=>5],422);
    $body=['enabled'=>true,'version'=>''];
    $on=$admin($path,$body);
    check($on['enabled'] && strlen($on['version'])===32,'Stock enabled');
    $admin($path,$body,409);
    $catalog=$guest('/api/site');
    $ledger=$admin($books);
    $products=array_column($catalog['site']['products'],null,'slug');
    $option=null;
    foreach (array_reverse($ledger['stock']) as $row) {
        $p=$products[$row['slug']] ?? null;
        if (!$p || $row['tracked'] || $row['available']!==0) continue;
        $index=array_search($row['variant'],array_column($p['variants'],'name'),true);
        if ($index===false) continue;
        $option=$row;
        break;
    }
    check($option!==null,'Unused catalog selection');
    $sku=$option['sku'];
    $item=['slug'=>$option['slug'],'variant'=>$index,'size'=>$option['size'],'quantity'=>1];
    $qty=static fn()=>array_column($admin($books)['stock'],null,'sku')[$sku];
    $entry=['sku'=>$sku,'date'=>$ledger['today'],'note'=>'test stock'];
    $purchase=$admin($books,['kind'=>'purchase','unitCost'=>25,'quantity'=>1,'supplier'=>'Stock private supplier',
        'requestId'=>bin2hex(random_bytes(16))]+$entry);
    $user=['revision'=>$catalog['revision'],'zone'=>'inside','name'=>'Fixture stock buyer',
        'phone'=>'01700000000','address'=>'Fixture buyer address'];
    $fee=$catalog['site']['insideFee'];
    $cart=static fn()=>['requestId'=>bin2hex(random_bytes(16)),'total'=>$fee+$p['variants'][$index]['price']]+$user+$item;
    $order=$cart();
    $receipt=$guest('/api/order',$order);
    check($guest('/api/order',$order)===$receipt && $qty()['available']===0 && $qty()['pending']===1,
        'Receipt retry does not reserve twice');
    $guest('/api/order',$cart(),409);
    $admin($books,['kind'=>'adjustment','quantity'=>-1,'requestId'=>bin2hex(random_bytes(16))]+$entry,409);
    $void=['kind'=>'void','entryId'=>$purchase['id'],'date'=>$ledger['today'],'note'=>'Void source stock',
        'requestId'=>bin2hex(random_bytes(16))];
    $admin($books,$void,409);
    check($qty()['managed'] && $qty()['available']===0,'Pending hold survives attempted source reversal');
    $page=$guest('/'.$option['slug']);
    check(str_contains($page,'"stockLimits"') && !str_contains($page,'Stock private supplier')
        && !str_contains($page,'"unitCost"'),'Store exposes only selectable quantities');
    $manual=static fn()=>['requestId'=>bin2hex(random_bytes(16)),'mode'=>'approved','fee'=>$fee,'discount'=>0,'advance'=>0,
        'items'=>[$item]]+$user;
    $admin('/api/admin/orders',$manual(),409);
    $status=static fn($id,$status,$code=200)=>$admin('/api/status',compact('id','status'),$code);
    $status($receipt['id'],'confirmed');
    check($qty()['reserved']===1 && $qty()['available']===0,'No extra reservation on confirmation');
    $status($receipt['id'],'cancelled');
    check($qty()['available']===1,'Cancelled order frees held stock');
    $other=$admin('/api/admin/orders',$manual());
    $status($receipt['id'],'new',409);
    $guest('/api/order',$cart(),409);
    $status($other['id'],'cancelled');
    $pre=$admin('/api/admin/orders',['mode'=>'preorder']+$manual());
    $last=$guest('/api/order',$cart());
    foreach (['confirmed','partial','delivered','lost'] as $target) {
        $status($pre['id'],$target,409);
    }
    check($qty()['pending']===1 && $qty()['onHand']===1,'Direct pre-order completion cannot consume another hold');
    $status($last['id'],'cancelled');
    $status($pre['id'],'confirmed');
    $admin($books,$void,409);
    $status($pre['id'],'cancelled');
    $result=$admin($books,$void);
    check($admin($books,$void)===$result && empty($qty()['managed']),'After all holds release the reversal is safe and replayable');
    $off=$admin($path,['enabled'=>false,'version'=>$on['version']]);
    check(!$off['enabled'] && !str_contains($guest('/'.$option['slug']),'"stockLimits"'),'Disable returns legacy checkout');
}
