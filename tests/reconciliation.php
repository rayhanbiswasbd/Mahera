<?php
declare(strict_types=1);

// Only the isolated HTTP test database is used. The fixtures have no live courier booking.
function exerciseReconciliation(Closure $guest, Closure $admin, string $temp): void
{
    $path = '/api/admin/reconciliation';
    $guest($path,[],401);
    $admin($path,null,405);
    $admin($path,[],403,false);
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $report = static fn() => $admin('/api/admin/business');
    $today = $report()['today'];
    $yesterday = (new DateTimeImmutable($today))->modify('-1 day')->format('Y-m-d');
    $statement = static fn(string $csv) => ['action'=>'preview','date'=>$today,'csv'=>$csv];
    $confirm = static fn(array $preview,string $csv) => [
        'action'=>'confirm','requestId'=>bin2hex(random_bytes(16)),'token'=>$preview['token'],'date'=>$today,'csv'=>$csv
    ];
    $header = "invoice,amount,fee\n";
    foreach (['', $header, "wrong,format,fee\n1,2,3", $header."\"broken,1,2", $header."A,2",
        $header.str_repeat("X,1,2\n",251), str_repeat('a',131073)] as $bad) {
        $admin($path,$statement($bad),422);
    }

    $insert = $db->prepare("INSERT INTO orders
        (id,requestId,fingerprint,createdAt,status,slug,product,variant,size,quantity,
         unitPrice,zone,fee,total,name,phone,address)
        VALUES (?,?,'fixture',?,'new','fixture','Product','Variant','',1,
          1000,'outside',120,1120,'Reconciliation private fixture','01700000000','Private address')");
    foreach (['REC-A','REC-B','REC-C','REC-D'] as $id) {
        $insert->execute([$id,bin2hex(random_bytes(16)),gmdate('c')]);
    }
    $admin('/api/admin/advance',['id'=>'REC-A','version'=>0,'verified'=>true,
        'amount'=>120,'method'=>'bkash','transactionId'=>'REC-ADV-01']);
    foreach (['REC-A','REC-B','REC-C'] as $id) $admin('/api/status',compact('id')+['status'=>'delivered']);
    $bad = $header."REC-A,900,50\nREC-B,1100,20\nREC-B,1100,20\nREC-D,1000,120\nABSENT,50,10\nREC-C,5.50,2";
    $issues = $admin($path,$statement($bad));
    check(!$issues['ready'] && $issues['rows'][0]['difference']===-50 &&
        array_column($issues['rows'],'state')===['mismatch','duplicate','duplicate','undelivered','unknown','invalid'],
        'Never settle an unmatched, duplicate, unavailable or invalid row');
    $admin($path,$confirm($issues,$bad),409);
    $early = $admin($path,['date'=>$yesterday]+$statement($header.'REC-A,950,50'));
    check($early['rows'][0]['state']==='early','Reject statement before delivery');
    $initial = $header."REC-A,950,50\nREC-B,1020,100";
    $old = $admin($path,$statement($initial));
    check($old['ready']===2 && $old['rows'][0]['due']===1000,'Web advance reduces COD');
    $admin('/api/admin/business',['kind'=>'payment','requestId'=>bin2hex(random_bytes(16)),
        'date'=>$today,'orderId'=>'REC-B','amount'=>200,'fee'=>20,'reference'=>'FIRST']);
    $admin($path,$confirm($old,$initial),409);
    $used = $admin($path,$statement("invoice,amount,fee,reference\nREC-B,840,60,FIRST"));
    check($used['rows'][0]['state']==='reference','Reject repeated active reference');
    check(!$db->query("SELECT 1 FROM sqlite_master WHERE name='courier_reconciliations'")->fetchColumn(),
        'No schema changes on preview or stale confirmation');

    $before = $report();
    $csv = "\xEF\xBB\xBFInvoice,Amount,Fee,Reference\r\nREC-A,৯৫০,৫০,\"BATCH,1\"\r\nREC-B,840.00,60,\r\nREC-C,200,0,SKIPPED";
    $preview = $admin($path,$statement($csv));
    check($report()===$before && $preview['ready']===2 && $preview['fee']===110 && $preview['amount']===1790
        && $preview['rows'][0]['reference']==='BATCH,1' && $preview['rows'][1]['due']===900 &&
        !str_contains(json_encode($preview,JSON_THROW_ON_ERROR),'Private address'),'Preview is read-only, scoped and exact');
    $post = $confirm($preview,$csv);
    $admin($path,['token'=>'']+$post,422);
    $admin($path,['csv'=>str_replace('840','800',$csv)]+$post,409);
    $admin($path,['ready'=>3]+$post,422);
    $db->exec("CREATE TRIGGER halt_reconciliation_test AFTER INSERT ON business_entries
        WHEN NEW.paymentOrder='REC-B' BEGIN SELECT RAISE(ABORT,'fixture rollback'); END");
    try {
        $admin($path,$post,500);
        check($report()===$before,'Failure on second payment rolls back the first');
    } finally {
        $db->exec('DROP TRIGGER halt_reconciliation_test');
    }
    $saved = $admin($path,$post);
    check($saved['posted']===2 && $admin($path,$post)===$saved,'Lost response retry is idempotent');
    $admin($path,['csv'=>$initial]+$post,409);
    $admin($path,$confirm($preview,$csv),409);
    $after = $report();
    $orders = array_column($after['orders'],null,'id');
    check($orders['REC-A']['due']===0 && $orders['REC-B']['due']===0 && $orders['REC-C']['due']===1120
        && $after['summary']['paid']===$before['summary']['paid']+1790
        && $after['summary']['fees']===$before['summary']['fees']+110
        && $after['summary']['due']===$before['summary']['due']-1900,
        'Only matched payments affect the existing ledger and outstanding balances');
    $posted = array_values(array_filter($after['entries'],fn($e)=>($e['orderId']??null)==='REC-A'));
    check(count($posted)===1,'One receipt per matched invoice');
    $admin('/api/admin/business',['kind'=>'void','requestId'=>bin2hex(random_bytes(16)),
        'date'=>$today,'entryId'=>$posted[0]['id'],'note'=>'পরীক্ষার সংশোধন']);
    $admin($path,$post);
    $again = $admin($path,$statement($csv));
    check(array_column($again['rows'],'state')===['ready','settled','mismatch'],
        'Voids restore due and release reference, old request replay cannot restore a voided receipt');
}
