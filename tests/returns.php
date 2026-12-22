<?php
declare(strict_types=1);

// Uses only the dedicated fixture installed by tests/check.php after manual orders.
function exerciseReturns(Closure $guest, Closure $admin, string $temp): void
{
    $route = '/api/admin/returns';
    $guest($route,[],401);
    $admin($route,[],403,false);
    $admin($route,null,405);
    foreach ([['action'=>'unknown'],['status'=>'bad'],['page'=>0],['type'=>'other'],['q'=>[]]] as $bad) {
        $admin($route,$bad,422);
    }
    $lookup = ['action'=>'lookup','orderId'=>'rt-test-web'];
    $admin($route,$lookup,404);
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $insert = $db->prepare("INSERT INTO orders
        (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,unitPrice,zone,fee,total,name,phone,address)
        VALUES (?,?,'fixture',?,?,'rt-set','Set','Blue','M',2,200,'inside',20,?,'Customer','01900000000','Private street')");
    foreach (['web'=>['delivered',420],'manual'=>['partial',650],'blocked'=>['new',420]] as $key=>[$status,$amount]) {
        $id = 'rt-test-'.$key;
        $insert->execute([$id,$id,gmdate('c'),$status,$amount]);
    }
    $manual = ['items'=>[
        ['slug'=>'rt-set','product'=>'Set','variant'=>'Blue','size'=>'M','quantity'=>2,'unitPrice'=>200],
        ['slug'=>'rt-bag','product'=>'Bag','variant'=>'Red','size'=>'','quantity'=>1,'unitPrice'=>300],
    ],'discount'=>70,'advance'=>30,'note'=>'Private delivery note'];
    $db->prepare("INSERT INTO manual_orders(orderId,details) VALUES ('rt-test-manual',?)")
        ->execute([json_encode($manual,JSON_THROW_ON_ERROR)]);
    $row = $admin($route,$lookup);
    check($row['eligible'] && $row['revision']===0 && $row['items'][0]['remaining']===2,'Return lookup before first case');
    $case = ['action'=>'create','orderId'=>$row['id'],'revision'=>0,'orderStatus'=>'delivered',
        'type'=>'return','quantities'=>[2],'reason'=>'Private reason <sample>'];
    $admin($route,['orderId'=>'rt-test-blocked','orderStatus'=>'new']+$case,409);
    $admin($route,['orderStatus'=>'returned']+$case,409);
    foreach ([['quantities'=>[0]],['quantities'=>[3]],['quantities'=>['2']],['quantities'=>[1,1]],
        ['reason'=>' '],['type'=>'exchange'],['refund'=>1],['replacement'=>'Wrong']] as $bad) {
        $admin($route,$bad+$case,422);
    }
    $start = $admin($route,$case);
    $admin($route,$case,409);
    $id = $start['id'];
    $step = static fn(string $from,string $status)=>['action'=>'update','id'=>$id,'from'=>$from,'status'=>$status];
    $admin($route,$step('requested','completed'),422);
    $admin($route,$step('requested','cancelled'));
    $admin($route,$case,409);
    $case['revision'] = $admin($route,$lookup)['revision'];
    $id = $admin($route,$case)['id'];
    $update = static function (string $from,string $status,array $extra=[],int $code=200) use (&$id,$admin,$route): void {
        $admin($route,['action'=>'update','id'=>$id,'from'=>$from,'status'=>$status]+$extra,$code);
    };
    $update('requested','approved');
    $update('requested','approved',[],409);
    $update('approved','received');
    $posting = ['action'=>'adjust','id'=>$id,'revision'=>0,'orderStatus'=>'delivered',
        'resalable'=>[1],'expense'=>20,'note'=>'Private adjustment'];
    $admin($route,$posting,409);
    $update('received','completed',['refund'=>421,'reference'=>'Receipt'],422);
    $update('received','completed',['refund'=>420],422);
    $update('received','completed',['refund'=>420,'reference'=>'Paid']);
    $update('received','completed',['refund'=>420,'reference'=>'Paid'],409);
    $history = $admin($route,['status'=>'completed','q'=>'RT-TEST-WEB']);
    check($history['total']===1 && $history['cases'][0]['refund']===420 && $history['cases'][0]['receivedAt']
        && $history['cases'][0]['closedAt'],'Filtered case history, dates and settlement');
    $row = $admin($route,$lookup);
    check($row['refunded']===420 && $row['items'][0]['remaining']===0,'Only settled quantities count');
    $admin($route,['revision'=>$row['revision']]+$case,422);

    $report = static fn()=>$admin('/api/admin/business');
    $sku = hash('sha256',json_encode(['rt-set','Blue','M']));
    $stock = static fn($data)=>array_column($data['stock'],null,'sku')[$sku];
    $day = $report()['today'];
    // Two different costs for the sold units, plus the manual order's reservation.
    $seed = $db->prepare("INSERT INTO business_entries(requestId,fingerprint,createdAt,payload) VALUES(?,'fixture',?,?)");
    foreach ([100=>1,120=>3] as $unitCost=>$quantity) {
        $seed->execute(['rt-stock-'.$unitCost,gmdate('c'),json_encode([
            'kind'=>'adjustment','sku'=>$sku,'slug'=>'rt-set','variant'=>'Blue','size'=>'M','product'=>'Set',
            'unitCost'=>$unitCost,'quantity'=>$quantity,'date'=>$day,'note'=>'fixture'
        ])]);
    }
    $base = $report();
    $waiting = ['status'=>'pending','q'=>'rt-test-web'];
    check($admin($route,$waiting)['total']===1,'Old completed case awaits explicit posting');
    foreach ([['resalable'=>[]],['resalable'=>[3]],['resalable'=>['1']],['resalable'=>[-1]],
        ['expense'=>-1],['expense'=>0.5],['refund'=>50],['replacements'=>['fake']]] as $bad) {
        $admin($route,$bad+$posting,422);
    }
    $admin($route,['orderStatus'=>'partial']+$posting,409);
    check($admin($route,$posting)['revision']===1,'First explicit return adjustment');
    $admin($route,$posting,409);
    $posted = $report();
    check($admin($route,$waiting)['total']===0 && $stock($posted)['available']===1
        && $posted['summary']['recovery']===100 && $posted['summary']['refunds']===420
        && $posted['summary']['damaged']===1 && $posted['summary']['returnExpenses']===20
        && $posted['summary']['due']===$base['summary']['due'] && $posted['summary']['revenue']===$base['summary']['revenue'],
        'Original FIFO recovery, damage, refund, expense, no double revenue or changed courier due');
    $admin($route,['revision'=>1,'note'=>'']+$posting,422);
    $admin($route,['revision'=>1,'resalable'=>[2],'expense'=>30,'note'=>'Correction']+$posting);
    $fixed = $report();
    check($stock($fixed)['available']===2 && $fixed['summary']['recovery']===220
        && $fixed['summary']['refunds']===420 && $fixed['summary']['returnExpenses']===30,
        'Correction replaces original impact once');
    $consumed = $admin('/api/admin/business',['requestId'=>bin2hex(random_bytes(16)),'date'=>$day,
        'kind'=>'adjustment','sku'=>$sku,'quantity'=>-2,'note'=>'Test stock reduction']);
    $admin($route,['action'=>'adjust','id'=>$id,'revision'=>2,'orderStatus'=>'delivered','void'=>true,'note'=>'Unsafe'],409);
    check($stock($report())['available']===0,'Undo cannot consume reserved or issued stock');
    $db->prepare('DELETE FROM business_entries WHERE id=?')->execute([$consumed['id']]);
    $db->exec("UPDATE orders SET status='returned' WHERE id='rt-test-web'");
    $released = $report();
    check($stock($released)['available']===2 && $released['summary']['recovery']===0
        && $released['summary']['refunds']===0 && $released['summary']['returnIssues']>0,
        'Courier return already restored stock and excluded revenue, changed status needs review');
    $db->exec("UPDATE orders SET status='delivered' WHERE id='rt-test-web'");
    $admin($route,['action'=>'adjust','id'=>$id,'revision'=>2,'orderStatus'=>'delivered','void'=>true,'note'=>'Reversed']);
    check($report()===$base && $admin($route,$waiting)['total']===1
        && count($admin($route,$waiting)['cases'][0]['audit'])===3,'Void restores balances and preserves private audit');
    check(!str_contains(json_encode($guest('/api/site')),'Private adjustment'),'Private adjustment is not published');

    $lookup['orderId'] = 'rt-test-manual';
    $exchange = ['orderId'=>$lookup['orderId'],'type'=>'exchange','replacement'=>'Green','revision'=>0,
        'orderStatus'=>'partial','quantities'=>[0,1]]+$case;
    $id = $admin($route,$exchange)['id'];
    $update('requested','approved');
    $update('approved','received');
    $update('received','completed',['refund'=>0],422);
    $update('received','completed',['refund'=>100,'reference'=>'Replacement sent']);
    $row = $admin($route,$lookup);
    check(array_column($row['items'],'remaining')===[2,0] && !str_contains(json_encode($row),'Private delivery note'),
        'Per-item allowance without private order notes');
    $swap = ['id'=>$id,'orderStatus'=>'partial','replacements'=>['invalid']]+$posting;
    $admin($route,$swap,422);
    $list = $admin($route,['status'=>'pending','q'=>'rt-test-manual']);
    $replacement = array_values(array_filter($base['stock'],fn($s)=>$s['active'] && !$s['tracked']))[0];
    $swap['replacements'] = [$replacement['sku']];
    $admin($route,$swap,409);
    check(count($list['options'])>0 && $report()===$base,'Out of stock exchange rolls back its posting');
    $inserted = $admin('/api/admin/business',['requestId'=>bin2hex(random_bytes(16)),'date'=>$day,
        'kind'=>'adjustment','sku'=>$replacement['sku'],'quantity'=>1,'unitCost'=>50,'note'=>'Test exchange']);
    $admin($route,$swap);
    $changed = $report();
    $bag = array_column($changed['stock'],null,'slug')['rt-bag'];
    check($bag['reserved']===0 && $bag['onHand']===0 && $changed['summary']['exchangeCost']===50
        && $changed['summary']['refunds']===0,'Partial order releases only the received reservation and issues replacement');
    $db->prepare('DELETE FROM business_entries WHERE id=?')->execute([$inserted['id']]);
    $exchange['revision'] = $row['revision'];
    $admin($route,$exchange,422);
    $id = $admin($route,['quantities'=>[2,0]]+$exchange)['id'];
    $open = $admin($route,['status'=>'open','type'=>'exchange','q'=>'rt-test-manual']);
    check($open['total']===1 && $open['cases'][0]['ceiling']===420,'Partial return cannot exceed selected goods and final fee');
    $update('requested','cancelled');
    check($db->query("SELECT status FROM orders WHERE id='rt-test-web'")->fetchColumn()==='delivered'
        && $db->query("SELECT total FROM orders WHERE id='rt-test-manual'")->fetchColumn()===650,
        'Claims do not change booking, order lifecycle or order total');
    check(!str_contains(json_encode($guest('/api/site')),'Private reason'),'No return notes on public site');
    $db->exec("DELETE FROM return_adjustments WHERE caseId IN
        (SELECT id FROM return_cases WHERE orderId IN ('rt-test-web','rt-test-manual'))");
    $db->exec("DELETE FROM business_entries WHERE requestId IN ('rt-stock-100','rt-stock-120')");
    $db->exec("DELETE FROM return_cases WHERE orderId IN ('rt-test-web','rt-test-manual')");
    $db->exec("DELETE FROM manual_orders WHERE orderId='rt-test-manual'");
    $db->exec("DELETE FROM orders WHERE id IN ('rt-test-web','rt-test-manual','rt-test-blocked')");
}
