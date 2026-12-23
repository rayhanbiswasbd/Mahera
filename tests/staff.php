<?php
declare(strict_types=1);

// Compatibility checks for installations that once allowed staff, on disposable storage only.
function exerciseOwnerOnly(Closure $guest, Closure $admin, string $base, string $temp, string $ownerPassword): void
{
    $route = '/api/admin/staff';
    foreach (['/admin/staff','/admin/staff/','/staff.js','/staff.css'] as $removed) {
        $guest($removed, null, 404);
    }
    foreach ([$guest, $admin] as $client) {
        $client($route, null, 404);
        $client($route, ['action'=>'create'], 404);
    }

    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $owner = $db->query('SELECT authVersion,passwordHash FROM settings')->fetch(PDO::FETCH_ASSOC);
    check((int)$db->query('SELECT count(*) FROM settings')->fetchColumn()===1, 'Single owner settings row');
    $db->exec('CREATE TABLE staff_users (id INTEGER PRIMARY KEY, username TEXT UNIQUE, name TEXT,
        passwordHash TEXT, permissions TEXT, active INTEGER, version INTEGER)');
    $formerPassword = bin2hex(random_bytes(16));
    $row = [1,'former.user','Legacy',password_hash($formerPassword,PASSWORD_ARGON2ID),'["orders","sales"]',1,1];
    $db->prepare('INSERT INTO staff_users VALUES (?,?,?,?,?,?,?)')->execute($row);

    $former = client($base);
    $files = glob($temp.'/sessions/sess_*');
    $session = $former('/api/session');
    $created = array_values(array_diff(glob($temp.'/sessions/sess_*'),$files));
    check(count($created)===1 && !$session['authenticated'], 'Isolated old session fixture');
    // Use the local PHP session handler to serialize a formerly valid, unexpired staff session.
    session_save_path($temp.'/sessions');
    session_id(substr(basename($created[0]),5));
    check(session_start(['use_cookies'=>0,'cache_limiter'=>'']), 'Reopen test session');
    check($_SESSION['csrf']===$session['csrf'], 'This is the new test browser session');
    $_SESSION += ['version'=>-1,'started'=>time(),'seen'=>time(),'staffId'=>1,'staffVersion'=>1,
        'staffOwnerVersion'=>$owner['authVersion']];
    session_write_close();
    $former('/api/orders',null,401);
    $signedOut = $former('/api/session');
    check(!$signedOut['authenticated'] && !isset($signedOut['staff']) && $signedOut['csrf']!==$session['csrf'],
        'A legacy staff session is rejected and rotated');
    $former('/api/admin/sales',[],401);
    $former('/api/admin/site',null,401);
    $former('/api/login',['username'=>'former.user','password'=>$formerPassword],401);
    $former('/api/login',['username'=>'former.user','password'=>$ownerPassword],401);
    $former('/api/login',['password'=>$formerPassword],401);
    check(!$former('/api/session')['authenticated'],'No legacy login accepted');
    $former('/api/login',['username'=>'','password'=>$ownerPassword],401);
    $username = strtolower($admin('/api/session')['owner']['username']);
    $login = $former('/api/login',['username'=>$username,'password'=>$ownerPassword]);
    check($login['authenticated'] && !isset($login['staff']), 'Only the owner can sign in, ignoring username case');
    $former('/api/dashboard');
    $former('/api/logout',[]);
    $former('/api/orders',null,401);
    $admin('/api/dashboard');
    check($db->query('SELECT authVersion,passwordHash FROM settings')->fetch(PDO::FETCH_ASSOC)===$owner
        && $db->query('SELECT * FROM staff_users')->fetch(PDO::FETCH_NUM)===$row,
        'Access checks preserve existing credentials and legacy data');
}

// Model a pre-identity installation only after other checks have finished using this disposable store.
function exerciseOwnerUpgrade(Closure $admin, Closure $other, string $temp, string $password, array $identity): void
{
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $db->exec('ALTER TABLE owner_identity RENAME TO fixture_prior_identity');
    $legacy = ['username'=>'admin', 'password'=>$password];
    $admin('/api/login',compact('password'),401);
    $loggedIn = $admin('/api/login',$legacy);
    check($loggedIn['owner']==['username'=>'admin','email'=>''], 'A legacy owner retains access with the existing password');
    $other('/api/session');
    $other('/api/login',$legacy);
    $update = ['current'=>$password] + $identity;
    $admin('/api/password',$update,403,false);
    $admin('/api/password',['current'=>bin2hex(random_bytes(16))] + $update,401);
    $admin('/api/password',['username'=>'name with spaces'] + $update,422);
    $admin('/api/password',['email'=>'no-at-sign'] + $update,422);
    check($admin('/api/session')['owner']==$loggedIn['owner'], 'Rejected updates preserve owner access');
    $changed = $admin('/api/password',$update);
    check($changed['owner']==$identity && $changed['csrf']!==$loggedIn['csrf'], 'Changing identifiers rotates the session');
    $other('/api/orders',null,401);
    check(!array_key_exists('owner',$admin('/api/logout',[])), 'Logout removes owner data');
    $admin('/api/login',$legacy,401);
    $login = $admin('/api/login',['username'=>$identity['email'],'password'=>$password]);
    check($login['authenticated'] && $login['owner']==$identity, 'New email works and the old default username no longer does');
    $admin('/api/logout',[]);
}
