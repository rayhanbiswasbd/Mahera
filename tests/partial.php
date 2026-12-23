<?php
declare(strict_types=1);

// Two isolated receipts on a past day keep this independent of today's sales.
function exercisePartial(Closure $guest, Closure $admin, string $temp): void
{
    $route = '/api/admin/partial';
    $guest($route,null,401);
    $guest($route,[],401);
    $admin($route,[],403,false);
    $admin($route,['action'=>'list','page'=>-1],422);
    $admin($route,['action'=>'list','url'=>'bad'],422);
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $day = '2003-06-12';
    $id = 'part-manual';
    $web = 'part-web';
    $db->exec('CREATE TABLE IF NOT EXISTS manual_orders(orderId TEXT PRIMARY KEY REFERENCES orders(id),details TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS business_dates(orderId TEXT PRIMARY KEY REFERENCES orders(id),status TEXT NOT NULL,day TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS business_entries(id INTEGER PRIMARY KEY,requestId TEXT NOT NULL UNIQUE,
        fingerprint TEXT NOT NULL,createdAt TEXT NOT NULL,payload TEXT NOT NULL,
        paymentOrder TEXT REFERENCES orders(id),reverses INTEGER UNIQUE REFERENCES business_entries(id))');
    $insert = $db->prepare("INSERT INTO orders
        (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
        VALUES (?,?,'fixture','2003-06-10T10:00:00Z','partial','part-a','Sample A','Set','S',?,200,'inside',60,?,
        'Private buyer','01700000123','Private location')");
    $insert->execute([$id,$id,4,1660]);
    $insert->execute([$web,$web,2,460]);
    $db->exec("INSERT INTO business_dates VALUES('part-manual','partial','$day'),('part-web','partial','$day')");
    $items = [];
    foreach ([['part-a','Sample A','S',1,200,110],['part-b','Sample B','M',3,500,300]] as $line) {
        [$slug,$product,$size,$quantity,$unitPrice,$cost] = $line;
        $sku = hash('sha256',json_encode([$slug,'Set',$size]));
        $item = compact('sku','slug','product','size','quantity','unitPrice') + ['variant'=>'Set'];
        $items[] = $item;
        $entry = ['kind'=>'purchase','date'=>$day,'quantity'=>5,'unitCost'=>$cost,
            'amount'=>5*$cost,'note'=>'','supplier'=>'Private supplier']+$item;
        $db->prepare("INSERT INTO business_entries(requestId,fingerprint,createdAt,payload) VALUES(?,'fixture',?,?)")
            ->execute([$slug,$day,json_encode($entry)]);
    }
    $db->prepare("INSERT INTO manual_orders VALUES(?,?)")->execute([$id,json_encode([
        'advance'=>100,'discount'=>100,'items'=>$items,'note'=>'Private note'
    ])]);
    $where = '?from='.$day.'&to='.$day;
    $books = static fn()=>$admin('/api/admin/business'.$where);
    $get = static fn()=>$admin($route,['action'=>'list','q'=>'part-']);
    $list = $get();
    check($list['open']===2 && !str_contains(json_encode($list),'Private')
        && !str_contains(json_encode($list),'01700000123'),'Partial queue limits projection to line items and totals');
    $before = $admin('/api/dashboard')['deliveredValue'];
    $settle = ['action'=>'settle','orderId'=>$id,'version'=>0,'kept'=>[0,2],'damaged'=>[0,1],
        'fee'=>60,'collected'=>900,'confirm'=>true];
    foreach ([['kept'=>[0]],['kept'=>['1',0]],['damaged'=>[0,2]],['collected'=>961],['confirm'=>false],
        ['fee'=>61],['kept'=>[0,0]],['collected'=>-1],['total'=>1]] as $bad) {
        $admin($route,$bad+$settle,422);
    }
    $admin($route,['version'=>1]+$settle,409);
    $saved = $admin($route,$settle);
    check($saved===$admin($route,$settle) && $saved['settled']['total']===1000,'Replay does not move stock twice');
    $admin($route,['collected'=>850]+$settle,409);
    $admin('/api/status',['id'=>$id,'status'=>'delivered'],409);
    $reopen = ['action'=>'reopen','orderId'=>$id,'version'=>1,'confirm'=>true];
    $stockPath = '/api/admin/stock-control';
    $policy = $admin($stockPath);
    $db->exec("INSERT INTO orders
        (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
        VALUES ('part-held','part-held','fixture','2003-06-10T10:00:00Z','new','part-a','Sample A','Set','S',3,200,'inside',
        60,660,'Private buyer','01700000123','Private location')");
    try {
        if (!$policy['enabled']) $admin($stockPath,['enabled'=>true,'version'=>$policy['version']]);
        $admin($route,$reopen,409);
        check($get()['done']===1,'A correction cannot consume stock already committed to a newer order');
    } finally {
        $db->exec("DELETE FROM orders WHERE id='part-held'");
        if (!$policy['enabled']) $admin($stockPath,['enabled'=>false,'version'=>$admin($stockPath)['version']]);
    }
    $admin($route,$reopen);
    check($books()['summary']['partial']===2,'Reopen returns to unresolved state');
    $admin($route,$settle,409);
    $admin($route,['version'=>2]+$settle);
    $admin($route,['orderId'=>$web,'kept'=>[1],'damaged'=>[0],'collected'=>250]+$settle);
    $report = $books();
    $summary = $report['summary'];
    $stock = array_column($report['stock'],null,'slug');
    check($stock['part-a']['onHand']===4 && $stock['part-b']['onHand']===2
        && !$stock['part-a']['reserved'] && !$stock['part-b']['reserved'],'Kept and damaged pieces leave stock only once');
    check(!$summary['partial'] && $summary['cost']===710 && $summary['loss']===300
        && $summary['revenue']===1250 && $admin('/api/dashboard')['deliveredValue']===$before+1250,
        'Exact partial revenue, FIFO cost and damage');
    $sales = $admin('/api/admin/sales',['period'=>'custom','from'=>$day,'to'=>$day]);
    check($sales['summary']['quantity']===3 && $sales['summary']['discount']===70
        && $sales['summary']['revenue']===1250 && count($sales['products'])===2,'Sales projection includes web and manual kept lines');
    $profit = $admin('/api/admin/product-profit'.$where);
    check($profit['revenue']===1250 && array_sum(array_column($profit['rows'],'loss'))===300,'Product profits reflect settlement');
    $pay = ['kind'=>'payment','date'=>$day,'amount'=>840,'fee'=>60,'orderId'=>$id,'reference'=>'partial-payment',
        'requestId'=>bin2hex(random_bytes(16))];
    $admin('/api/admin/business',['date'=>'2003-06-11']+$pay,422);
    $admin('/api/admin/business',['amount'=>841]+$pay,409);
    $preview = $admin('/api/admin/reconciliation',['action'=>'preview','date'=>$day,'csv'=>"invoice,amount,fee\n$id,840,60"]);
    check($preview['ready']===1 && $preview['rows'][0]['due']===900,'Courier claim excludes the advance');
    $admin('/api/admin/business',$pay);
    $admin($route,['version'=>3]+$reopen,409);
    $returns = '/api/admin/returns';
    $lookup = $admin($returns,['action'=>'lookup','orderId'=>$id]);
    check(array_column($lookup['items'],'remaining')===[0,2] && $lookup['total']===1000,'Return only the kept pieces');
    $create = ['action'=>'create','type'=>'return','orderId'=>$id,'orderStatus'=>'partial',
        'revision'=>0,'quantities'=>[0,1],'reason'=>'Test return'];
    $admin($returns,['quantities'=>[1,0]]+$create,422);
    $case = $admin($returns,$create)['id'];
    foreach (['requested'=>'approved','approved'=>'received','received'=>'completed'] as $from=>$status) {
        $admin($returns,['action'=>'update','id'=>$case,'from'=>$from,'status'=>$status]
            + ($status==='completed'?['refund'=>400,'reference'=>'refund-1']:[]));
    }
    $admin($returns,['action'=>'adjust','id'=>$case,'orderStatus'=>'partial','revision'=>0,
        'resalable'=>[1],'expense'=>0,'replacements'=>[]]);
    check(array_column($books()['stock'],null,'slug')['part-b']['onHand']===3,'Later return credits the original kept sale');
    check($get()['done']===2 && $db->query("SELECT total FROM orders WHERE id='$id'")->fetchColumn()===1660,
        'Immutable original invoice');
    // Leave a settled fixture for backup/restore coverage.
}
