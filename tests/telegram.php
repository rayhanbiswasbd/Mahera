<?php
declare(strict_types=1);

// Runs only against tests/courier-router.php with disposable SQLite and a fake Bot API.
function exerciseTelegram(Closure $guest, Closure $admin, string $temp): void
{
    $path = '/api/admin/telegram';
    $token = '123456789:abcdefghijklmnopqrstuvwxyz_123456789';
    $prepare = ['action'=>'prepare','token'=>$token,'chatId'=>''];
    $verify = static fn(string $code)=>['action'=>'verify','code'=>$code];
    $log = $temp.'/telegram.ndjson';
    $calls = static fn()=>!is_file($log) ? [] : array_map(
        static fn($line)=>json_decode($line,true,16,JSON_THROW_ON_ERROR), file($log,FILE_IGNORE_NEW_LINES)
    );
    $codeFrom = static function (array $payload): string {
        check(preg_match('~<code>([0-9]{6})</code>~',$payload['text'],$m)===1,'A single six-digit Telegram challenge');
        return $m[1];
    };
    $db = new PDO('sqlite:'.$temp.'/mahera.sqlite');
    $db->prepare('DELETE FROM limits WHERE bucket=?')->execute(['order'.hash('sha256','127.0.0.1')]);
    $guest($path,null,401);
    $guest($path,$prepare,401);
    $admin($path,$prepare,403,false);
    $guest('/storage/telegram.key',null,404);
    $initial = $admin($path);
    check(!$initial['configured'] && !$initial['enabled'] && $calls()===[] && !is_file($temp.'/telegram.key'),
        'Telegram stays opt-in and reading settings creates no credentials');
    foreach ([['token'=>'invalid'],['chatId'=>'chat/123'],['chatId'=>'0'],['action'=>'unknown']] as $bad) {
        $admin($path,$bad+$prepare,422);
    }
    $admin($path,$verify('123456'),409);
    $catalog = $guest('/api/site');
    $products = array_column($catalog['site']['products'],null,'slug');
    $p = $products['tashfiya-set'];
    $order = static fn()=>[
        'requestId'=>bin2hex(random_bytes(16)),'revision'=>$catalog['revision'],
        'slug'=>$p['slug'],'variant'=>0,'size'=>$p['sizes'][1],'quantity'=>2,'zone'=>'outside',
        'total'=>2*$p['variants'][0]['price']+$catalog['site']['outsideFee'],
        'name'=>'Buyer <b> & Co','phone'=>'০১৭০০০০০৯৮৭','address'=>'Road <i> & ঢাকা',
    ];

    $challenge = $admin($path,$prepare);
    check($challenge===['pending'=>true] && count($calls())===1,'No token or confirmation code in prepare response');
    $message = $calls()[0];
    $code = $codeFrom($message);
    check((string)$message['chat_id']==='123456789' && !$admin($path)['configured'],'Private /start found, unverified chat inactive');
    $admin($path,$verify($code==='111111'?'222222':'111111'),422);
    $guest('/api/order',$order());
    $admin($path);
    check(count($calls())===1,'Orders are private before code verification');
    $state = $admin($path,$verify($code));
    $admin($path,$verify($code),409);
    $stored = $db->query('SELECT credentials FROM telegram_account')->fetchColumn();
    check($state['configured'] && $state['enabled'] && !str_contains($state['chat'],'123456789')
        && is_file($temp.'/telegram.key') && $stored && !str_contains($stored,$token)
        && !str_contains(json_encode([$state,$admin($path),$guest('/api/site'),$guest('/admin')]),$token),
        'Only verified and encrypted credentials, masked owner state, no exposed token');

    // exercisePush leaves one subscribed mock device. A second request to this single-worker
    // fixture waits for post-response hooks before we inspect the exact transport sequence.
    $trace = $temp.'/notification-trace';
    $submit = static function (string $route, array $data, array $expected, int $http=200) use ($trace,$admin,$guest,$path): array {
        file_put_contents($trace,'');
        $client = $route==='/api/order' ? $guest : $admin;
        $response = $client($route,$data,$http);
        $admin($path);
        check(file($trace,FILE_IGNORE_NEW_LINES)===$expected,
            $route.' HTTP '.$http.' expected notification attempts '.json_encode($expected));
        return $response;
    };
    $both = ['push:201','telegram'];
    $cart = $order();
    $submit('/api/order',['total'=>1]+$cart,[],409);
    $receipt = $submit('/api/order',$cart,$both);
    check($receipt===$submit('/api/order',$cart,[]) && array_keys($receipt)===['id','total'],'Unchanged idempotent web receipt');
    $state = $admin($path);
    check(count($calls())===2 && $state['last']==='sent' && $state['lastAt'],'One send for the accepted web order only');
    $sent = $calls()[1];
    $text = $sent['text'];
    $row = $db->prepare('SELECT rowid FROM orders WHERE id=?');
    $row->execute([$receipt['id']]);
    $number = sprintf('#%02d',$row->fetchColumn());
    $row->closeCursor();
    check((string)$sent['chat_id']==='123456789' && $sent['parse_mode']==='HTML' && $sent['protect_content']===true
        && str_contains($text,$number) && str_contains($text,$receipt['id']) && str_contains($text,'নতুন অর্ডার')
        && str_contains($text,'Buyer &lt;b&gt; &amp; Co') && str_contains($text,'<code>01700000987</code>')
        && str_contains($text,$p['name']) && str_contains($text,$p['variants'][0]['name'])
        && str_contains($text,$cart['size'].' × 2') && str_contains($text,'৳'.$receipt['total'].'.00')
        && str_contains($text,'Road &lt;i&gt; &amp; ঢাকা'),'Escaped Bengali order, saved size, quantity, delivery-inclusive total and phone');

    $manual = [
        'requestId'=>bin2hex(random_bytes(16)),'mode'=>'approved','revision'=>$catalog['revision'],
        'name'=>'Manual sample','phone'=>'01700000986','address'=>'Sample address','zone'=>'inside',
        'items'=>[
            ['slug'=>'jaynah-set','variant'=>0,'size'=>$products['jaynah-set']['sizes'][0],'quantity'=>3],
            ['slug'=>$p['slug'],'variant'=>1,'size'=>'','quantity'=>1],
        ],
        'fee'=>70,'discount'=>100,'advance'=>200,'note'=>'private-fixture-note','transactionId'=>'private-fixture-id',
    ];
    $submit('/api/admin/orders',['items'=>[]]+$manual,[],422);
    $created = $submit('/api/admin/orders',$manual,$both);
    check($submit('/api/admin/orders',$manual,[])===$created,'Stable manual receipt');
    check(count($calls())===3,'Manual order replay must not resend');
    $text = $calls()[2]['text'];
    check(str_contains($text,$created['id']) && str_contains($text,'৳'.$created['total'].'.00')
        && str_contains($text,$products['jaynah-set']['name']) && str_contains($text,'× 3')
        && str_contains($text,$p['variants'][1]['name']) && str_contains($text,'× 1')
        && !str_contains($text,'private-fixture'),'Both manual items and final bill, without private notes or payment details');

    $pause = $admin($path,['action'=>'disable']);
    $submit('/api/order',$order(),['push:201']);
    check($pause['configured'] && !$pause['enabled'] && !$admin($path)['enabled'] && count($calls())===3,
        'Pause prevents sending and keeps settings');
    check($admin($path,['action'=>'enable'])['enabled'],'Resume with stored bot');
    file_put_contents($temp.'/telegram-mode','denied');
    $error = $admin($path,['action'=>'test'],502);
    check(!str_contains(json_encode($error),$token) && !str_contains(json_encode($error),'private-fixture'),
        'Never expose upstream errors or bot tokens');
    file_put_contents($temp.'/telegram-mode','timeout');
    $failed = $order();
    $ok = $submit('/api/order',$failed,$both);
    check($ok===$submit('/api/order',$failed,[]) && $admin($path)['last']==='failed' && count($calls())===5,
        'Telegram timeout does not roll back, retry or corrupt a customer receipt');
    file_put_contents($temp.'/telegram-mode','');
    $test = $admin($path,['action'=>'test']);
    check(count($calls())===6 && !str_contains($calls()[5]['text'],'01700000987') && $test['last']==='failed' && $test['lastAt']!==null,
        'A customer-free test does not overwrite the last order result');
    $newManual = static fn()=>['requestId'=>bin2hex(random_bytes(16)),'transactionId'=>bin2hex(random_bytes(8))]+$manual;
    file_put_contents($temp.'/telegram-mode','timeout');
    $failedManual = $newManual();
    $ok = $submit('/api/admin/orders',$failedManual,$both);
    check($ok===$submit('/api/admin/orders',$failedManual,[]) && $admin($path)['last']==='failed',
        'Telegram outage still allows push and the original manual receipt');
    file_put_contents($temp.'/telegram-mode','');
    file_put_contents($temp.'/push-throw','1');
    try {
        foreach (['/api/order'=>$order(),'/api/admin/orders'=>$newManual()] as $route=>$data) {
            $ok = $submit($route,$data,['push:throw','telegram']);
            $messages = $calls();
            check($ok===$submit($route,$data,[]) && $admin($path)['last']==='sent'
                && str_contains(end($messages)['text'],$ok['id']),
                'A failed push cannot block Telegram or change the receipt for '.$route);
        }
    } finally {
        unlink($temp.'/push-throw');
        unlink($trace);
    }
    $admin($path,['action'=>'disconnect'],403,false);
    $off = $admin($path,['action'=>'disconnect']);
    check(!$off['configured'] && !$off['enabled'],'Disconnect forgets active destination');
    $groupIndex = count($calls());
    $admin($path,['chatId'=>'-1001234567890']+$prepare);
    $group = $calls()[$groupIndex];
    check((string)$group['chat_id']==='-1001234567890','Explicit group chat also requires a code');
    $admin($path,$verify($codeFrom($group)));
    $admin($path,['action'=>'disconnect']);
    $guest('/api/order',$order());
    check(!$admin($path)['configured'] && count($calls())===$groupIndex+1
        && !str_contains(file_get_contents($temp.'/stderr.log'),$token),'No further delivery and no token leaked to server logs');
    foreach (['ambiguous','stale'] as $mode) {
        file_put_contents($temp.'/telegram-mode',$mode);
        $admin($path,$prepare,422);
    }
    check(count($calls())===$groupIndex+1,'Ambiguous or stale private /start must never pick a destination');
    file_put_contents($temp.'/telegram-mode','');
    $admin($path,$prepare);
    $pending = $codeFrom($calls()[$groupIndex+1]);
    $admin($path,['action'=>'cancel']);
    $admin($path,$verify($pending),409);
    $admin($path,$prepare);
    $pending = $codeFrom($calls()[$groupIndex+2]);
    for ($i=1;$i<=5;$i++) $admin($path,$verify('000000'),$i===5 ? 409 : 422);
    $admin($path,$verify($pending),409);
    check(!$admin($path)['configured'],'Cancelled and exhausted verification challenges cannot be used');
}
