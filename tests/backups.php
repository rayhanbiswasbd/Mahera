<?php
declare(strict_types=1);

function exerciseBackups(Closure $guest, Closure $admin, string $temp, string $password): void
{
    $path = '/api/admin/backups';
    $guest($path,null,401);
    $guest($path,['action'=>'create'],401);
    $admin($path,['action'=>'create'],403,false);
    $admin($path,['action'=>'schedule','enabled'=>'yes'],422);
    $admin($path,['action'=>'create','path'=>'../private'],422);
    $admin($path,['action'=>'verify','id'=>'../mahera.sqlite'],404);
    $state = static fn()=>$admin($path);
    $byKind = static fn(string $kind)=>array_values(array_filter($state()['copies'],static fn($c)=>$c['kind']===$kind));
    $schedule = static fn(bool $enabled)=>$admin($path,['action'=>'schedule','enabled'=>$enabled]);
    $manual = static fn()=>$admin($path,['action'=>'create'])['copies'][0];
    $restore = static fn(string $id)=>['action'=>'restore','id'=>$id,'password'=>$password,'confirm'=>true];
    $file = static fn(string $id)=>$temp.'/mahera-'.$id.'.mab';
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $sql = static fn(string $table)=>$db->query("SELECT * FROM $table")->fetchAll(PDO::FETCH_ASSOC);
    $auth = static fn()=>[$db->query('SELECT passwordHash,authVersion FROM settings')->fetch(PDO::FETCH_ASSOC),
        $sql('owner_identity')];
    $beforeAuth = $auth();
    check(!$db->query('PRAGMA foreign_key_check')->fetch(),'All fixture references have parents');
    $site = $admin('/api/admin/site');
    $orders = $sql('orders');
    check($orders && !$state()['enabled'] && !$state()['copies'],'Backups default off');
    $db->exec("INSERT INTO business_dates (orderId,status,day) VALUES ('bk-orphan','delivered','2025-01-01')");
    try {
        $admin($path,['action'=>'create'],409);
        check(!$state()['copies'],'Do not label an inconsistent snapshot as verified');
    } finally {
        $db->exec("DELETE FROM business_dates WHERE orderId='bk-orphan'");
    }
    $schedule(true);
    $admin('/api/dashboard');
    $admin('/api/dashboard');
    check(count($byKind('daily'))===1 && $state()['lastDay']===gmdate('Y-m-d',time()+6*3600),
        'One automatic snapshot per Dhaka day, including dashboard refresh');
    $schedule(false);
    $db->exec('UPDATE backup_preferences SET lastDay=NULL');
    $admin('/api/dashboard');
    check(count($byKind('daily'))===1,'Disabled schedule never writes a backup');
    $scheduled = static function () use ($temp): int {
        $env = ['MAHERA_STORAGE'=>$temp,'MAHERA_UPLOADS'=>$temp.'/images'] + getenv();
        $proc = proc_open([PHP_BINARY,'app/backups.php','--daily'],
            [1=>['file',$temp.'/backup-job.log','a'],2=>['file',$temp.'/backup-job.log','a']],
            $pipes,dirname(__DIR__),$env);
        return is_resource($proc) ? proc_close($proc) : -1;
    };
    check($scheduled()===0 && count($byKind('daily'))===1,'CLI honors owner opt-out');
    $schedule(true);
    check($scheduled()===0 && $scheduled()===0 && count($byKind('daily'))===2,
        'Headless scheduler creates one daily file without dashboard traffic');
    $admin('/api/dashboard');
    check(count($byKind('daily'))===2,'Dashboard and CLI share the daily limit');
    $schedule(false);
    $db->exec('UPDATE backup_preferences SET lastDay=NULL');
    $copy = $manual();
    $id = $copy['id'];
    $verify = ['action'=>'verify','id'=>$id];
    $secret = file_get_contents($file($id));
    check($copy['kind']==='manual' && $copy['bytes']===strlen($secret)
        && !str_contains($secret,$orders[0]['phone']) && !str_contains(json_encode($state()),$password)
        && !str_contains(json_encode($state()),$temp) && strlen(file_get_contents($temp.'/backups.key'))===32,
        'Private, encrypted archive and safe metadata');
    $counts = $admin($path,$verify)['verified'];
    check($counts['orders']===count($orders) && !isset($counts['owner_identity']), 'Verified order count, no owner identity in backups');
    $admin($path,$restore($id),403,false);
    $admin($path,['confirm'=>false]+$restore($id),422);
    $admin($path,['password'=>'wrong']+$restore($id),403);
    $change = $site;
    $change['site']['brand']='Sample recovery';
    $changed = $admin('/api/admin/site',$change);
    $db->exec("UPDATE orders SET address='Modified recovery sample'");
    $changedOrders = $sql('orders');

    // Modify only the sample file in the disposable checkout storage.
    file_put_contents($file($id),substr($secret,0,-12));
    $admin($path,$verify,422);
    $admin($path,$restore($id),422);
    check($admin('/api/admin/site')===$changed && $sql('orders')===$changedOrders && !$byKind('safety'),
        'Tamper detected before any restore changes');
    file_put_contents($file($id),$secret);
    $key = $temp.'/backups.key';
    check(rename($key,$key.'.offline'),'Temporarily withhold sample key');
    try {
        $admin($path,['action'=>'create'],503);
        $schedule(true);
        $admin('/api/dashboard');
        check($scheduled()===1,'Scheduler signals a failed daily backup');
        check($state()['failedAt']!==null && !is_file($key),'Missing key never overwritten; dashboard remains available');
        $schedule(false);
    } finally {
        check(rename($key.'.offline',$key),'Return sample key');
    }

    // Simulate an insert failure after DELETE, proving the entire live edit rolls back.
    $db->exec("CREATE TRIGGER bk_test_error BEFORE INSERT ON orders BEGIN SELECT RAISE(ABORT,'test fault'); END");
    try {
        $admin($path,$restore($id),500);
        check($sql('orders')===$changedOrders && $admin('/api/admin/site')===$changed && $byKind('safety'),
            'Failed restore rolled back all writes and retained safety copy');
    } finally {
        $db->exec('DROP TRIGGER bk_test_error');
    }
    $restored = $admin($path,$restore($id));
    $now = $admin('/api/admin/site');
    check($restored['restored']['orders']===count($orders) && $now['site']===$site['site']
        && $now['revision']>$changed['revision'] && $sql('orders')===$orders && $auth()===$beforeAuth,
        'Successful atomic recovery, no auth rollback or stale CMS edit');
    $admin('/api/admin/site',$changed,409);
    $safety = $byKind('safety')[0];
    $admin($path,$restore($safety['id']));
    check($admin('/api/admin/site')['site']===$changed['site'] && $sql('orders')===$changedOrders,
        'Safety snapshot can undo a restore');
    $admin($path,$restore($id));
    for ($i=0;$i<5;$i++) $manual();
    check(count($byKind('manual'))===5 && count($byKind('daily'))===2 && count($byKind('safety'))===3
        && !is_file($file($id)) && $auth()===$beforeAuth && $sql('orders')===$orders,
        'Bounded retention, independent copy groups and fixture restored');
}
