<?php
declare(strict_types=1);

// Only the disposable HTTP and browser fixtures use this router. Never send a real parcel.
$storage = realpath((string)getenv('MAHERA_STORAGE'));
if (PHP_SAPI !== 'cli-server' || !$storage || !getenv('MAHERA_STORAGE')
    || strcasecmp(dirname($storage), (string)realpath(sys_get_temp_dir())) !== 0
    || !preg_match('/^mahera-(?:check|ui)-[a-zA-Z0-9_-]+$/D', basename($storage))) {
    http_response_code(403);
    exit;
}
// A successful storefront order may trigger a lookup after the receipt is committed.
if (parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) !== '/api/order'
    && !str_starts_with($_SERVER['REQUEST_URI'], '/api/steadfast')
    && parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) !== '/api/admin/campaigns'
    && parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) !== '/api/admin/meta-pixel'
    && !in_array(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH), [
        '/api/admin/telegram','/api/admin/orders',
        '/api/admin/facebook-ads','/api/admin/facebook-login','/api/admin/ads-sync','/api/admin/ads-controls',
    ],true)
    && !str_starts_with($_SERVER['REQUEST_URI'], '/api/admin/fraud')) {
    require dirname(__DIR__) . '/public/index.php';
    return;
}

define('MAHERA_RENDER', true);
require dirname(__DIR__) . '/app/api.php';

$fake = static function (string $path, array $keys, ?array $payload = null) use ($storage): array {
    if ($keys['apiKey'] !== 'fake-api-key' || $keys['secretKey'] !== 'fake-secret-key') {
        // Deliberately echo a key to check that upstream errors stay private.
        return ['http'=>401, 'body'=>['status'=>401, 'message'=>'Invalid key: '.$keys['apiKey']]];
    }
    if ($path === 'get_balance') {
        return ['http'=>200, 'body'=>['status'=>200, 'current_balance'=>0]];
    }
    if (preg_match('~^fraud_check/score/(01[3-9][0-9]{8})$~D', $path, $parts)) {
        file_put_contents($storage.'/fraud-calls', "check\n", FILE_APPEND | LOCK_EX);
        $phone = $parts[1];
        if ($phone === '01700000001') {
            return ['http'=>429, 'body'=>['error'=>'Quota exceeded','limit'=>18]];
        }
        $scored = $phone === '01700000003';
        return ['http'=>200,'body'=>[
            'status'=>200, 'phone'=>$phone === '01700000002' ? 'wrong' : $phone,
            'scoring_disabled'=>!$scored, 'score'=>$scored ? 78 : null, 'level'=>$scored ? 'medium' : null,
            'delivery_ratio'=>75, 'cancellation_ratio'=>25, 'return_ratio'=>25,
            'total_reports'=>$scored ? 1 : 0, 'doubtful_reports'=>false,
            'delivered_count'=>null, 'cancelled_count'=>null,
        ]];
    }
    if ($path === 'parcel_states') {
        $scenario = is_file($storage.'/scenario') ? file_get_contents($storage.'/scenario') : '';
        if ($scenario === 'quota') return ['http'=>429, 'body'=>['error'=>'sensitive']];
        if ($scenario === 'invalid') return ['http'=>200, 'body'=>['states'=>['in_review'=>['count'=>-2]]]];
        if ($scenario === 'incomplete') return ['http'=>200,'body'=>['states'=>['in_review'=>['count'=>0]]]];
        return ['http'=>200,'body'=>['status'=>200,'states'=>[
            'in_review'=>['count'=>6,'cod_amount'=>'10450.50'],
            'delivery_processing'=>['count'=>20,'cod_amount'=>31400],
            'cod_processing'=>['count'=>9,'cod_amount'=>17000],
            'return_requests'=>['count'=>1],
            'other'=>['count'=>40],
        ]]];
    }
    if (preg_match('~^parcel_states/(in_review|cod_processing|delivery_processing|return_requests)\?page=([12])&per_page=20$~D', $path, $match)) {
        $empty = $match[1] === 'return_requests';
        return ['http'=>200,'body'=>['status'=>200,'meta'=>['last_page'=>$empty ? 1 : 2],
            'data'=>$empty ? [] : [['invoice'=>'DEMO-'.$match[2], 'consignment_id'=>112233,
                'recipient_phone'=>'sensitive','tracking_code'=>'TR-12','cod_amount'=>'1200.00','status'=>'pending']]]];
    }
    if ($path === 'create_order') {
        file_put_contents($storage.'/bookings.jsonl', json_encode($payload, JSON_THROW_ON_ERROR)."\n", FILE_APPEND | LOCK_EX);
        $scenario = is_file($storage.'/scenario') ? file_get_contents($storage.'/scenario') : '';
        if ($scenario === 'timeout') {
            throw new RuntimeException('Simulated timeout');
        }
        if ($scenario === 'rejected') {
            return ['http'=>422, 'body'=>['status'=>422, 'errors'=>['recipient_phone'=>['Invalid phone']]]];
        }
        if ($scenario === 'duplicate') {
            return ['http'=>422, 'body'=>['status'=>422, 'errors'=>['invoice'=>['Already taken']]]];
        }
        return ['http'=>200, 'body'=>['status'=>200, 'consignment'=>[
            'consignment_id'=>12345678, 'tracking_code'=>'TRACK12345', 'status'=>'in_review',
            'invoice'=>$scenario === 'mismatch' ? 'OTHER-ORDER' : $payload['invoice'],
        ]]];
    }
    if ($path === 'status_by_cid/12345678' || preg_match('~^status_by_invoice/MH-[0-9A-F]{12}$~D', $path)) {
        $scenario = is_file($storage.'/scenario') ? file_get_contents($storage.'/scenario') : '';
        return ['http'=>200, 'body'=>['status'=>200, 'delivery_status'=>match ($scenario) {
            'missing'=>'not_found', 'delivered'=>'delivered', 'cancelled'=>'cancelled', 'partial'=>'partial_delivered', default=>'pending'
        }]];
    }
    throw new RuntimeException('Unexpected courier request');
};

