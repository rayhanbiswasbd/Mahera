<?php
declare(strict_types=1);

// Only included by the loopback router with a newly created disposable database.
function fixtureAdsGraph(string $storage): Closure
{
    return static function (string $method,string $path,array $params,string $token) use ($storage): array {
        $ok=static fn(array $body)=>['http'=>200,'body'=>$body];
        $demo='verified-token-demo';
        if ($path==='/oauth/access_token' && $method==='GET') {
            if (isset($params['code'])) {
                if ($params['code']==='rejected') return ['http'=>400,'body'=>['error'=>['message'=>$params['client_secret']]]];
                return $ok(['access_token'=>'short-lived-demo-'.($params['code']==='readonly'?'read':'user'),'expires_in'=>3600]);
            }
            if (($params['grant_type'] ?? '')==='fb_exchange_token') {
                return $ok(['access_token'=>$params['fb_exchange_token']==='short-lived-demo-read'?'replaced-token-demo':$demo,'expires_in'=>5184000]);
            }
        }
        if ($path==='/debug_token' && $method==='GET') {
            if (!str_starts_with($token,'111111111111111|')) return ['http'=>403,'body'=>[]];
            return $ok(['data'=>['app_id'=>'111111111111111','is_valid'=>true,'expires_at'=>time()+5184000,
                'scopes'=>$params['input_token']===$demo?['ads_read','ads_management']:['ads_read']]]);
        }
        if (!in_array($token,[$demo,'replaced-token-demo'],true)) throw new RuntimeException('Unexpected test token');
        $id='123456789012345';
        if ($method==='GET' && $path==='/me/adaccounts') {
            $acct=['account_id'=>$id,'id'=>'act_'.$id,'name'=>'Mahera · Demo','currency'=>'USD','account_status'=>1,'user_tasks'=>['ADVERTISE']];
            if ($token===$demo) return $ok(['data'=>[$acct]]);
            if (isset($params['after'])) {
                if ($params['after']!=='only-cursor') throw new RuntimeException('Unknown test page');
                return $ok(['data'=>[['id'=>'act_1008','account_id'=>'1008','currency'=>'BDT']+$acct]]);
            }
            return $ok(['data'=>[$acct],'paging'=>['next'=>'https://example.invalid/?access_token='.$demo,'cursors'=>['after'=>'only-cursor']]]);
        }
        $file=$storage.'/ads-campaign-demo.json';
        $campaign='123456789012345678';
        $item=is_file($file)?json_decode(file_get_contents($file),true,16,JSON_THROW_ON_ERROR):
            ['id'=>$campaign,'account_id'=>$id,'name'=>'ঈদ কালেকশন · ভিডিও','status'=>'ACTIVE','effective_status'=>'ACTIVE',
             'daily_budget'=>'1200','lifetime_budget'=>'0','objective'=>'OUTCOME_SALES','updated_time'=>'2026-12-15T06:00:00+0000'];
        if ($method==='GET' && $path==='/act_'.$id.'/campaigns') return $ok(['data'=>[$item]]);
        if ($path==='/'.$campaign && $method==='GET') return $ok($item);
        if ($path==='/'.$campaign && $method==='POST' && $token===$demo) {
            if (array_keys($params)===['status']) $item['effective_status']=$item['status']=$params['status'];
            elseif (array_keys($params)===['daily_budget']) $item['daily_budget']=(string)$params['daily_budget'];
            else throw new RuntimeException('Unexpected test mutation');
            $item['updated_time']=gmdate('c');
            file_put_contents($file,json_encode($item,JSON_THROW_ON_ERROR));
            return $ok(['success'=>true]);
        }
        throw new RuntimeException('Unexpected test graph path');
    };
}
