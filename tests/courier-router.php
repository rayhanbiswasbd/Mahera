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
    file_put_contents($storage.'/push-results',implode(',',array_values($codes))."\n",FILE_APPEND|LOCK_EX);
    return $codes;
};
Mahera\serveApi($fake, $fakeFraud, $fakePush);