$fakeFraud = static function (string $token, string $phone) use ($storage): array {
    file_put_contents($storage.'/multi-fraud-calls', "check\n", FILE_APPEND | LOCK_EX);
    if (!preg_match('/^01[3-9][0-9]{8}$/D', $phone)) {
        throw new RuntimeException('Expected a normalized local phone number');
    }
    if ($token !== 'demo-api-key') {
        return ['http'=>401, 'body'=>['status'=>'error','message'=>'private-fixture '.$token]];
    }
    if ($phone === '01700000001') {
        return ['http'=>429, 'body'=>['status'=>'error','message'=>'private-fixture quota']];
    }
    if ($phone === '01700000002') {
        return ['http'=>200, 'body'=>['status'=>'success','data'=>['summary'=>['total_parcel'=>-1]]]];
    }
    if ($phone === '01700000004') {
        throw new RuntimeException('private-fixture connection failed');
    }

    if ($phone === '01700000997' && !is_file($storage.'/first-fraud-failure')) {
        file_put_contents($storage.'/first-fraud-failure','1',LOCK_EX);
        return ['http'=>503,'body'=>[]];
    }
    if (in_array($phone,['01700000994','01700000993'],true)) return ['http'=>503,'body'=>[]];
    if ($phone === '01700000999') {
        $zero = ['total_parcel'=>3,'success_parcel'=>0,'cancelled_parcel'=>3,'success_ratio'=>0];
        return ['http'=>200,'body'=>['status'=>'success','data'=>['pathao'=>$zero,'summary'=>$zero]]];
    }
    $empty = $phone === '01700000003';
    $data = [];
    foreach ([
        'pathao'=>['Pathao',150,120,30,80],
        'steadfast'=>['SteadFast',200,175,25,87.5],
        'parceldex'=>['ParcelDex',0,0,0,0],
        'courrierfast'=>['CourrierFast',50,45,5,90],
        'redx'=>['Redx',80,65,15,81.25],
        'paperfly'=>['PaperFly',100,90,10,90],
        'carrybee'=>['CarryBee',40,35,5,87.5],
        'summary'=>[null,620,530,90,85.48],
    ] as $id=>[$name,$total,$success,$cancelled,$ratio]) {
        $data[$id] = [
            'total_parcel'=>$empty ? 0 : $total, 'success_parcel'=>$empty ? 0 : $success,
            'cancelled_parcel'=>$empty ? 0 : $cancelled, 'success_ratio'=>$empty ? 0 : $ratio,
        ];
        if ($name !== null) {
            $data[$id] += ['name'=>$name,'logo'=>'https://private-fixture.invalid/logo.png'];
        }
    }
    $reply = ['status'=>'success','data'=>$data,'reports'=>[],'private'=>'private-fixture'];
    if (!$empty) {
        $reply['risk_verdict'] = ['level'=>'safe','label'=>'Safe','action'=>'OK to ship','color'=>'green',
            'reasons'=>['Strong delivery success rate (85.48%)']];
    }
    if ($phone === '01700000005') {
        $reply['phone'] = '01700000006';
    }
    return ['http'=>200,'body'=>$reply];
};
$fakePush = static function (array $requests) use ($storage): array {
    $codes = [];
    foreach ($requests as $id=>$request) {
        if (array_keys($request)!==['endpoint','authorization']
            || !preg_match('/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]{86}), k=([\w-]{87})$/D',$request['authorization'],$m)) {
            throw new RuntimeException('Unexpected push message');
        }
        $claims=json_decode(base64_decode(strtr($m[2],'-_','+/')),true,8,JSON_THROW_ON_ERROR);
        if (array_keys($claims)!==['aud','exp','sub'] || $claims['aud']!==Mahera\pushOrigin($request['endpoint'])
            || $claims['exp']<=time() || $claims['exp']>time()+86400 || !str_starts_with($claims['sub'],'https://')) {
            throw new RuntimeException('Unexpected push claims');
        }
        $codes[$id]=str_ends_with($request['endpoint'],'/expired') ? 410 : 201;
    }
    $trace = $storage.'/notification-trace';
    if (is_file($trace)) {
        if (is_file($storage.'/push-throw')) {
            file_put_contents($trace,"push:throw\n",FILE_APPEND|LOCK_EX);
            throw new RuntimeException('Simulated push transport failure');
        }
        file_put_contents($trace,'push:'.implode(',',$codes)."\n",FILE_APPEND|LOCK_EX);
    }
    file_put_contents($storage.'/push-results',implode(',',array_values($codes))."\n",FILE_APPEND|LOCK_EX);
    return $codes;
};
$fakeAds = static function (string $id, string $token, bool $insights, array $range=[], ?string $campaignCursor=null): array {
    if ($token==='expired-token-demo') return ['http'=>400,'body'=>['error'=>['code'=>190,'message'=>$token]]];
    if ($token==='invalid-token-demo') return ['http'=>403,'body'=>['error'=>['message'=>$token]]];
    if ($token==='limited-token-demo') return ['http'=>429,'body'=>[]];
    if ($token==='failed-insights-demo' && $insights) return ['http'=>500,'body'=>['error'=>['message'=>$token]]];
    if (!in_array($token, ['verified-token-demo','replaced-token-demo','failed-insights-demo'], true)) {
        throw new RuntimeException('Unexpected ad account token');
    }
    if (!$insights) return ['http'=>200, 'body'=>[
        'id'=>'act_'.($id==='1003'?'999':$id), 'name'=>$id==='1002'?'Demo <Retail>':'Mahera · Demo',
        'currency'=>in_array($id,['1008','1009'],true)?'BDT':'USD',
        'timezone_name'=>$id==='1009'?'America/New_York':'Asia/Dhaka', 'secret'=>$token,
    ]];
    if ($campaignCursor!==null) {
        if (!$insights || !in_array($campaignCursor,['','page_2'],true)) throw new RuntimeException('Unexpected report page');
        $entry = [
            'account_id'=>$id==='2011'?'99':$id, 'account_currency'=>in_array($id,['1008','1009'],true)?'BDT':'USD',
            'date_start'=>$range['since'], 'date_stop'=>$range['until'], 'campaign_id'=>'123456789012345678',
            'campaign_name'=>'ঈদ কালেকশন · ভিডিও', 'spend'=>'50.00','clicks'=>'417','impressions'=>'12860',
            'actions'=>[['action_type'=>'purchase','value'=>'16'],['action_type'=>'offsite_conversion.fb_pixel_purchase','value'=>'10']],
            'action_values'=>[['action_type'=>'offsite_conversion.fb_pixel_purchase','value'=>'220.00']],
        ];
        $paging=['next'=>'https://example.test/?access_token='.$token,'cursors'=>['after'=>'page_2']];
        if ($id==='2012') return ['http'=>200,'body'=>['data'=>[$entry],'paging'=>['next'=>'secret']]];
        if ($id==='1002') return ['http'=>200,'body'=>['data'=>[]]];
        if ($id==='2013') return ['http'=>400,'body'=>['error'=>['code'=>190,'message'=>$token]]];
        if ($id==='2014') $entry['campaign_name']=$token;
        if ($id==='2015') unset($entry['action_values']);
        if ($campaignCursor==='') return ['http'=>200,'body'=>['data'=>[$entry],'paging'=>$paging]];
        $second=['campaign_id'=>'123456789012345679','campaign_name'=>'নতুন ডিজাইন · ক্যারোসেল',
            'spend'=>'20','impressions'=>'3910','clicks'=>'86',
            'actions'=>[['action_type'=>'offsite_conversion.fb_pixel_purchase','value'=>'2']],
            'action_values'=>[['action_type'=>'offsite_conversion.fb_pixel_purchase','value'=>'60']]]+$entry;
        $third=['campaign_id'=>'123456789012345680','campaign_name'=>'Demo <Reach>',
            'spend'=>'0','impressions'=>'0','clicks'=>'0','actions'=>[],'action_values'=>[]]+$entry;
        return ['http'=>200,'body'=>['data'=>[$second,$third]]];
    }
    $today = Mahera\businessToday();
    if ($range['until']!==$today || $range['since']!==date('Y-m-d',strtotime($today.' -6 days'))) {
        throw new RuntimeException('Expected a seven-day daily Insights request');
    }
    $previous = date('Y-m-d',strtotime($today.' -1 day'));
    $rows = [
        ['account_id'=>$id==='1004'?'999':$id, 'spend'=>'10.25', 'clicks'=>'87', 'impressions'=>'2564',
            'date_start'=>$id==='1005'?$previous:$today, 'date_stop'=>$id==='1006'?'2026-02-30':$today,
            'actions'=>[
                ['action_type'=>'purchase','value'=>'8'],
                ['action_type'=>'offsite_conversion.fb_pixel_purchase','value'=>'5'],
                ['action_type'=>'onsite_conversion.messaging_conversation_started_7d','value'=>'19'],
            ]],
        ['account_id'=>$id, 'spend'=>'116.25', 'clicks'=>'350', 'impressions'=>'16200',
            'date_start'=>$previous, 'date_stop'=>$previous],
    ];
    if ($id==='1007') $rows[]=$rows[0];
    $result = ['data'=>$id==='1002'?[]:$rows, 'paging'=>['cursors'=>['after'=>$token]]];
    if ($id==='1010') $result['paging']['next']='https://example.test/?access_token='.$token;
    return ['http'=>200,'body'=>$result];
};
$fakeConversions = static function (string $pixelId, string $token, array $event) use ($storage): array {
    $log = $storage.'/capi.ndjson';
    file_put_contents($log,json_encode(compact('pixelId','event'),JSON_THROW_ON_ERROR)."\n",FILE_APPEND|LOCK_EX);
    if ($token==='expired-capi-token') return ['http'=>400,'body'=>['error'=>['code'=>190,'message'=>$token]]];
    if ($token==='rejected-capi-token') return ['http'=>200,'body'=>['events_received'=>0]];
    if ($token==='retry-capi-token' && !is_file($storage.'/capi-retry')) {
        file_put_contents($storage.'/capi-retry','1');
        return ['http'=>503,'body'=>null];
    }
    if (!in_array($token,['simulated-capi-token','retry-capi-token'],true)) throw new RuntimeException('Unexpected token');
    return ['http'=>200, 'body'=>['events_received'=>1]];
};
// Only synthetic chats in the guarded disposable server above. Never log a bot token.
$fakeTelegram = static function (string $token, string $method, array $payload) use ($storage): array {
    if ($token !== '123456789:abcdefghijklmnopqrstuvwxyz_123456789') {
        return ['http'=>401,'body'=>['ok'=>false,'description'=>'private-fixture '.$token]];
    }
    if ($method === 'getUpdates') {
        $mode = is_file($storage.'/telegram-mode') ? file_get_contents($storage.'/telegram-mode') : '';
        $message = ['chat'=>['id'=>123456789,'type'=>'private'],'date'=>time(),'text'=>'/start'];
        $updates = [['message'=>$message]];
        if ($mode === 'ambiguous') $updates[] = ['message'=>['chat'=>['id'=>999999999,'type'=>'private']]+$message];
        if ($mode === 'stale') $updates[0]['message']['date'] -= 610;
        return ['http'=>200,'body'=>['ok'=>true,'result'=>$updates]];
    }
    if ($method !== 'sendMessage') throw new RuntimeException('Unexpected Telegram method');
    if (preg_match('/MH-[0-9A-F]{12}/', $payload['text'], $match)) {
        // A second connection must see the order before any outbound request is attempted.
        $db = new PDO('sqlite:'.$storage.'/mahera.sqlite');
        $find = $db->prepare('SELECT 1 FROM orders WHERE id=?');
        $find->execute([$match[0]]);
        if (!$find->fetchColumn()) throw new RuntimeException('Telegram called before commit');
    }
    file_put_contents($storage.'/telegram.ndjson', json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES)."\n", FILE_APPEND | LOCK_EX);
    $mode = is_file($storage.'/telegram-mode') ? file_get_contents($storage.'/telegram-mode') : '';
    $trace = $storage.'/notification-trace';
    if (is_file($trace)) file_put_contents($trace,"telegram\n",FILE_APPEND|LOCK_EX);
    if ($mode === 'timeout') throw new RuntimeException('private-fixture '.$token);
    if ($mode === 'denied') return ['http'=>403,'body'=>['ok'=>false,'description'=>'private-fixture '.$token]];
    return ['http'=>200,'body'=>['ok'=>true,'result'=>['message_id'=>1,'chat'=>['id'=>(int)$payload['chat_id']]]]];
};
require __DIR__.'/ads_graph_fixture.php';
Mahera\serveApi($fake, $fakeFraud, $fakePush, $fakeAds, $fakeConversions, fixtureAdsGraph($storage), $fakeTelegram);
